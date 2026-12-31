// The inbox history: what happened across all chats (approvals asked and answered, finished turns,
// errors, agents of plugin sources that finished or failed). Open requests themselves are not stored here;
// they are always derived live from Hermes and the agent sources (see openItems() in server.mjs).
// Lives in <data-dir>/inbox.json, bounded by age and count.

import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';

// Entries written before agent sources were plugins (ADR 0033): their source and kinds named the one source
// there was. They become entries of that agent source, so the Agents filter and the plugin switch treat
// them like new ones.
const LEGACY_SOURCE = { id: 'paseo', label: 'Paseo' };
const LEGACY_KINDS = { 'paseo-done': 'agent-done', 'paseo-error': 'agent-error', 'paseo-limit': 'agent-limit' };
export function migrate(x) {
  if (!x || x.source !== LEGACY_SOURCE.id) return x;
  return { ...x, source: 'agent', provider: LEGACY_SOURCE.id, providerLabel: LEGACY_SOURCE.label, kind: LEGACY_KINDS[x.kind] || x.kind };
}

export class Inbox extends EventEmitter {
  constructor(dir, { maxItems = 1000, maxDays = 30 } = {}) {
    super();
    this.file = path.join(dir, 'inbox.json');
    this.maxItems = maxItems;
    this.maxDays = maxDays;
    fs.mkdirSync(dir, { recursive: true });
    try { this.items = JSON.parse(fs.readFileSync(this.file, 'utf8')).items || []; } catch { this.items = []; }
    this.items = this.items.map(migrate);
    this.byId = new Map(this.items.map((x) => [x.id, x]));
    this.prune();
  }

  prune() {
    const cut = Date.now() / 1000 - this.maxDays * 86400;
    this.items = this.items.filter((x) => x.at >= cut).sort((a, b) => b.at - a.at) // An approval of a helper that ran out (ADR 0043) is not pushed out by newer entries, only by age.
      .filter((x, i) => i < this.maxItems || (!!x.helper?.expired && !x.helper.expired.asked));
    this.byId = new Map(this.items.map((x) => [x.id, x]));
  }

  save() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      const tmp = `${this.file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify({ items: this.items }), { mode: 0o600 });
      fs.renameSync(tmp, this.file);
    }, 300);
  }

  has(id) { return this.byId.has(id); }
  get(id) { return this.byId.get(id) || null; }

  /**
   * Adds an entry once (the id makes it idempotent). Returns the entry if it is new, otherwise null.
   * kind: approval | clarify | permission | done | error | agent-done | agent-error | agent-limit | automation | snooze
   */
  add(entry) {
    if (this.byId.has(entry.id)) return null;
    const item = { read: false, at: Date.now() / 1000, ...entry };
    this.items.unshift(item);
    this.byId.set(item.id, item);
    if (this.items.length > this.maxItems * 1.1) this.prune();
    this.save();
    this.emit('item', item);
    return item;
  }

  /** Records how a request ended: answered here (with the answer), elsewhere, or expired. */
  resolve(id, resolution) {
    const item = this.byId.get(id);
    if (!item || item.resolution) return null;
    item.resolution = { at: Date.now() / 1000, ...resolution };
    this.save();
    this.emit('item', item);
    return item;
  }

  /** Fills in details that arrived later (e.g. the command of an agent's permission). */
  update(id, patch, { publish = true } = {}) {
    const item = this.byId.get(id);
    if (!item) return null;
    Object.assign(item, patch);
    this.save();
    this.emit('item', item, { publish });
    return item;
  }

  markRead(ids) {
    const changed = [];
    for (const item of this.items) {
      if (item.read || (ids !== 'all' && !ids.includes(item.id))) continue;
      item.read = true;
      changed.push(item.id);
    }
    if (changed.length) this.save();
    return changed;
  }

  /** `visible`: entries to count (an agent source that is switched off hides its entries). */
  unread(visible = () => true) { return this.items.reduce((n, x) => n + (x.read || !visible(x) ? 0 : 1), 0); }

  list({ limit = 500, before = Infinity, visible = () => true } = {}) {
    return this.items.filter((x) => x.at < before && visible(x)).slice(0, limit);
  }

  /**
   * Clears history entries a person no longer wants to see (a stale automation report, a cleared-up
   * error). `ids: 'all'` clears every entry currently visible per `visible`; otherwise only the ids given.
   * Open requests are derived live elsewhere and are never stored here, so there is nothing to dismiss
   * for those. Returns the ids actually removed.
   */
  dismiss(ids, visible = () => true) {
    const all = ids === 'all';
    const removed = [];
    this.items = this.items.filter((x) => {
      const hit = (all || ids.includes(x.id)) && visible(x);
      if (hit) removed.push(x.id);
      return !hit;
    });
    if (removed.length) {
      for (const id of removed) this.byId.delete(id);
      this.save();
    }
    return removed;
  }
}
