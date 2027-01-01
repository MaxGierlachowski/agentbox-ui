// Who gets the vault tools (ADR 0058), the pattern of the Paseo plugin's Hermes setup (ADR 0033):
//
//   Hermes profiles  the ones the owner chose (setting `profiles`; empty = the default profile only, not all):
//                    mcp_servers.proton-pass in config.yaml and the skill proton-pass in skills/. Never the system bot's
//                    profile (Ace) and never the profile that answers other boxes, even when named.
//   coding agents    only with the switch `codingAgents` (default off): the same MCP server and skill in the config dirs
//                    of Claude Code and Codex the library knows (the accounts Paseo runs), written with the library's
//                    own writers (claude-json, codex-toml), which keep everything else in those files.
//
// Ownership: what this module wrote is recorded in <data>/plugins/proton-pass/managed.json (the exact entry, the
// skill's hash). An entry or skill that was there before is the user's: left alone, never removed. One of ours that
// was changed by hand becomes the user's. A profile deselected, the coding-agent switch off or the plugin switched
// off: exactly our own entries go again. Each config file is copied to <file>.bak once, before our first change.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import TOML from 'smol-toml';
import { toFormat, writeServer } from '../../../src/library/mcp.mjs';
import { hermesHomes, hermesRoot, profileName, sameEntry } from '../../../src/mcp-register.mjs';
import { isBotProfile } from '../../../src/library/targets.mjs';
import { parseHermesYaml } from '../../../src/library/fsutil.mjs';

export const NAME = 'proton-pass';
export const SKILL = 'proton-pass';
export const SKILL_DIR = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'skills', SKILL);
export const MCP_SCRIPT = path.resolve(path.dirname(new URL(import.meta.url).pathname), 'mcp.mjs');

const readText = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return null; } };
const isDir = (f) => { try { return fs.statSync(f).isDirectory(); } catch { return false; } };

export function dirHash(dir) {
  const h = crypto.createHash('sha256');
  const walk = (d, rel = '') => {
    let names = [];
    try { names = fs.readdirSync(d).sort(); } catch { return; }
    for (const n of names) {
      const f = path.join(d, n);
      if (isDir(f)) walk(f, `${rel}${n}/`);
      else h.update(`${rel}${n}\0`).update(fs.readFileSync(f));
    }
  };
  walk(dir);
  return h.digest('hex').slice(0, 16);
}

/** The server entry as it stands in a target's file (null: none). */
export function currentEntry(target) {
  const text = readText(target.mcpFile);
  if (text == null || !text.trim()) return null;
  if (target.mcpFormat === 'hermes-yaml') return parseHermesYaml(text)?.mcp_servers?.[NAME] ?? null;
  if (target.mcpFormat === 'claude-json') return JSON.parse(text)?.mcpServers?.[NAME] ?? null;
  if (target.mcpFormat === 'codex-toml') return TOML.parse(text)?.mcp_servers?.[NAME] ?? null;
  throw new Error(`unknown format ${target.mcpFormat}`);
}

const hermesTarget = (home) => ({ id: `hermes:${profileName(home)}`, kind: 'hermes', label: profileName(home), root: home, skillsDir: path.join(home, 'skills'), mcpFile: path.join(home, 'config.yaml'), mcpFormat: 'hermes-yaml' });

export class Setup {
  /**
   * @param {object} o
   * @param {string} o.hermesHome
   * @param {string} o.stateFile        managed.json
   * @param {string} o.toolsFile        <data>/plugins/proton-pass/tools.json (goes into the entries' env)
   * @param {string[]} [o.profiles]     chosen profile names; empty: ['default']
   * @param {boolean} [o.codingAgents]
   * @param {() => object[]} [o.targets]  the coding agents' library targets (claude / codex)
   * @param {string} [o.node]
   */
  constructor({ hermesHome, stateFile, toolsFile, profiles = [], codingAgents = false, targets = () => [], node = process.execPath, skillDir = SKILL_DIR, log = () => {}, reloadMcp = () => {} }) {
    Object.assign(this, { root: hermesRoot(hermesHome), stateFile, toolsFile, profiles: profiles.length ? profiles : ['default'], codingAgents, targets, node, skillDir, log, reloadMcp });
    this.state = (() => { try { return JSON.parse(fs.readFileSync(stateFile, 'utf8')); } catch { return { version: 1, places: {} }; } })();
    this.state.places ||= {};
    this.status = new Map(); // key -> { label, kind, mcp: {state, detail}, skill: {state, detail} }
  }

