// The built-in MCP server (`agentbox-ui mcp`, ADR 0031) is part of every Hermes profile: mcp_servers.agentbox-ui
// in the config.yaml of the Hermes home and of every profile under <home>/profiles/. It is not optional:
//   - written on start and on every library scan (every few seconds), so a new profile gets it at once;
//   - an entry that is missing, switched off (enabled: false) or changed is put back as it should be;
//   - nothing is written when it is already right (no churn, no .bak);
//   - the rest of config.yaml stays as it is (the library's YAML writer keeps comments and other keys).
// Claude Code and Codex configs (coding agents' own) are never written: the tools are for Hermes chats only.
//
// The entry is the same whichever Agentbox UI writes it: it names the profile's home only, never a URL or a
// token. The MCP process finds the backend serving that profile through <profile home>/agentbox-ui-mcp.json,
// which only that backend writes (writeDiscovery). So a profile's chats reach their own profile's board, never
// another one's, and two backends for two profiles do not fight over the entries.

import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { writeHermesServer } from './library/mcp.mjs';
import { parseHermesYaml } from './library/fsutil.mjs';

export const SERVER_NAME = 'agentbox-ui';
export const DISCOVERY_FILE = 'agentbox-ui-mcp.json';

/** The Hermes root of a home (a profile's home is <root>/profiles/<name>). */
export function hermesRoot(home) {
  const h = path.resolve(home);
  return path.basename(path.dirname(h)) === 'profiles' ? path.dirname(path.dirname(h)) : h;
}

/**
 * The root and every profile directory under it, the root first. A name Hermes recorded as deleted or renamed
 * away (`profiles/.deleted/<name>`) is not a profile, even while a directory of that name is still there (a delete
 * under way, or a writer still bound to the old name): writing a config.yaml into it would race the delete and give
 * the leftover directory a profile's identity again.
 */
export function hermesHomes(root) {
  const out = [path.resolve(root)];
  const dir = path.join(out[0], 'profiles');
  const retired = (name) => fs.existsSync(path.join(dir, '.deleted', name));
  let names = [];
  try { names = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith('.') && !retired(d.name)).map((d) => d.name).sort(); } catch { /* no profiles */ }
  for (const n of names) out.push(path.join(dir, n));
  return out;
}

export const profileName = (home) => (path.basename(path.dirname(path.resolve(home))) === 'profiles' ? path.basename(home) : 'default');

/** The config.yaml entry for one profile: our own node and CLI, the profile's home. */
export function selfEntry({ node = process.execPath, bin, home }) {
  return {
    command: node,
    args: [bin, 'mcp'],
    env: { AGENTBOX_UI_MCP_HERMES_HOME: path.resolve(home), AGENTBOX_UI_MCP_PROFILE: profileName(home) },
  };
}

// Stable form for comparing entries (key order does not matter).
const canon = (v) => (Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon(v[k])])) : v);
export const sameEntry = (a, b) => JSON.stringify(canon(a ?? null)) === JSON.stringify(canon(b ?? null));

/**
 * Puts the entry into every home's config.yaml where it is missing or not as it should be. A profile directory
 * without config.yaml gets one with just this entry (Hermes fills in its defaults). A config.yaml that does
 * not parse is reported and left alone.
 * @param {{ homes: string[], entryFor: (home: string) => object }} opts
 * @returns {{ home: string, file: string, status: 'added'|'restored'|'unchanged'|'error', error?: string }[]}
 */
export function ensureEntries({ homes, entryFor }) {
  const out = [];
  for (const home of homes) {
    const file = path.join(path.resolve(home), 'config.yaml');
    try {
      if (!fs.existsSync(path.dirname(file))) continue;
      const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
      const cur = (parseHermesYaml(text) || {})?.mcp_servers?.[SERVER_NAME];
      const entry = entryFor(home);
      if (sameEntry(cur, entry)) { out.push({ home, file, status: 'unchanged' }); continue; }
      writeHermesServer(file, SERVER_NAME, entry);
      out.push({ home, file, status: cur === undefined ? 'added' : 'restored' });
    } catch (err) {
      out.push({ home, file, status: 'error', error: err.message });
    }
  }
  return out;
}

/** Where the MCP process of `home` finds its backend: written by the backend serving that profile (0600). */
export function writeDiscovery(home, info) {
  const file = path.join(path.resolve(home), DISCOVERY_FILE);
  const data = `${JSON.stringify(info, null, 2)}\n`;
  try { if (fs.readFileSync(file, 'utf8') === data) return false; } catch { /* new */ }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, data, { mode: 0o600 });
  fs.renameSync(tmp, file);
  return true;
}

/** The backend serving `home` ({ url, tokenFile, profile }), or an error that says what is missing. */
export function readDiscovery(home) {
  const file = path.join(path.resolve(home), DISCOVERY_FILE);
  let info;
  try { info = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {
    throw new Error(`no Agentbox UI serves the board of Hermes profile "${profileName(home)}" (${file} is missing); its board is the one of an Agentbox UI started with HERMES_HOME=${path.resolve(home)}`);
  }
  if (!info?.url || !info?.tokenFile) throw new Error(`${file} is incomplete`);
  return info;
}

const MCP_RELOAD_NOTICE_FILE = 'mcp-reload-notified.json';

/**
 * Whether the user should be told again that Hermes needs an MCP reload to pick up the board
 * tools: once per install/version, never again just because the gateway reconnected or the
 * earlier inbox item was marked read/dismissed. `reload.mcp` can legitimately return
 * `confirm_required` on every single gateway reconnect until the user actually reloads, so
 * gating on "no unread item with this title" alone re-notifies every time the old one is
 * cleared. Persists the last-notified version in `dataDir`; returns true (and records
 * `version`) only the first time it is asked for that version.
 */
export function shouldNotifyMcpReload(dataDir, version) {
  const file = path.join(dataDir, MCP_RELOAD_NOTICE_FILE);
  let last;
  try { last = JSON.parse(fs.readFileSync(file, 'utf8')).version; } catch { /* never notified */ }
  if (last === version) return false;
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ version }));
  return true;
}
