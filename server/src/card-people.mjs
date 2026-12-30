// Whose a card is, who wrote which message and what happened to the card (data/cards.json). Only on a box with people.
import path from 'node:path';
import { jsonFile } from './json-file.mjs';

const MAX_ENTRIES = 300;

export class CardPeople {
  constructor(dir, { now = () => Date.now() / 1000 } = {}) {
    this.now = now;
    this.file = jsonFile(path.join(dir, 'cards.json'), { people: {}, by: {}, history: {}, sentFor: {} });
    this.data = this.file.data;
  }

  /** { createdBy, assignee } of a card, empty for one from before the team. */
  of(id) { return this.data.people[id] || {}; }

  /** Whoever creates a card is in charge of it first. */
  created(id, by) {
    if (!by) return;
    if (by.kind === 'person') this.data.people[id] = { createdBy: by.id, assignee: by.id };
    this.note(id, by, 'created');
  }

  assign(id, person, by) {
    this.data.people[id] = { createdBy: null, ...this.of(id), assignee: person };
    this.note(id, by, 'assigned', person);
  }

  /** A draft became a chat. */
  move(from, to) {
    for (const part of Object.values(this.data)) {
      if (!(from in part)) continue;
      part[to] = part[from];
      this.remove(from, part);
    }
  }

  remove(id, ...parts) {
    for (const part of parts.length ? parts : Object.values(this.data)) {
      if (!(id in part)) continue;
      delete part[id];
      this.file.save();
    }
  }

  /** `by`: { kind: 'person' | 'ace' | 'automation', id, name }; nothing without one. */
  note(id, by, action, target = null) {
    if (!by) return;
    this.data.history[id] = [...(this.data.history[id] || []), { at: this.now(), by, action, target }].slice(-MAX_ENTRIES);
    this.file.save();
  }
  history(id) { return this.data.history[id] || []; }

  /** Row `rowId` of the transcript was written by this person. */
  wrote(id, rowId, person) {
    if (!person) return;
    (this.data.by[id] ||= {})[rowId] ||= person;
    this.file.save();
  }
  writerOf(id, rowId) { return this.data.by[id]?.[rowId]; }
  /** Ace wrote it with his tools while he worked for these people: what comes of it is theirs too. */
  sentFor(id, ids) {
    if (!ids.length) return;
    this.data.sentFor[id] = [...new Set([...(this.data.sentFor[id] || []), ...ids])];
    this.file.save();
  }
  writers(id) { return [...new Set([...Object.values(this.data.by[id] || {}), ...(this.data.sentFor[id] || [])])]; }
  lastWriter(id) { return Object.entries(this.data.by[id] || {}).sort((a, b) => b[0] - a[0])[0]?.[1]; }
}
