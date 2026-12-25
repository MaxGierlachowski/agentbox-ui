// Library targets: every place skills and MCP servers live that this machine's agents read.
//
//   hermes  a Hermes home (HERMES_HOME, default ~/.hermes) and each profile under <home>/profiles/<name>/:
//           skills in <home>/skills/[<category>/]<name>/SKILL.md, MCP servers in <home>/config.yaml.
//   claude  a Claude Code config dir: the default one (AGENTBOX_UI_CLAUDE_DIR or ~/.claude, user MCPs in
//           ~/.claude.json, or <dir>/.claude.json for a dir set here) and one per agent provider of a plugin's
//           library targets (ADR 0033) that extends "claude" with its own env.CLAUDE_CONFIG_DIR (user MCPs in
//           <dir>/.claude.json).
//   codex   CODEX_HOME or ~/.codex when it exists: MCPs in config.toml [mcp_servers.*], skills in skills/.
//
// The backend's own CLAUDE_CONFIG_DIR is not used: agent runners start their "claude" provider without one.
// Extra targets: AGENTBOX_UI_LIBRARY_TARGETS="kind=path[=label]" entries separated by the path delimiter.
// Nothing here knows a machine: every path comes from the environment, a config file or a default under $HOME.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { envValue } from '../env.mjs';

const exists = (p) => { try { fs.accessSync(p); return true; } catch { return false; } };
const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const real = (p) => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };

/** Writable when the directory (or, if it does not exist yet, its nearest parent) can be written. */
function writable(p) {
  let probe = p;
  while (!exists(probe) && path.dirname(probe) !== probe) probe = path.dirname(probe);
  try { fs.accessSync(probe, fs.constants.W_OK); return true; } catch { return false; }
}

/**
 * A system bot's profile (ADR 0032, 0035): its MCP servers and skills are managed in Settings → Ace (read-only
 * grants, its own skills), so the library never lists or syncs into it — a sync would bring back servers and
 * write tools the bot must not have. Known by its agentbox-ui-bot.json or a discovery file naming a bot.
 */
export function isBotProfile(dir) {
  if (exists(path.join(dir, 'agentbox-ui-bot.json'))) return true;
  try { return !!JSON.parse(fs.readFileSync(path.join(dir, 'agentbox-ui-mcp.json'), 'utf8'))?.bot; } catch { return false; }
}

const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'x';

function hermesTarget(home, { id, label, profile = null }) {
  return {
    id, kind: 'hermes', label, profile, root: home,
    skillsDir: path.join(home, 'skills'),
    mcpFile: path.join(home, 'config.yaml'),
    mcpFormat: 'hermes-yaml',
    enabled: true,
  };
}

function claudeTarget(dir, { id, label, provider = null, enabled = true, mcpFile }) {
  return {
    id, kind: 'claude', label, provider, root: dir,
    skillsDir: path.join(dir, 'skills'),
    mcpFile: mcpFile || path.join(dir, '.claude.json'),
    mcpFormat: 'claude-json',
    enabled,
  };
}

function codexTarget(dir, { id = 'codex', label = 'Codex', provider = null, enabled = true } = {}) {
  return {
    id, kind: 'codex', label, provider, root: dir,
    skillsDir: path.join(dir, 'skills'),
    mcpFile: path.join(dir, 'config.toml'),
    mcpFormat: 'codex-toml',
    enabled,
  };
}

/**
 * @param {object} o
 * @param {string} [o.home]        the user's home directory
 * @param {string} [o.hermesHome]  HERMES_HOME
 * @param {Record<string, { enabled?: boolean, extends?: string, label?: string, env?: { CLAUDE_CONFIG_DIR?: string } }>} [o.providers]
 *   agent providers a plugin reports (library targets, ADR 0033): one Claude target per provider that extends
 *   "claude" with its own CLAUDE_CONFIG_DIR; `enabled: false` marks a target as optional (off in that runner)
 * @param {object} [o.env]         environment (AGENTBOX_UI_CLAUDE_DIR, CODEX_HOME, AGENTBOX_UI_LIBRARY_TARGETS)
 * @returns {Array<object>} targets with id, kind, label, root, skillsDir, mcpFile, mcpFormat, enabled, writable
 */
