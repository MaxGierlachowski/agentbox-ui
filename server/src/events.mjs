// The backend's event bus (ADR 0032): every source reports here, the system bot (src/system-bot.mjs) listens.
// Sources (server.mjs): a card changed column, a chat's turn finished or failed, an agent of an agent source
// (a plugin that is on, ADR 0033) finished, failed, hit a limit or asks for a permission, a new inbox entry (cron, webhook, notify, plugins, a snooze
// that ran out), a card idle in Waiting, and feedback on the bot's own posts (undo, yes / no / later, a reply,
// a hand move after a bot action).
//
// An event: { id, type, kind, source, key, cardId?, title?, text?, actor?, data?, at }
//   type  what happened ('column', 'turn.done', 'turn.error', 'agent.done', 'inbox', 'idle', 'feedback', …)
//   kind  the settings switch it belongs to (settings.EVENT_KINDS, or 'feedback')
//   key   what events are bundled by: the card, else the source and group
//   actor who caused it ('system-bot' for the bot's own actions: the bot drops those, loop protection)

import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';

const KIND_OF = { column: 'column', 'turn.done': 'turn', 'turn.error': 'turn', idle: 'idle', inbox: 'inbox', feedback: 'feedback' };

/** The settings switch of an event type. */
export function kindOf(type) {
  if (KIND_OF[type]) return KIND_OF[type];
  if (String(type).startsWith('agent.')) return 'agent';
  return 'inbox';
}

const clip = (s, n) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

/** A complete event from what a source reports; throws without a type. */
export function makeEvent(ev, now = Date.now()) {
  if (!ev?.type) throw new Error('event without type');
  const cardId = ev.cardId ? String(ev.cardId) : null;
  return {
    id: ev.id || crypto.randomUUID(),
    type: String(ev.type),
    kind: ev.kind || kindOf(ev.type),
    source: String(ev.source || 'board'),
    key: String(ev.key || (cardId ? `card:${cardId}` : `${ev.source || 'board'}:${ev.group || ev.type}`)),
    ...(cardId ? { cardId } : {}),
    ...(ev.title ? { title: clip(ev.title, 160) } : {}),
    ...(ev.text ? { text: clip(ev.text, 600) } : {}),
    actor: ev.actor ? String(ev.actor) : null,
    ...(ev.data && typeof ev.data === 'object' ? { data: ev.data } : {}),
    at: ev.at || now,
  };
}

export class EventBus extends EventEmitter {
  constructor({ now = () => Date.now(), keep = 200 } = {}) {
    super();
    this.now = now;
    this.keep = keep;
    this.recent = [];
  }

  /** Reports an event to every listener; returns it. A listener's error never reaches the source. */
  publish(ev) {
    const e = makeEvent(ev, this.now());
    this.recent.unshift(e);
    if (this.recent.length > this.keep) this.recent.length = this.keep;
    for (const fn of this.listeners('event')) {
      try { fn(e); } catch (err) { console.warn(`events: listener failed on ${e.type}: ${err.message}`); }
    }
    return e;
  }
}
