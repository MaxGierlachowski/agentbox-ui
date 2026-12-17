// What the Paseo plugin needs inside Paseo itself, for its settings page (ADR 0033): the Paseo plugins paseo-mcp
// (Hermes' tools, the stdio launcher, local discovery) and paseo-multi-account (several Claude logins, the account
// pool of the usage-limit indicator). Read from $PASEO_HOME (config.json, paseo-mcp.local.json,
// claude-accounts.json); "Set up" installs a missing one with Paseo's own CLI (`paseo plugin install
// github:<repo>`), only when the user presses it.

import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

export const PASEO_PLUGINS = {
  'paseo-mcp': { ids: ['paseo-mcp'], repo: 'MaxGierlachowski/paseo-mcp', label: 'paseo-mcp (Paseo plugin)' },
  'paseo-multi-account': { ids: ['claude-accounts-usage', 'paseo-multi-account'], repo: 'MaxGierlachowski/paseo-multi-account', label: 'paseo-multi-account (Paseo plugin)' },
};

const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const isFile = (f) => { try { return fs.statSync(f).isFile(); } catch { return false; } };

/** Paseo's CLI: on PATH, else inside the macOS app. */
export function findPaseoCli(env = process.env) {
  const onPath = (env.PATH || '').split(path.delimiter).map((d) => d && path.join(d, 'paseo')).find((f) => f && isFile(f));
  if (onPath) return onPath;
  const app = '/Applications/Paseo.app/Contents/Resources/bin/paseo';
  return isFile(app) ? app : null;
}

/** State of the two Paseo plugins in a Paseo home. */
export function paseoPlugins(paseoHome) {
  const cfg = readJson(path.join(paseoHome, 'config.json')) || {};
  const installed = cfg.plugins && typeof cfg.plugins === 'object' ? cfg.plugins : {};
  const pluginsOn = cfg.pluginsEnabled !== false;
  const out = {};
  for (const [key, p] of Object.entries(PASEO_PLUGINS)) {
    const id = p.ids.find((x) => installed[x]);
    out[key] = { installed: !!id, enabled: !!id && installed[id].enabled !== false && pluginsOn, id: id || null, pluginsOn };
  }
  const disc = readJson(path.join(paseoHome, 'paseo-mcp.local.json'));
  out['paseo-mcp'].discovery = disc ? { url: disc.url || null, error: disc.error || null, server: disc.server || null } : null;
  const acc = readJson(path.join(paseoHome, 'claude-accounts.json'));
  out['paseo-multi-account'].accounts = acc?.identities && typeof acc.identities === 'object' ? Object.keys(acc.identities).length : null;
  return out;
}

/** `paseo plugin install github:<repo>` (Paseo asks nothing more on the CLI); resolves with its last lines. */
export function installPaseoPlugin(cli, repo, { paseoHome, timeoutMs = 8 * 60_000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cli, ['plugin', 'install', `github:${repo}`], { env: { ...process.env, PASEO_HOME: paseoHome }, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    const t = setTimeout(() => { child.kill('SIGTERM'); reject(new Error('paseo plugin install: timed out')); }, timeoutMs);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    child.on('error', (err) => { clearTimeout(t); reject(err); });
    child.on('close', (code) => {
      clearTimeout(t);
      const tail = out.replace(/\x1b\[[0-9;]*m/g, '').trim().split('\n').slice(-3).join(' ').slice(0, 400);
      if (code === 0) resolve(tail); else reject(new Error(`paseo plugin install github:${repo} failed (${code}): ${tail}`));
    });
    child.stdin.end('y\n');
  });
}
