// What is kept of connected boxes (data/boxes.json, 0600): the connections as agentbox named them last, the questions
// with their messages, what Ace may say himself, and the messages agentbox has not taken yet.
import path from 'node:path';
import { isOver } from '../../../shared/peer.ts';
import { jsonFile } from '../json-file.mjs';

/** Questions that are over, for each connection; older ones go. */
const KEEP = 1000;

export class BoxStore {
  constructor(dir) {
    this.file = jsonFile(path.join(dir, 'boxes.json'), { connections: {}, questions: {}, facts: {}, outgoing: [] });
    this.data = this.file.data;
    this.index();
  }

  /** Written at once: whoever hears that something arrived may forget it. */
  save() {
    this.index();
    this.file.flush();
  }

  /** The oldest open question of each card, for the board. */
  index() {
    this.asks = new Map();
    for (const q of this.all().filter((q) => q.direction === 'out' && q.card?.id && !isOver(q.state)).sort((a, b) => b.at - a.at)) this.asks.set(q.card.id, q);
  }

  box(id) { return Object.hasOwn(this.data.connections, id) ? this.data.connections[id] : null; }
  question(id) { return Object.hasOwn(this.data.questions, id) ? this.data.questions[id] : null; }
  all() { return Object.values(this.data.questions); }
  of(box) { return this.all().filter((q) => q.box === box); }
  open() { return this.all().filter((q) => !isOver(q.state)); }
  facts(box) { return Object.hasOwn(this.data.facts, box) ? this.data.facts[box] : []; }

  add(q) {
    this.data.questions[q.id] = q;
    const over = this.of(q.box).filter((x) => isOver(x.state) && x.handed !== false).sort((a, b) => b.updatedAt - a.updatedAt);
    for (const old of over.slice(KEEP)) delete this.data.questions[old.id];
  }

  /** The question a message of ours belongs to, and the message (null: the question itself). */
  sent(box, id) {
    for (const q of this.of(box)) {
      if (q.askId === id && q.direction === 'out') return { q, message: null };
      const message = q.messages.find((m) => m.id === id && m.side === 'here');
      if (message) return { q, message };
      if (q.signs?.includes(id)) return { q, sign: true };
    }
    return null;
  }
}
