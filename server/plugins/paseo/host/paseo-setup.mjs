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

/**
 * Whether `paseoHome` is reachable and belongs to this process's own user, so paseoPlugins()'s file read
 * can be trusted. A daemon can be perfectly reachable (over its ws:// URL) while its PASEO_HOME sits under
 * another OS user (different machine account running the daemon) — reading our own default `~/.paseo` then
 * only proves what is NOT installed for us, nothing about the daemon's plugins.
 *   reachable=true, sameUser=true   our own home, read it normally.
 *   reachable=false, sameUser=true  ENOENT: nothing there at all, still our own user — a real "not installed".
 *   otherwise (EACCES or a readable dir owned by a different uid)  not ours: don't trust the file read.
 */
export function paseoHomeOwnership(paseoHome, { stat = fs.statSync, uid = process.getuid?.() } = {}) {
  try {
    const st = stat(paseoHome);
    return { reachable: true, sameUser: uid == null || st.uid === uid, code: null };
  } catch (err) {
    if (err.code === 'ENOENT') return { reachable: false, sameUser: true, code: 'ENOENT' };
    return { reachable: false, sameUser: false, code: err.code || 'EUNKNOWN' };
  }
}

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

/**
 * One row of Settings' paseo-mcp / paseo-multi-account checks. `ownership` (paseoHomeOwnership) decides the
 * source of truth: same user reads `pp` (paseoPlugins(paseoHome)) exactly as before; otherwise the file is
 * not ours to read (a daemon running under another OS user) and the row falls back to proof of
 * function already on hand — never the misleading "not installed" a file we cannot see would always say.
 * `ownership.sameUser` alone is not the right gate for ENOENT. ENOENT (nothing at that path) can
 * mean either "genuinely never installed" (trust the absence) or "this process's own default PASEO_HOME was
 * simply never pointed at the daemon's real home" (the file read proves nothing, though we're nominally the
 * same OS user as the nonexistent path). Only a live connection can tell them apart: if it already proves the
 * plugin works, ENOENT is not "not installed" either — it falls back to the same proof-of-function path as a
 * foreign home, just with home-agnostic wording (we don't know it's "another OS user", only that our home
 * isn't the daemon's). Without that proof, ENOENT still means "not installed" (the real fresh-install case).
 *   mcpMode, mcpConnected  this source's current Paseo connection (source.paseo.mode / source.status().connected):
 *                          mode === 'mcp' while connected proves paseo-mcp itself is present and working.
 *   accountsPool           Accounts#pool() — non-null (even empty) proves the account-pool CLI reached a
 *                          real paseo-multi-account; null means we have no evidence either way.
 *   accountsPending        Accounts#pending — true while a configured account-pool CLI has not answered
 *                          yet (no successful fetch so far: fresh start, or every refresh since has failed).
 *                          Distinguishes "about to be proven, don't flip to a negative" from "no command
 *                          configured, never going to prove anything" (accountsPool stays null forever then
 *                          too, but accountsPending is false so the row keeps today's fallback).
 */
export function pluginCheckRow(key, p, { ownership, pp, mcpMode, mcpConnected, accountsPool, accountsPending, cli } = {}) {
  const proven = key === 'paseo-mcp' ? (mcpMode === 'mcp' && !!mcpConnected) : Array.isArray(accountsPool);
  // Pending: the proof source (the account-pool CLI, TTL'd in accounts.mjs) has not answered yet — right
  // after a restart, or while a refresh is still in flight/retrying. Not proven, but not a negative either:
  // show neutral "checking…" rather than flipping to "not installed"/"unknown" before the CLI gets a chance.
  // Only applies to paseo-multi-account: paseo-mcp's proof is a live socket connection, answered immediately.
  const pending = key !== 'paseo-mcp' && !proven && !!accountsPending;
  const foreign = ownership && !ownership.sameUser;
  const enoent = ownership && ownership.sameUser && ownership.code === 'ENOENT';
  const homeMissingButProven = enoent && proven;
  if (foreign || homeMissingButProven) {
    if (pending) return { id: key, label: p.label, state: 'warn', detail: 'checking…', action: null };
    const suffix = foreign ? '(daemon runs as another OS user)' : "(daemon not on this user's PASEO_HOME)";
    const detail = !proven ? `unknown — daemon ${foreign ? 'runs as another OS user' : "not on this user's PASEO_HOME"}`
      : key === 'paseo-mcp' ? `connected ${suffix}`
        : `${accountsPool.length} account${accountsPool.length === 1 ? '' : 's'} ${suffix}`;
    return { id: key, label: p.label, state: proven ? 'ok' : 'warn', detail, action: null };
  }
  if (enoent && pending) return { id: key, label: p.label, state: 'warn', detail: 'checking…', action: null };
  const s = pp[key];
  let detail = s.enabled ? 'loaded' : s.installed ? (s.pluginsOn ? 'installed, switched off in Paseo' : 'installed; Paseo plugins are off ("pluginsEnabled": true in config.json)') : 'not installed';
  if (key === 'paseo-mcp' && s.discovery) detail += s.discovery.error ? ` · ${s.discovery.error}` : s.discovery.server ? ` · ${s.discovery.server}` : '';
  if (key === 'paseo-multi-account' && s.accounts != null) detail += ` · ${s.accounts} account${s.accounts === 1 ? '' : 's'}`;
  return { id: key, label: p.label, state: s.enabled ? 'ok' : key === 'paseo-mcp' ? 'error' : 'warn', detail, action: !s.installed && cli ? { id: 'install', label: 'Set up' } : null };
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
