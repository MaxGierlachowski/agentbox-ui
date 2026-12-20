// What the Paseo plugin connects to: its settings (Settings → Plugins → Paseo), and where one is not set, the
// environment as before the plugin existed (PASEO_*, AGENTBOX_UI_PASEO_*, AGENTBOX_UI_ACCOUNTS_CMD, the CLI
// flags of `agentbox-ui serve`). `stored` are the values the user saved (unset keys are missing), `env(key, flag)`
// reads the backend's configuration (flag > environment > .env file), '' when absent.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const expand = (p) => (p ? String(p).replace(/^~(?=$|\/)/, os.homedir()) : p);
const text = (v) => (typeof v === 'string' && v.trim() ? v.trim() : '');

/**
 * @param {{ stored: object, secret: (key: string) => string|null, env: (key: string, flag?: string) => string, hermesHome: string }} o
 */
export function paseoSettings({ stored = {}, secret = () => null, env = () => '', hermesHome }) {
  const pick = (key, ...envs) => text(stored[key]) || envs.map((e) => text(env(...e))).find(Boolean) || '';
  const paseoHome = expand(pick('paseoHome', ['PASEO_HOME', 'paseo-home'])) || path.join(os.homedir(), '.paseo');
  const mcpConfig = expand(text(env('PASEO_MCP_CONFIG', 'paseo-mcp-config'))) || path.join(os.homedir(), '.config', 'paseo-mcp', 'config.json');
  let url = pick('daemonUrl', ['PASEO_DAEMON_URL', 'paseo-url']);
  if (!url) {
    try { url = JSON.parse(fs.readFileSync(mcpConfig, 'utf8')).daemonUrl || ''; } catch { /* no paseo-mcp config */ }
  }
  const source = ['auto', 'mcp', 'daemon'].includes(stored.source) ? stored.source : (text(env('AGENTBOX_UI_PASEO_SOURCE', 'paseo-source')) || 'auto');
  return {
    // AGENTBOX_UI_PASEO=off keeps the plugin off even when it is switched on (an operator's override).
    off: text(env('AGENTBOX_UI_PASEO', 'paseo')) === 'off',
    source,
    url: url || 'ws://127.0.0.1:6767/ws',
    mcp: {
      command: pick('mcpCommand', ['PASEO_MCP_COMMAND', 'paseo-mcp-command']),
      url: pick('mcpUrl', ['PASEO_MCP_URL', 'paseo-mcp-url']),
      token: text(secret('mcpToken')) || text(env('PASEO_MCP_TOKEN', 'paseo-mcp-token')),
      writeToken: text(secret('mcpWriteToken')) || text(env('PASEO_MCP_WRITE_TOKEN', 'paseo-mcp-write-token')),
    },
    respond: typeof stored.respond === 'boolean' ? stored.respond : text(env('AGENTBOX_UI_PASEO_RESPOND', 'paseo-respond')) !== 'off',
    opsLoopFile: expand(pick('opsLoopFile', ['PASEO_OPS_FILE', 'paseo-ops-file'])) || path.join(hermesHome, 'ops-loop', 'paseo.json'),
    accountsCmd: expand(pick('accountsCommand', ['AGENTBOX_UI_ACCOUNTS_CMD', 'accounts-cmd'])),
    paseoHome,
    profiles: Array.isArray(stored.profiles) ? stored.profiles.map((x) => String(x).trim()).filter(Boolean) : [],
    // Label filters whose agent-done/failed/limit events skip the inbox and push (see isQuiet in source.mjs).
    quietLabels: quietLabelsOf(stored.quietLabels, env('AGENTBOX_UI_PASEO_QUIET_LABELS', 'paseo-quiet-labels')),
  };
}

/**
 * The stored setting (a list of `key=value,...[,unbridged]` strings) when it names any filter, else the
 * environment fallback (a JSON array of `{ labels, unbridged }`). Default empty: nothing is quieted.
 */
function quietLabelsOf(stored, envJson) {
  if (Array.isArray(stored) && stored.length) return stored.map(parseQuietFilter).filter(Boolean);
  let raw = [];
  if (text(envJson)) { try { raw = JSON.parse(envJson); } catch { raw = []; } }
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((f) => f && typeof f === 'object' && f.labels && typeof f.labels === 'object')
    .map((f) => ({ labels: { ...f.labels }, unbridged: !!f.unbridged }));
}

// `origin=automation,team=ops,unbridged` → { labels: { origin: 'automation', team: 'ops' }, unbridged: true }.
// null when the entry names no label (or a label without a value).
function parseQuietFilter(entry) {
  const labels = {};
  let unbridged = false;
  for (const part of String(entry).split(',').map((x) => x.trim()).filter(Boolean)) {
    if (part === 'unbridged') { unbridged = true; continue; }
    const eq = part.indexOf('=');
    const key = eq > 0 ? part.slice(0, eq).trim() : '';
    const value = eq > 0 ? part.slice(eq + 1).trim() : '';
    if (!key || !value) return null;
    labels[key] = value;
  }
  return Object.keys(labels).length ? { labels, unbridged } : null;
}
