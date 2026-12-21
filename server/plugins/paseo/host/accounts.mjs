// The Claude account pool of paseo-multi-account, for the usage-limit indicator (server/src/agent-limit.mjs poolRecovery):
// which accounts are free now and when a limited one is free again, and which account an agent runs on.
//   usage    `paseo-claude-accounts list --usage` (JSON on stdout; the daemon caches usage for 2 minutes).
//            Read on demand only while a card shows a limit, at most every `ttl` ms.
//   agents   $PASEO_HOME/claude-accounts.json `agents` / `pinned` (agent id -> account id), re-read when it
//            changes. An agent stays on that account: only its reset frees it (other free accounts do not).
// Off (null pool) when the command is not configured or fails: the indicator then works from the limit
// message alone.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { toSecs } from '../../../src/agent-limit.mjs';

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
    this.inFlight = false;
    this.map = { mtime: 0, agents: {} };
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

  refresh() {
    if (!this.cmd || this.inFlight) return;
    this.inFlight = true;
    this.fetchedAt = Date.now();
    this.run(this.cmd.file, [...this.cmd.args, 'list', '--usage'], { timeout: 20_000, maxBuffer: 1 << 20 }, (err, stdout) => {
      this.inFlight = false;
      if (err) return; // transient failure: keep whatever proof we already have, never wipe it to null
      let next = null;
      try { next = JSON.parse(String(stdout)); } catch { next = null; }
      if (!next) return; // malformed output: same as a failure, keep the last proof
      this.listAt = Date.now() / 1000;
      const before = JSON.stringify(this.list ? poolFromList(this.list) : null);
      this.list = next;
      if (JSON.stringify(poolFromList(next)) !== before) this.emit('change');
    });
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
