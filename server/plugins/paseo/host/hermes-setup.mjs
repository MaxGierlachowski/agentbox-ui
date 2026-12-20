// Hermes knows about Paseo while the plugin is on (ADR 0033), hands-off, in every chosen profile (default: all,
// also ones added later), the pattern of the built-in MCP server (src/mcp-register.mjs, ADR 0031):
//   mcp     mcp_servers.paseo: paseo-mcp over stdio (the launcher the Paseo plugin paseo-mcp keeps, found on this
//           machine at run time; no path is fixed in the code), timeout 300 for paseo_wait_for_agent
//   bridge  the Hermes plugin hermes-paseo-bridge (installed and enabled with the hermes CLI for that profile's
//           home, live without a gateway restart) and plugins.entries.hermes-paseo-bridge.allow_gateway_injection
//   skill   <home>/skills/paseo-orchestration/ (bundled in server/plugins/paseo/skills/): when and how to use Paseo
// Only Hermes' config.yaml and its skills/plugins folders are touched, never Claude Code or Codex configs.
//
// Ownership: what this module added is recorded in <data>/plugins/paseo/managed.json (per home: the entry it
// wrote, the skill's hash, whether it installed the bridge or set the flag). Switched off (or a profile
// deselected), exactly those are removed again, and only while they are still as written. Entries that were
// there before (made by hand) are adopted: used, shown as "yours", never removed. config.yaml is copied to
// config.yaml.bak before this module first writes it.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import YAML from 'yaml';
import { writeHermesServer } from '../../../src/library/mcp.mjs';
import { hermesHomes, hermesRoot, profileName, sameEntry } from '../../../src/mcp-register.mjs';
import { isBotProfile } from '../../../src/library/targets.mjs';
import { parseHermesDoc } from '../../../src/library/fsutil.mjs';
import { disabledSkills } from '../../../src/system-bot-profile.mjs';

export const MCP_NAME = 'paseo';
export const BRIDGE = 'hermes-paseo-bridge';
export const BRIDGE_SOURCE = 'MaxGierlachowski/hermes-paseo-bridge';
export const SKILL = 'paseo-orchestration';
export const SKILL_DIR = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'skills', SKILL);
const FAIL_BACKOFF_MS = 15 * 60_000;

const readText = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return null; } };
const isFile = (f) => { try { return fs.statSync(f).isFile(); } catch { return false; } };
const isDir = (f) => { try { return fs.statSync(f).isDirectory(); } catch { return false; } };
const onPath = (bin, envPath = process.env.PATH) => (envPath || '').split(path.delimiter).map((d) => d && path.join(d, bin)).find((f) => f && isFile(f)) || null;

/** The skill folder's content hash (paths and bytes). */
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

/**
 * The stdio command of paseo-mcp on this machine: the plugin's setting / PASEO_MCP_COMMAND, else the launcher
 * the Paseo plugin paseo-mcp writes (PASEO_MCP_LAUNCHER, ~/.local/bin/paseo-mcp), else paseo-mcp on PATH.
 */
export function findLauncher({ command = '', env = process.env, home = os.homedir() } = {}) {
  if (command) return command;
  for (const f of [env.PASEO_MCP_LAUNCHER, path.join(home, '.local', 'bin', 'paseo-mcp')]) if (f && isFile(f)) return f;
  return onPath('paseo-mcp', env.PATH);
}

/** mcp_servers.paseo for Hermes (it passes only PATH and HOME to MCP servers; PASEO_HOME goes under env). */
export function mcpEntry({ launcher, paseoHome }) {
  const [command, ...args] = String(launcher).split(/\s+/).filter(Boolean);
  return { command, args, env: { PASEO_HOME: paseoHome }, timeout: 300, connect_timeout: 30 };
}

/** A config.yaml as a document (comments kept) and as plain data; a file that does not parse throws. */
function readConfig(file) {
  const text = readText(file) ?? '';
  const doc = parseHermesDoc(text, { keepSourceTokens: true });
  if (doc.errors.length) throw new Error(`${file} does not parse: ${doc.errors[0].message}`);
  return { text, doc, data: doc.toJS() || {} };
}

function writeDoc(file, doc) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, doc.toString({ lineWidth: 0 }), { mode: fs.existsSync(file) ? fs.statSync(file).mode & 0o777 : 0o600 });
  fs.renameSync(tmp, file);
}