  save() {
    fs.mkdirSync(path.dirname(this.stateFile), { recursive: true, mode: 0o700 });
    fs.writeFileSync(`${this.stateFile}.tmp`, `${JSON.stringify(this.state, null, 2)}\n`, { mode: 0o600 });
    fs.renameSync(`${this.stateFile}.tmp`, this.stateFile);
  }

  /** The portable MCP model for one caller; the library turns it into each format. */
  model(client) {
    return { transport: 'stdio', command: this.node, args: [MCP_SCRIPT], env: { AGENTBOX_PASS_TOOLS: this.toolsFile, AGENTBOX_PASS_CLIENT: client }, enabled: true, tools: {} };
  }

  /** Every place that may get the tools, and whether it should now. */
  places() {
    const want = new Set(this.profiles);
    const out = [];
    for (const home of hermesHomes(this.root)) {
      const t = hermesTarget(home);
      out.push({ key: t.id + ':' + home, target: t, client: `hermes:${profileName(home)}`, chosen: !isBotProfile(home) && want.has(profileName(home)) });
    }
    let coding = [];
    try { coding = this.targets() || []; } catch (err) { this.log('warn', `coding agents: ${err.message}`); }
    for (const t of coding) {
      if (!['claude', 'codex'].includes(t.kind)) continue;
      out.push({ key: `${t.kind}:${t.root}`, target: t, client: `${t.kind}:${t.provider || path.basename(t.root)}`, chosen: this.codingAgents && t.writable !== false });
    }
    return out;
  }

  rec(key) { return (this.state.places[key] ||= { mcp: null, skill: null, backup: false }); }

  backup(key, file) {
    const r = this.rec(key);
    if (r.backup) return;
    if (fs.existsSync(file)) fs.copyFileSync(file, `${file}.bak`);
    r.backup = true;
    this.save();
  }

  ensure() {
    let hermesChanged = false;
    const seen = new Set();
    for (const p of this.places()) {
      seen.add(p.key);
      if (!p.chosen) { if (this.state.places[p.key]) hermesChanged = this.undo(p.key, p.target).mcp && p.target.kind === 'hermes' || hermesChanged; continue; }
      const st = { label: p.target.label, kind: p.target.kind };
      try { hermesChanged = (this.ensureMcp(p, st) && p.target.kind === 'hermes') || hermesChanged; } catch (err) { st.mcp = { state: 'error', detail: err.message }; }
      try { this.ensureSkill(p, st); } catch (err) { st.skill = { state: 'error', detail: err.message }; }
      this.status.set(p.key, st);
    }
    for (const key of [...this.status.keys()]) if (!this.places().some((p) => p.key === key && p.chosen)) this.status.delete(key);
    // Places that are gone (a profile deleted) keep no record.
    for (const key of Object.keys(this.state.places)) if (!seen.has(key)) { delete this.state.places[key]; this.save(); }
    if (hermesChanged) this.reloadMcp();
    return this.status;
  }

