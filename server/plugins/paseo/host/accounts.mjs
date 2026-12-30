// The Claude account pool of paseo-multi-account, for the usage-limit indicator (server/src/agent-limit.mjs poolRecovery):
// which accounts are free now and when a limited one is free again, and which account an agent runs on.
//   usage    `paseo-claude-accounts list --usage` (JSON on stdout; the daemon caches usage for 2 minutes).
//            Read on demand only while a card shows a limit, at most every `ttl` ms.
//   agents   $PASEO_HOME/claude-accounts.json `agents` / `pinned` (agent id -> account id), re-read when it
//            changes. An agent stays on that account: only its reset frees it (other free accounts do not).
// Off (null pool) when the command is not configured or fails: the indicator then works from the limit
// message alone.
// The same list also feeds Settings → Usage (`subscriptions`): each account's plan and usage windows, and a
// one-way hash of its Claude login so the backend can tell when Hermes is signed in to the same subscription.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { toSecs } from '../../../src/agent-limit.mjs';
import { accountLabel } from '../account-label.mjs';

/**
 * The account pool from `paseo-claude-accounts list --usage` (paseo-multi-account): per account whether
 * it is limited now (a usage window at 100 %) and when it is free again (the latest reset among its full
 * windows). Accounts whose login does not work count as not usable (neither free nor a reset to wait for).
 * @returns {{ id: string, label: string, active: boolean, usable: boolean, limited: boolean, resetAt: number|null }[]}
 */
export function poolFromList(json, { now = Date.now() / 1000 } = {}) {
  const out = [];
  for (const a of json?.accounts || []) {
    if (!a?.id) continue;
    const u = a.usage;
    const usable = !u || u.status === 'available';
    const full = (u?.windows || []).filter((w) => typeof w.usedPct === 'number' && w.usedPct >= 100);
    const resets = full.map((w) => toSecs(w.resetsAt)).filter((x) => x != null && x > now);
    // A full window whose reset has passed is free again (the cached usage is up to 2 minutes old).
    const limited = full.length > 0 && (resets.length > 0 || full.some((w) => !w.resetsAt));
    out.push({ id: a.id, label: a.label || a.id, active: !!a.active, usable, limited: usable && limited, resetAt: resets.length ? Math.max(...resets) : null });
  }
  return out;
}

/**
 * The owner of a Claude login as Hermes fingerprints it in auth.json (`claude_owner_fp`, its
 * anthropic_credentials.claude_owner_fingerprint): the first 16 hex of sha256("<accountUuid>\0<organizationUuid>").
 * One way: neither id nor anything secret leaves this function. Null without an account id.
 */
export function ownerFingerprint(oauthAccount) {
  const account = String(oauthAccount?.accountUuid || '');
  if (!account) return null;
  return createHash('sha256').update(`${account}\0${String(oauthAccount?.organizationUuid || '')}`).digest('hex').slice(0, 16);
}

/** `<configDir>/.claude.json` -> ownerFingerprint of its login (only `oauthAccount` is looked at), or null. */
export function readOwner(configDir, { readFile = fs.readFileSync } = {}) {
  if (typeof configDir !== 'string' || !path.isAbsolute(configDir)) return null;
  try { return ownerFingerprint(JSON.parse(readFile(path.join(configDir, '.claude.json'), 'utf8'))?.oauthAccount); } catch { return null; }
}

const ms = (v) => { const s = toSecs(v); return s == null ? null : Math.round(s * 1000); };

/**
 * Settings → Usage: one entry per account of `list --usage` with its plan and windows (percent used, reset
 * in ms). An account whose usage cannot be read says why (`reason`, the CLI's short message); one without
 * windows (an API key, nothing to show) is left out. No e-mail, no config dir, no token.
 * @returns {{ id: string, label: string, plan: string|null, owner: string|null, reason: string|null, windows: { id: string, label: string, usedPct: number, resetsAt: number|null }[] }[]}
 */
export function subscriptionsFromList(json, { ownerOf = () => null } = {}) {
  const out = [];
  for (const a of json?.accounts || []) {
    const u = a?.usage;
    if (!a?.id || !u || typeof u !== 'object') continue;
    const windows = (Array.isArray(u.windows) ? u.windows : [])
      .filter((w) => w && typeof w.usedPct === 'number' && Number.isFinite(w.usedPct))
      .map((w) => ({ id: String(w.id || ''), label: String(w.label || w.id || ''), usedPct: w.usedPct, resetsAt: ms(w.resetsAt) }));
    const ok = u.status === 'available';
    if (ok && !windows.length) continue;
    const reason = ok ? null : String(u.message || u.status || 'unavailable').slice(0, 160);
    out.push({ id: String(a.id), label: accountLabel(String(a.label || a.id)), plan: typeof u.planLabel === 'string' && u.planLabel.trim() ? u.planLabel.trim() : null, owner: ownerOf(a), reason, windows: ok ? windows : [] });
  }
  return out;
}

const onPath = (bin) => (process.env.PATH || '').split(path.delimiter).some((d) => d && fs.existsSync(path.join(d, bin)));

