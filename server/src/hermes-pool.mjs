// Hermes' own credential pool (~/.hermes/auth.json credential_pool), status fields only, for the usage-limit
// indicator of Hermes' own turns (src/agent-limit.mjs hermesRecovery, ADR 0021), and the one-way fingerprint of
// a Claude login (`claude_owner_fp`) so Settings → Usage shows a subscription once that Hermes and a coding
// agent share (src/subscriptions.mjs).

import fs from 'node:fs';
import path from 'node:path';
import { hermesPoolFromAuth } from './agent-limit.mjs';

export class HermesPool {
  constructor({ hermesHome, readFile = fs.readFileSync, stat = fs.statSync } = {}) {
    this.file = hermesHome ? path.join(hermesHome, 'auth.json') : null;
    this.io = { readFile, stat };
    this.cache = { mtimeMs: -1, size: -1, pools: null };
  }

  /** [{ provider, label, status, until, clearedAt }] of one provider (or all), or null when unreadable. */
  credentials(provider) {
    const pools = this.read();
    return pools ? hermesPoolFromAuth({ credential_pool: pools }, provider) : null;
  }

  /** The distinct login fingerprints (claude_owner_fp) of a provider's usable credentials; [] when none is known. */
  owners(provider) {
    const list = this.read()?.[provider];
    if (!Array.isArray(list)) return [];
    return [...new Set(list.filter((c) => c.last_status !== 'dead' && c.owner).map((c) => c.owner))];
  }

  read() {
    if (!this.file) return null;
    try {
      const st = this.io.stat(this.file);
      if (st.mtimeMs !== this.cache.mtimeMs || st.size !== this.cache.size) {
        let pools = null;
        try {
          // Keep only the status fields of each credential; the parsed document is dropped right away.
          const doc = JSON.parse(this.io.readFile(this.file, 'utf8'));
          pools = Object.fromEntries(Object.entries(doc?.credential_pool || {}).filter(([, v]) => Array.isArray(v)).map(([k, v]) => [k, v.map((c) => ({
            label: c?.label, last_status: c?.last_status, last_status_at: c?.last_status_at, last_error_reset_at: c?.last_error_reset_at, status_cleared_at: c?.status_cleared_at,
            owner: typeof c?.claude_owner_fp === 'string' && /^[0-9a-f]{16}$/.test(c.claude_owner_fp) ? c.claude_owner_fp : null,
          }))]));
        } catch { pools = null; }
        this.cache = { mtimeMs: st.mtimeMs, size: st.size, pools };
      }
    } catch { return null; }
    return this.cache.pools;
  }
}