/** Runs the hermes CLI for one home (HERMES_HOME), answering a confirmation with yes. */
export function runHermes(bin, home, args, { timeoutMs = 5 * 60_000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { env: { ...process.env, HERMES_HOME: home }, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    const t = setTimeout(() => { child.kill('SIGTERM'); reject(new Error(`hermes ${args.join(' ')}: timed out`)); }, timeoutMs);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    child.on('error', (err) => { clearTimeout(t); reject(err); });
    child.on('close', (code) => {
      clearTimeout(t);
      const tail = out.replace(/\x1b\[[0-9;]*m/g, '').trim().split('\n').slice(-3).join(' ').slice(0, 400);
      if (code === 0) resolve(tail); else reject(new Error(`hermes ${args.join(' ')} failed (${code}): ${tail}`));
    });
    child.stdin.end('y\n');
  });
}

export class HermesSetup {
  /**
   * @param {object} o
   * @param {string} o.hermesHome     the backend's Hermes home (its root and every profile under it count)
   * @param {string} o.stateFile      managed.json
   * @param {string[]} [o.profiles]   profile names ('default' = the root); empty: all
   * @param {string} [o.hermesBin]    the hermes CLI ('' = installing the bridge is not possible)
   * @param {string|null} o.launcher  paseo-mcp's stdio command (null: not found)
   * @param {string} o.paseoHome
   * @param {(level: string, msg: string) => void} [o.log]
   * @param {() => void} [o.changed]  the status changed (Settings refetch)
   * @param {() => void} [o.reloadMcp] ask Hermes to load changed MCP servers
   * @param {typeof runHermes} [o.run]
   */
  constructor({ hermesHome, stateFile, profiles = [], hermesBin = 'hermes', launcher, paseoHome, log = () => {}, changed = () => {}, reloadMcp = () => {}, run = runHermes, skillDir = SKILL_DIR }) {
    Object.assign(this, { root: hermesRoot(hermesHome), stateFile, profiles, hermesBin, launcher, paseoHome, log, changed, reloadMcp, run, skillDir });
    this.state = (() => { try { return JSON.parse(fs.readFileSync(stateFile, 'utf8')); } catch { return { version: 1, homes: {} }; } })();
    this.state.homes ||= {};
    this.status = new Map(); // home -> { mcp, bridge, skill } each { state, detail }
    this.busy = new Map(); // home -> promise of a bridge install
    this.failedAt = new Map(); // home -> ms of the last failed install
  }

  save() {
    fs.mkdirSync(path.dirname(this.stateFile), { recursive: true, mode: 0o700 });
    const tmp = `${this.stateFile}.tmp`;
    fs.writeFileSync(tmp, `${JSON.stringify(this.state, null, 2)}\n`, { mode: 0o600 });
    fs.renameSync(tmp, this.stateFile);
  }

  /**
   * Every home of the Hermes root, and whether it is chosen. A system bot's profile (ADR 0032, 0035) never is,
   * not even when named: its tools and skills are managed in Settings → Mat, and Paseo is off there. What this
   * module put into one before 0.11.2 is undone like in a deselected profile.
   */
  homes() {
    const want = new Set(this.profiles);
    return hermesHomes(this.root).map((home) => {
      const bot = isBotProfile(home);
      return { home, profile: profileName(home), bot, chosen: !bot && (!want.size || want.has(profileName(home))) };
    });
  }

  rec(home) { return (this.state.homes[home] ||= { mcp: null, bridge: null, injection: null, skill: null, backup: false }); }

  /** config.yaml.bak once, before this module first writes that file. */
  backup(home, file) {
    const r = this.rec(home);
    if (r.backup) return;
    if (fs.existsSync(file)) fs.copyFileSync(file, `${file}.bak`);
    r.backup = true;
    this.save();
  }

  /** Brings every chosen home in line, undoes what it did in homes no longer chosen. Cheap when nothing changed. */
  ensure() {
    let mcpChanged = false;
    for (const { home, profile, chosen } of this.homes()) {
      if (!chosen) { if (this.state.homes[home]) mcpChanged = this.undo(home).mcp || mcpChanged; continue; }
      const st = { profile };
      try { mcpChanged = this.ensureMcp(home, st) || mcpChanged; } catch (err) { st.mcp = { state: 'error', detail: err.message }; }
      try { this.ensureSkill(home, st); } catch (err) { st.skill = { state: 'error', detail: err.message }; }
      try { this.ensureBridge(home, st); } catch (err) { st.bridge = { state: 'error', detail: err.message }; }
      this.status.set(home, st);
    }
    for (const home of [...this.status.keys()]) if (!this.homes().some((h) => h.home === home && h.chosen)) this.status.delete(home);
    if (mcpChanged) this.reloadMcp();
    return this.status;
  }

  ensureMcp(home, st) {
    const file = path.join(home, 'config.yaml');
    const r = this.rec(home);
    const { data } = readConfig(file);
    const cur = data?.mcp_servers?.[MCP_NAME];
    if (!this.launcher) {
      st.mcp = cur !== undefined
        ? { state: 'ok', detail: r.mcp ? 'set up by Agentbox UI' : 'yours (already there)' }
        : { state: 'error', detail: 'paseo-mcp not found on this machine: install the Paseo plugin paseo-mcp (it keeps the launcher ~/.local/bin/paseo-mcp) or set its command in the settings' };
      return false;
    }
    const want = mcpEntry({ launcher: this.launcher, paseoHome: this.paseoHome });
    if (cur === undefined) {
      this.backup(home, file);
      writeHermesServer(file, MCP_NAME, want);
      r.mcp = { entry: want, at: Date.now() };
      this.save();
      this.log('info', `${profileName(home)}: added mcp_servers.${MCP_NAME}`);
      st.mcp = { state: 'ok', detail: 'set up by Agentbox UI' };
      return true;
    }
    if (r.mcp && sameEntry(cur, r.mcp.entry)) {
      if (!sameEntry(cur, want)) { // ours, and paseo-mcp moved (a new launcher, another PASEO_HOME)
        writeHermesServer(file, MCP_NAME, want);
        r.mcp = { entry: want, at: Date.now() };
        this.save();
        st.mcp = { state: 'ok', detail: 'set up by Agentbox UI (updated)' };
        return true;
      }
      st.mcp = { state: 'ok', detail: 'set up by Agentbox UI' };
      return false;
    }
    // Made by hand, or ours and changed by hand since: the user's (adopted, never removed).
    if (r.mcp) { r.mcp = null; this.save(); this.log('info', `${profileName(home)}: mcp_servers.${MCP_NAME} was changed by hand; it is yours now`); }
    st.mcp = { state: 'ok', detail: 'yours (already there; left as it is)' };
    return false;
  }

  ensureSkill(home, st) {
    const dest = path.join(home, 'skills', SKILL);
    const r = this.rec(home);
    const want = dirHash(this.skillDir);
    // Disabled in Hermes itself (skills.disabled): still ours and still on disk, just not reported "ok" — a
    // bot can run with this skill off without the plugin fighting the user over whether it is "set up".
    const off = disabledSkills(home).has(SKILL);
    const okDetail = (detail) => (off ? { state: 'warn', detail: `disabled in Hermes (skills.disabled); ${detail}` } : { state: 'ok', detail });
    if (!fs.existsSync(dest)) {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.cpSync(this.skillDir, dest, { recursive: true });
      r.skill = { hash: want, at: Date.now() };
      this.save();
      this.log('info', `${profileName(home)}: installed the skill ${SKILL}`);
      st.skill = okDetail('set up by Agentbox UI');
      return;
    }
    const have = dirHash(dest);
    if (r.skill && have === r.skill.hash) {
      if (have !== want) { // ours, unchanged, and a newer version is bundled
        fs.rmSync(dest, { recursive: true, force: true });
        fs.cpSync(this.skillDir, dest, { recursive: true });
        r.skill = { hash: want, at: Date.now() };
        this.save();
      }
      st.skill = okDetail('set up by Agentbox UI');
      return;
    }
    if (r.skill) { r.skill = null; this.save(); this.log('info', `${profileName(home)}: the skill ${SKILL} was changed by hand; it is yours now`); }
    st.skill = okDetail('yours (already there; left as it is)');
  }

  bridgeState(home) {
    const { data } = readConfig(path.join(home, 'config.yaml'));
    const pl = data?.plugins || {};
    const list = (v) => (Array.isArray(v) ? v.map(String) : []);
    return {
      installed: isDir(path.join(home, 'plugins', BRIDGE)),
      enabled: list(pl.enabled).includes(BRIDGE) && !list(pl.disabled).includes(BRIDGE),
      injection: pl.entries?.[BRIDGE]?.allow_gateway_injection,
    };
  }

  ensureBridge(home, st) {
    const r = this.rec(home);
    const b = this.bridgeState(home);
    if (this.busy.has(home)) { st.bridge = { state: 'pending', detail: 'installing …' }; return; }
    if (!b.installed || (!b.enabled && r.bridge)) {
      if (!this.hermesBin) { st.bridge = { state: 'error', detail: 'the hermes CLI is off (AGENTBOX_UI_HERMES_BIN=off): install it by hand' }; return; }
      const failed = this.failedAt.get(home);
      if (failed && Date.now() - failed < FAIL_BACKOFF_MS) { st.bridge = { state: 'error', detail: this.lastError?.get?.(home) || 'install failed', action: true }; return; }
      this.installBridge(home, b.installed);
      st.bridge = { state: 'pending', detail: b.installed ? 'enabling …' : 'installing …' };
      return;
    }
    if (!b.enabled) { st.bridge = { state: 'warn', detail: 'yours, but switched off in this profile (hermes plugins enable hermes-paseo-bridge)' }; return; }
    // The bridge may wake chats only with this flag (Hermes' gateway injection).
    if (b.injection !== true) {
      if (b.injection === false && !r.bridge) { st.bridge = { state: 'warn', detail: 'yours, without allow_gateway_injection: it cannot wake chats' }; return; }
      const file = path.join(home, 'config.yaml');
      this.backup(home, file);
      const { doc } = readConfig(file);
      doc.setIn(['plugins', 'entries', BRIDGE, 'allow_gateway_injection'], true);
      writeDoc(file, doc);
      r.injection = { at: Date.now() };
      this.save();
      this.log('info', `${profileName(home)}: set plugins.entries.${BRIDGE}.allow_gateway_injection`);
    }
    st.bridge = { state: 'ok', detail: r.bridge ? 'set up by Agentbox UI' : 'yours (already there)' };
  }

  /** Installs (or enables) the bridge in the background; the next ensure() reports the result. */
  installBridge(home, installed) {
    const args = installed ? ['plugins', 'enable', BRIDGE] : ['plugins', 'install', BRIDGE_SOURCE, '--enable', '--yes-deps'];
    this.lastError ||= new Map();
    const p = this.run(this.hermesBin, home, args).then(() => {
      if (!installed) { this.rec(home).bridge = { at: Date.now() }; this.save(); }
      this.failedAt.delete(home);
      this.log('info', `${profileName(home)}: ${installed ? 'enabled' : 'installed'} ${BRIDGE}`);
    }, (err) => {
      this.failedAt.set(home, Date.now());
      this.lastError.set(home, err.message);
      this.log('warn', `${profileName(home)}: ${err.message}`);
    }).finally(() => { this.busy.delete(home); this.ensure(); this.changed(); });
    this.busy.set(home, p);
    return p;
  }

  /** "Set up" on a failed bridge: try again now. */
  async retryBridge(home) {
    this.failedAt.delete(home);
    this.ensure();
    await this.busy.get(home);
    const st = this.ensure().get(home);
    if (st?.bridge?.state === 'error') throw new Error(st.bridge.detail);
  }

  /** Removes what this module added to one home (and only while it is as written); reports what stays. */
  undo(home) {
    const r = this.state.homes[home];
    const out = { mcp: false, kept: [] };
    if (!r) return out;
    const file = path.join(home, 'config.yaml');
    try {
      const { data } = readConfig(file);
      const cur = data?.mcp_servers?.[MCP_NAME];
      if (r.mcp && cur !== undefined && sameEntry(cur, r.mcp.entry)) { writeHermesServer(file, MCP_NAME, null); out.mcp = true; } else if (cur !== undefined) out.kept.push(`mcp_servers.${MCP_NAME}`);
      if (r.injection) {
        const { doc } = readConfig(file);
        if (doc.getIn(['plugins', 'entries', BRIDGE, 'allow_gateway_injection']) === true) {
          doc.deleteIn(['plugins', 'entries', BRIDGE, 'allow_gateway_injection']);
          const entry = doc.getIn(['plugins', 'entries', BRIDGE]);
          if (YAML.isMap(entry) && !entry.items.length) doc.deleteIn(['plugins', 'entries', BRIDGE]);
          writeDoc(file, doc);
        }
      }
    } catch (err) { this.log('warn', `${profileName(home)}: ${err.message}`); }
    const dest = path.join(home, 'skills', SKILL);
    if (r.skill && fs.existsSync(dest) && dirHash(dest) === r.skill.hash) fs.rmSync(dest, { recursive: true, force: true });
    else if (fs.existsSync(dest)) out.kept.push(`skill ${SKILL}`);
    if (r.bridge && isDir(path.join(home, 'plugins', BRIDGE)) && this.hermesBin) {
      this.run(this.hermesBin, home, ['plugins', 'remove', BRIDGE]).then(
        () => this.log('info', `${profileName(home)}: removed ${BRIDGE}`),
        (err) => this.log('warn', `${profileName(home)}: could not remove ${BRIDGE}: ${err.message}`),
      );
    } else if (isDir(path.join(home, 'plugins', BRIDGE))) out.kept.push(BRIDGE);
    delete this.state.homes[home];
    this.save();
    this.log('info', `${profileName(home)}: removed what Agentbox UI had set up${out.kept.length ? `; kept (yours): ${out.kept.join(', ')}` : ''}`);
    return out;
  }

  /** Switched off: undo in every home this module touched. */
  undoAll() {
    let mcp = false;
    const kept = [];
    for (const home of Object.keys(this.state.homes)) {
      const r = this.undo(home);
      mcp = r.mcp || mcp;
      if (r.kept.length) kept.push(`${profileName(home)}: ${r.kept.join(', ')}`);
    }
    this.status.clear();
    if (mcp) this.reloadMcp();
    return kept;
  }
}