/** The command to run: an explicit one (a path to the .mjs works too), else the CLI if it is on PATH. */
export function accountsCommand(configured) {
  const c = String(configured ?? '').trim();
  if (c === 'off') return null;
  const cmd = c || (onPath('paseo-claude-accounts') ? 'paseo-claude-accounts' : '');
  if (!cmd) return null;
  return /\.m?js$/.test(cmd) ? { file: process.execPath, args: [cmd] } : { file: cmd, args: [] };
}

export class Accounts extends EventEmitter {
  constructor({ command, paseoHome, ttl = 60_000, run = execFile } = {}) {
    super();
    this.cmd = accountsCommand(command);
    this.mapFile = paseoHome ? path.join(paseoHome, 'claude-accounts.json') : null;
    this.ttl = ttl;
    this.run = run;
    this.list = null; // last `list --usage` JSON
    this.fetchedAt = 0;
    this.listAt = 0; // unix s of the last successful read
    this.inFlight = null; // the read on its way (a promise)
    this.error = null; // why the last read failed (null after a good one)
    this.map = { mtime: 0, agents: {} };
    this.owners = new Map(); // configDir -> { mtime, owner }
  }

  get enabled() { return !!this.cmd; }

  /** True while a configured command has not yet proven anything (no successful fetch so far). A command
   *  that was never configured ('off', unset) is excluded: it is never going to prove anything, so it is not
   *  "pending" — that case keeps today's fallback instead of a "checking…" that would never resolve. */
  get pending() { return !!this.cmd && this.list === null; }

  /** The pool as of the last read (null: unknown); starts a refresh in the background when stale. */
  pool(now = Date.now()) {
    if (!this.cmd) return null;
    if (now - this.fetchedAt > this.ttl) this.refresh();
    return this.list ? poolFromList(this.list, { now: now / 1000 }) : null;
  }

  /** Starts a read unless one is on its way; resolves when it is over (never rejects). */
  refresh() {
    if (!this.cmd) return Promise.resolve();
    if (this.inFlight) return this.inFlight;
    this.fetchedAt = Date.now();
    this.inFlight = new Promise((resolve) => {
      this.run(this.cmd.file, [...this.cmd.args, 'list', '--usage'], { timeout: 20_000, maxBuffer: 1 << 20 }, (err, stdout) => {
        this.inFlight = null;
        resolve();
        // A failure keeps whatever proof we already have, never wipes it to null. Only the kind of failure
        // is kept: the CLI's stderr could name paths or accounts.
        if (err) { this.error = err.killed ? 'timed out' : err.code === 'ENOENT' ? 'command not found' : 'the command failed'; return; }
        let next = null;
        try { next = JSON.parse(String(stdout)); } catch { next = null; }
        if (!next) { this.error = 'unreadable answer'; return; } // malformed output: same as a failure
        this.error = null;
        this.listAt = Date.now() / 1000;
        const before = JSON.stringify(this.list ? poolFromList(this.list) : null);
        this.list = next;
        if (JSON.stringify(poolFromList(next)) !== before) this.emit('change');
      });
    });
    return this.inFlight;
  }

  /**
   * Settings → Usage: the accounts with their plan and windows (subscriptionsFromList), read again when the
   * last read is older than `maxAge` ms. `at`: ms of the reading (null: none yet); `error`: why the latest
   * read failed, the older reading stays. Null when no command is configured.
   */
  async subscriptions({ maxAge = 120_000, now = Date.now } = {}) {
    if (!this.cmd) return null;
    const age = now() - this.fetchedAt;
    // Without any reading a failed read is tried again sooner, but not on every page load.
    if (this.inFlight || age > maxAge || (!this.list && age > 15_000)) await this.refresh();
    const accounts = this.list ? subscriptionsFromList(this.list, { ownerOf: (a) => this.ownerOf(a.configDir) }) : [];
    return { at: this.list ? Math.round(this.listAt * 1000) : null, error: this.error, accounts };
  }

  /** ownerFingerprint of the login in an account's config dir, re-read when its .claude.json changes. */
  ownerOf(configDir) {
    if (typeof configDir !== 'string' || !path.isAbsolute(configDir)) return null;
    try {
      const { mtimeMs } = fs.statSync(path.join(configDir, '.claude.json'));
      const hit = this.owners.get(configDir);
      if (hit?.mtime === mtimeMs) return hit.owner;
      const owner = readOwner(configDir);
      this.owners.set(configDir, { mtime: mtimeMs, owner });
      return owner;
    } catch { return null; }
  }

  /** The account an agent runs on (paseo-multi-account's assignment, else the account it is pinned to), or null. */
  accountOf(agentId) {
    if (!this.mapFile || !agentId) return null;
    try {
      const st = fs.statSync(this.mapFile);
      if (st.mtimeMs !== this.map.mtime) {
        const doc = JSON.parse(fs.readFileSync(this.mapFile, 'utf8'));
        this.map = { mtime: st.mtimeMs, agents: doc.agents || {}, pinned: doc.pinned || {} };
      }
    } catch { return null; }
    return this.map.agents[agentId] || this.map.pinned?.[agentId] || null;
  }
}