  ensureMcp(p, st) {
    const { target } = p;
    const r = this.rec(p.key);
    const cur = currentEntry(target);
    const want = toFormat(target.mcpFormat, this.model(p.client), {});
    if (cur == null) {
      if (target.kind === 'hermes' && !fs.existsSync(target.root)) throw new Error('profile folder missing');
      this.backup(p.key, target.mcpFile);
      writeServer(target, NAME, want);
      r.mcp = { entry: want, at: Date.now() };
      this.save();
      this.log('info', `${target.label}: added the MCP server ${NAME}`);
      st.mcp = { state: 'ok', detail: 'set up by Agentbox' };
      return true;
    }
    if (r.mcp && sameEntry(cur, r.mcp.entry)) {
      if (!sameEntry(cur, want)) { // ours, and the paths moved (another node, another install)
        writeServer(target, NAME, want);
        r.mcp = { entry: want, at: Date.now() };
        this.save();
        return Boolean(st.mcp = { state: 'ok', detail: 'set up by Agentbox (updated)' });
      }
      st.mcp = { state: 'ok', detail: 'set up by Agentbox' };
      return false;
    }
    if (r.mcp) { r.mcp = null; this.save(); this.log('info', `${target.label}: the MCP server ${NAME} was changed by hand; it is yours now`); }
    st.mcp = { state: 'ok', detail: 'yours (already there; left as it is)' };
    return false;
  }

  ensureSkill(p, st) {
    const dest = path.join(p.target.skillsDir, SKILL);
    const r = this.rec(p.key);
    const want = dirHash(this.skillDir);
    if (!fs.existsSync(dest)) {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.cpSync(this.skillDir, dest, { recursive: true });
      r.skill = { hash: want, at: Date.now() };
      this.save();
      st.skill = { state: 'ok', detail: 'set up by Agentbox' };
      return;
    }
    const have = dirHash(dest);
    if (r.skill && have === r.skill.hash) {
      if (have !== want) {
        fs.rmSync(dest, { recursive: true, force: true });
        fs.cpSync(this.skillDir, dest, { recursive: true });
        r.skill = { hash: want, at: Date.now() };
        this.save();
      }
      st.skill = { state: 'ok', detail: 'set up by Agentbox' };
      return;
    }
    if (r.skill) { r.skill = null; this.save(); this.log('info', `${p.target.label}: the skill ${SKILL} was changed by hand; it is yours now`); }
    st.skill = { state: 'ok', detail: 'yours (already there; left as it is)' };
  }

  /** Removes what this module wrote at one place, and only while it is as written. */
  undo(key, target = null) {
    const r = this.state.places[key];
    const out = { mcp: false, kept: [] };
    if (!r) return out;
    const t = target || this.places().find((p) => p.key === key)?.target || (key.startsWith('hermes:') ? hermesTarget(key.slice(key.indexOf(':', 7) + 1)) : null);
    if (t) {
      try {
        const cur = currentEntry(t);
        if (r.mcp && cur != null && sameEntry(cur, r.mcp.entry)) { writeServer(t, NAME, null); out.mcp = true; } else if (cur != null) out.kept.push(`MCP server ${NAME}`);
      } catch (err) { this.log('warn', `${t.label}: ${err.message}`); }
      const dest = path.join(t.skillsDir, SKILL);
      if (r.skill && fs.existsSync(dest) && dirHash(dest) === r.skill.hash) fs.rmSync(dest, { recursive: true, force: true });
      else if (fs.existsSync(dest)) out.kept.push(`skill ${SKILL}`);
      this.log('info', `${t.label}: removed what Agentbox had set up${out.kept.length ? `; kept (yours): ${out.kept.join(', ')}` : ''}`);
    }
    delete this.state.places[key];
    this.save();
    this.status.delete(key);
    return out;
  }

  /** Switched off: undo everywhere. Returns what was kept (the user's). */
  undoAll() {
    let hermes = false;
    const kept = [];
    const places = new Map(this.places().map((p) => [p.key, p.target]));
    for (const key of Object.keys(this.state.places)) {
      const r = this.undo(key, places.get(key));
      if (r.mcp && key.startsWith('hermes:')) hermes = true;
      if (r.kept.length) kept.push(`${key}: ${r.kept.join(', ')}`);
    }
    this.status.clear();
    if (hermes) this.reloadMcp();
    return kept;
  }
}
