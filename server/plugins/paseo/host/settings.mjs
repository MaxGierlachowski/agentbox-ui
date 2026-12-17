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
  };
}
