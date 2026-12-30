// Archived board cards (ADR 0028) and Chat-tab entries (ADR 0026). agentbox-ui state, never Hermes': a card's
// mark lives in data/board.json (`archived`), a feed entry's in data/quick-chat.json (`archived`). The Hermes
// session is neither changed nor deleted. New activity brings an entry back (snooze.mjs' wakesOn), restoring
// undoes it by hand.

import { EventEmitter } from 'node:events';

/**
 * Archive marks over one or more stores, each a `{ data, save() }` with its own `data.archived`
 * (id -> { at, msgId }). `storeOf(id)` says where a new mark goes (default: the first store). Emits `change`
 * with { ids, store } after marks were set or dropped (and saved).
 */
export class Archives extends EventEmitter {
  constructor(stores, { storeOf = null, now = () => Date.now() / 1000 } = {}) {
    super();
    this.stores = Array.isArray(stores) ? stores : [stores];
    this.storeOf = storeOf || (() => this.stores[0]);
    this.now = now;
    for (const st of this.stores) st.data.archived ||= {};
  }

  /** The store that holds the mark of `id`, or null. */
  holder(id) { return this.stores.find((st) => Object.hasOwn(st.data.archived, id)) || null; }
  get(id) { return this.holder(id)?.data.archived[id] ?? null; }
  /** Archived ids of one store or of all. */
  ids(store = null) { return (store ? [store] : this.stores).flatMap((st) => Object.keys(st.data.archived)); }
  count(store, visible = () => true) { return Object.keys(store.data.archived).filter(visible).length; }

  /** Archives `id`. msgId: the chat's last message now (see wakesOn). */
  archive(id, { msgId = 0, at = this.now() } = {}) { return this.archiveMany([{ id, msgId, at }])[0] ?? null; }

  /** Archives several at once (one save per store). @param {{ id: string, msgId?: number, at?: number }[]} list */
  archiveMany(list) {
    const touched = new Set();
    const marks = [];
    for (const { id, msgId = 0, at = this.now() } of list) {
      const st = this.storeOf(id);
      if (!st) continue;
      st.data.archived[id] = { at: Math.round(at), msgId };
      touched.add(st);
      marks.push(st.data.archived[id]);
    }
    for (const st of touched) st.save();
    if (touched.size) this.emit('change', { ids: list.map((x) => x.id) });
    return marks;
  }

  unarchive(id) { return this.unarchiveMany([id]).length > 0; }

  /** Restores several at once; returns the ids that were archived. */
  unarchiveMany(ids) {
    const touched = new Set();
    const done = [];
    for (const id of ids) {
      const st = this.holder(id);
      if (!st) continue;
      delete st.data.archived[id];
      touched.add(st);
      done.push(id);
    }
    for (const st of touched) st.save();
    if (done.length) this.emit('change', { ids: done });
    return done;
  }

  /**
   * One page of a store's archive, the latest archived first; keyset cursor "<at>:<id>".
   * @returns {{ ids: string[], nextCursor: string|null }}
   */
  page(store, { limit = 100, before = null, visible = () => true } = {}) {
    const all = Object.entries(store.data.archived)
      .filter(([id]) => visible(id))
      .map(([id, v]) => ({ id, at: v.at || 0 }))
      .sort((a, b) => b.at - a.at || (a.id < b.id ? 1 : -1));
    const cut = parseArchiveCursor(before);
    const rest = cut ? all.filter((x) => x.at < cut.ts || (x.at === cut.ts && x.id < cut.id)) : all;
    const ids = rest.slice(0, limit);
    return { ids: ids.map((x) => x.id), nextCursor: rest.length > limit ? `${ids.at(-1).at}:${ids.at(-1).id}` : null };
  }
}

export function parseArchiveCursor(raw) {
  if (!raw) return null;
  const i = raw.indexOf(':');
  const ts = Number(raw.slice(0, i));
  const id = raw.slice(i + 1);
  return i > 0 && Number.isFinite(ts) && id ? { ts, id } : null;
}