export function discoverTargets({ home = os.homedir(), hermesHome, providers = {}, env = process.env } = {}) {
  const expand = (p) => (p ? String(p).replace(/^~(?=$|\/)/, home) : p);
  hermesHome = expand(hermesHome || env.HERMES_HOME || path.join(home, '.hermes'));
  providers = providers && typeof providers === 'object' ? providers : {};
  const out = [];
  const seen = new Map(); // real root -> target (one target per directory)
  const add = (t) => {
    const key = `${t.kind}:${real(t.root)}`;
    const known = seen.get(key);
    // The same dir reached twice (e.g. a provider pointing at the default dir): keep the first, enable it if either is.
    if (known) { known.enabled ||= t.enabled; return; }
    seen.set(key, t);
    out.push(t);
  };

  // ---- Hermes: the home and its profiles ----
  if (isDir(hermesHome)) {
    add(hermesTarget(hermesHome, { id: 'hermes', label: 'Ace' }));
    const profiles = path.join(hermesHome, 'profiles');
    let names = [];
    try { names = fs.readdirSync(profiles).filter((n) => !n.startsWith('.') && isDir(path.join(profiles, n)) && !isBotProfile(path.join(profiles, n))).sort(); } catch { /* none */ }
    for (const n of names) add(hermesTarget(path.join(profiles, n), { id: `hermes:${slug(n)}`, label: `Agentbox · ${n}`, profile: n }));
  }

  // ---- Claude Code: the default config dir + one per agent provider with its own CLAUDE_CONFIG_DIR ----
  const provEnabled = (id) => providers[id]?.enabled !== false;
  const defaultClaude = expand(envValue(env, 'AGENTBOX_UI_CLAUDE_DIR')) || path.join(home, '.claude');
  const defaultMcp = envValue(env, 'AGENTBOX_UI_CLAUDE_DIR') ? path.join(defaultClaude, '.claude.json') : path.join(home, '.claude.json');
  if (isDir(defaultClaude) || exists(defaultMcp)) {
    add(claudeTarget(defaultClaude, { id: 'claude', label: 'Claude Code', provider: providers.claude ? 'claude' : null, enabled: provEnabled('claude'), mcpFile: defaultMcp }));
  }
  for (const [pid, p] of Object.entries(providers).sort(([a], [b]) => a.localeCompare(b))) {
    if (!p || typeof p !== 'object' || pid === 'claude') continue;
    const dir = expand(p.env?.CLAUDE_CONFIG_DIR);
    if (p.extends !== 'claude' || !dir) continue;
    add(claudeTarget(dir, { id: `claude:${slug(pid)}`, label: p.label || `Claude · ${pid}`, provider: pid, enabled: p.enabled !== false }));
  }

  // ---- Codex ----
  const codexHome = expand(env.CODEX_HOME) || path.join(home, '.codex');
  if (isDir(codexHome)) add(codexTarget(codexHome, { provider: providers.codex ? 'codex' : null, enabled: provEnabled('codex') }));

  // ---- extra targets from the environment: kind=path[=label] ----
  for (const raw of String(envValue(env, 'AGENTBOX_UI_LIBRARY_TARGETS') || '').split(path.delimiter).map((x) => x.trim()).filter(Boolean)) {
    const [kind, p, label] = raw.split('=');
    const dir = expand(p);
    if (!dir || !path.isAbsolute(dir)) { console.warn(`AGENTBOX_UI_LIBRARY_TARGETS: ignoring "${raw}" (needs kind=/absolute/path)`); continue; }
    const id = `${kind}:${slug(label || path.basename(dir))}`;
    if (kind === 'hermes') add(hermesTarget(dir, { id, label: label || `Agentbox · ${path.basename(dir)}` }));
    else if (kind === 'claude') add(claudeTarget(dir, { id, label: label || `Claude · ${path.basename(dir)}` }));
    else if (kind === 'codex') add(codexTarget(dir, { id, label: label || `Codex · ${path.basename(dir)}` }));
    else console.warn(`AGENTBOX_UI_LIBRARY_TARGETS: unknown kind "${kind}" (hermes, claude or codex)`);
  }

  // Unique ids (two providers whose names slug the same).
  const ids = new Set();
  for (const t of out) {
    let id = t.id, n = 2;
    while (ids.has(id)) id = `${t.id}-${n++}`;
    t.id = id;
    ids.add(id);
    t.writable = writable(t.root);
  }
  return out;
}

/** What the client sees of a target: no absolute paths beyond the home-relative form. */
export function targetView(t, home = os.homedir()) {
  const short = (p) => (p && p.startsWith(home + path.sep) ? `~/${p.slice(home.length + 1)}` : p);
  return { id: t.id, kind: t.kind, label: t.label, profile: t.profile ?? null, provider: t.provider ?? null, enabled: t.enabled, writable: t.writable, root: short(t.root), skillsDir: short(t.skillsDir), mcpFile: short(t.mcpFile) };
}
