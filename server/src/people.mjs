// The people of a box as this server knows them (data/people.json): agentbox names the person with every request
// (X-Agentbox-Actor) and says when rights changed (POST /api/internal/members). Kept, because a push goes out and a
// card is given to somebody while that person is not here. Also what each of them has read and wants to hear about.
import path from 'node:path';
import { can, mayAnswer } from '../../shared/rights.ts';
import { seesPlace } from './access.mjs';
import { jsonFile } from './json-file.mjs';

const FIELDS = ['id', 'name', 'color', 'role', 'rights', 'projects'];
const same = (a, b) => FIELDS.every((k) => JSON.stringify(a?.[k]) === JSON.stringify(b?.[k]));
const REQUESTS = new Set(['approval', 'clarify', 'permission']);

export class People {
  constructor(dir, { now = () => Date.now() / 1000 } = {}) {
    this.now = now;
    this.file = jsonFile(path.join(dir, 'people.json'), { people: {}, notify: {}, read: {} });
    this.data = this.file.data;
  }

  /** The person as agentbox describes them now. */
  seen(actor) {
    const old = this.data.people[actor.id];
    if (old && !old.gone && !old.stale && same(old, actor)) return old;
    const next = Object.fromEntries(FIELDS.map((k) => [k, actor[k]]));
    this.data.people[actor.id] = { ...next, since: old?.since ?? this.now() };
    this.file.save();
    return this.data.people[actor.id];
  }

  /** Rights changed (`actor`: the new ones; without it they are not known until the next request), or gone. */
  changed({ id, gone, actor }) {
    if (!gone && actor?.id === id) return void this.seen(actor);
    const p = this.data.people[id];
    if (!p) return;
    if (gone) p.gone = true; else p.stale = true;
    this.file.save();
  }

  get(id) { return this.data.people[id] || null; }
  /** Somebody who is in the team and whose rights are known. */
  active(id) { const p = this.get(id); return p && !p.gone && !p.stale ? p : null; }
  list() { return Object.values(this.data.people).filter((p) => !p.gone); }
  /** Only then Ace is told who writes: alone on a box everything stays as it was. */
  several() { return this.list().length > 1; }

  // ---------- what somebody hears about ----------
  /** 'mine': own cards and what nobody is in charge of; 'all'. The owner heard about everything before there was a team. */
  notifyOf(who) { return this.data.notify[who.id] || (who.role === 'owner' ? 'all' : 'mine'); }
  setNotify(who, value) { this.data.notify[who.id] = value; this.file.save(); }

  /**
   * Whether an inbox entry, an open request or a push is this person's. `place`: its card (access.mjs), null for none.
   * An entry can name its `people` or the `right` it takes.
   */
  concerns(who, item, place) {
    if (item.people) return item.people.includes(who.id);
    if (item.right) return can(who, item.right);
    if (item.plugin) return can(who, 'plugins.use');
    if (!place && item.kind === 'automation') return who.projects === null && can(who, 'automations.manage');
    if (!seesPlace(who, place)) return false;
    const asks = REQUESTS.has(item.kind);
    const all = can(who, 'cards.all');
    if (asks && !(place ? mayAnswer(who, place) : all && can(who, 'approvals.answer'))) return false;
    if (!place) return all;
    if (place.assignee === who.id || this.notifyOf(who) === 'all') return true;
    // Nobody in charge, or somebody who is gone or may not answer: whoever may take care of it.
    const holder = place.assignee ? this.active(place.assignee) : null;
    const handled = holder && (!asks || mayAnswer(holder, place));
    return !handled && (asks || all);
  }

  // ---------- read, for each person ----------
  /** What was there before somebody came is not new to them; the owner keeps what they had not read. */
  isRead(who, item) {
    if (item.read || this.data.read[who.id]?.includes(item.id)) return true;
    return who.role !== 'owner' && !item.people && item.at < (this.get(who.id)?.since ?? 0);
  }

  markRead(who, items) {
    const ids = items.filter((x) => !this.isRead(who, x)).map((x) => x.id);
    if (!ids.length) return ids;
    this.data.read[who.id] = [...(this.data.read[who.id] || []), ...ids];
    this.file.save();
    return ids;
  }

  /** New again for everybody. */
  unread(id) {
    for (const [who, ids] of Object.entries(this.data.read)) if (ids.includes(id)) this.data.read[who] = ids.filter((x) => x !== id);
    this.file.save();
  }

  readByAnybody(id) { return Object.values(this.data.read).some((ids) => ids.includes(id)); }

  /** Drops what is no longer in the inbox. */
  prune(has) {
    for (const [who, ids] of Object.entries(this.data.read)) this.data.read[who] = ids.filter(has);
    this.file.save();
  }
}
