// Questions between connected boxes (ADR 0055): what they are, whose they are and what may happen to them. agentbox
// carries the messages (shared/peer.ts), Ace's part is in ace.mjs, the routes are in routes.mjs.
//
// Nothing a message of another box says is believed: the state is worked out here, the limits are counted here, and
// a question starts no run and creates no card. In here times are unix seconds.
import crypto from 'node:crypto';
import { MISSING_RIGHT, MISSING_RIGHT_STATUS, MISSING_RIGHT_TEXT, can } from '../../../shared/rights.ts';
import { PEER_LIMITS, bytesOf, isOver, plainLine, readPeerMessage, stateAfter } from '../../../shared/peer.ts';
import { FACT_LIMITS } from '../../../shared/boxes.ts';
import { BoxStore } from './store.mjs';
import * as pushes from './notify.mjs';

const DAY = 86400;
const RUNS_OUT = PEER_LIMITS.days * DAY;
/** They count from when they send, we from when it arrives: a little less than a day, so that nobody is refused by seconds. */
const DAY_IN = DAY - 3600;
/** How long the person is not told while Ace tries to answer alone. */
const HOLD = 45;
/** Of one question, against a box that never stops. */
const MESSAGES_MAX = 200;
const RECENT = { days: 7, count: 20 };
const TICK_MS = 15000;
const RETRY_MS = [5000, 30000];
const HAND_OVER_AGAIN = 60;

const TEXT = {
  not_found: 'not found', ended: 'this connection has ended', over: 'this question is over', limit: 'the limit is reached',
  too_long: 'the text is too long', ace_turns: 'Ace wrote often enough here, now a person has to',
};
export const boxError = (code) => Object.assign(new Error(TEXT[code]), { status: code === 'not_found' ? 404 : 409, code });
const missing = () => Object.assign(new Error(MISSING_RIGHT_TEXT), { status: MISSING_RIGHT_STATUS, code: MISSING_RIGHT });
const hashOf = (message) => crypto.createHash('sha256').update(JSON.stringify(message)).digest('hex');
const byAge = (a, b) => b.at - a.at;

function checked(text, max = PEER_LIMITS.text, size = bytesOf) {
  const clean = typeof text === 'string' ? text.trim() : '';
  if (!clean) throw Object.assign(new Error('text is required'), { status: 400 });
  if (size(clean) > max) throw boxError('too_long');
  return clean;
}
const checkedFact = (text) => checked(typeof text === 'string' ? text.replace(/\s+/g, ' ') : text, FACT_LIMITS.text, (s) => s.length);

/** 9 o'clock on the day after. */
export function nextMorning(at) {
  const d = new Date(at * 1000);
  d.setDate(d.getDate() + 1);
  d.setHours(9, 0, 0, 0);
  return d.getTime() / 1000;
}

export class Boxes {
  /**
   * @param {object} d
   * @param {string} d.dir                              the data dir
   * @param {import('../people.mjs').People} d.people
   * @param {(who: object, card: string) => boolean} d.sees
   * @param {(card: string) => string | null} d.titleOf  null: there is no such card
   * @param {() => string} d.aceName
   * @param {(ev: object) => void} d.notify             a push (notify() in server.mjs)
   * @param {(change: { question?: string, card?: string }) => void} d.changed
   * @param {(message: import('../../../shared/peer.ts').BoxSend) => Promise<number>} d.send  to agentbox, the status it answers
   */
  constructor(d) {
    this.d = d;
    this.now = d.now ?? (() => Date.now() / 1000);
    this.store = new BoxStore(d.dir);
    this.ace = { onQuestion: () => false, onAnswer: async () => {} };
    this.handing = new Map(); // question → when it was last tried
  }

  start() {
    for (const q of this.store.open()) if (q.direction === 'in' && !q.aceDone && this.waitsFor(q) === 'here') this.askAce(q);
    this.tick();
    this.timer = setInterval(() => this.tick(), TICK_MS);
    this.timer.unref?.();
  }
  stop() { clearInterval(this.timer); clearTimeout(this.retry); this.stopped = true; }

  // ---------- whose it is ----------
  /** Somebody in the team, with the rights they had last. */
  member(id) { const p = id ? this.d.people.get(id) : null; return p && !p.gone ? p : null; }
  isContact(who, box) { return !!box && box.contact === who.id; }
  seesCard(who, q) { return !(q.direction === 'out' && q.card?.id) || this.d.sees(who, q.card.id); }
  isAsker(who, q) { return q.direction === 'out' && q.askedBy.people.includes(who.id); }

  /** Who hears about it and has it in the inbox. */
  responsible(q) {
    const contact = this.member(this.store.box(q.box)?.contact);
    const owner = () => this.d.people.list().filter((p) => p.role === 'owner').map((p) => p.id);
    if (q.direction === 'in') return contact && can(contact, 'approvals.answer') ? [contact.id] : owner();
    const writes = (p) => p && can(p, 'cards.write') && this.seesCard(p, q);
    const askers = q.askedBy.people.map((id) => this.member(id)).filter(writes);
    if (askers.length) return askers.map((p) => p.id);
    return writes(contact) ? [contact.id] : owner();
  }

  mayRead(who, q) {
    return can(who, 'board.view') && (can(who, 'cards.all') || this.isAsker(who, q) || this.isContact(who, this.store.box(q.box))) && this.seesCard(who, q);
  }
  mayAnswer(who, q) {
    return q.direction === 'in' && can(who, 'approvals.answer') && (this.isContact(who, this.store.box(q.box)) || can(who, 'cards.all'));
  }
  mayCancel(who, q) { return q.direction === 'out' && can(who, 'cards.write') && (this.isAsker(who, q) || can(who, 'cards.all')); }
  mayWrite(who, q) { return can(who, 'cards.write') && (this.mayCancel(who, q) || this.mayAnswer(who, q)); }
  mayRelease(who, box) { return can(who, 'boxes.connect') || (this.isContact(who, box) && can(who, 'approvals.answer')); }

  // ---------- what the app gets ----------
  waitsFor(q) {
    if (isOver(q.state)) return null;
    return (q.state === 'input') === (q.direction === 'out') ? 'here' : 'there';
  }
  isForMe(who, q) { return this.waitsFor(q) === 'here' && !q.holdUntil && this.responsible(q).includes(who.id); }

  show(who, q) {
    const open = !isOver(q.state);
    const answer = open && this.mayAnswer(who, q);
    const release = this.mayRelease(who, this.store.box(q.box));
    return {
      id: q.id, box: q.box, direction: q.direction, kind: q.kind, state: q.state, from: q.from,
      ...(q.direction === 'out' ? { delivery: q.delivery } : {}), ...(q.disconnected ? { disconnected: true } : {}),
      text: q.text, card: q.card, at: q.at, updatedAt: q.updatedAt, expiresAt: open ? q.at + RUNS_OUT : null,
      waitsFor: this.waitsFor(q), forMe: this.isForMe(who, q),
      messages: q.messages.map(({ facts, ...m }) => ({ ...m, ...(facts && release ? { facts } : {}) })),
      ...(answer && q.draft ? { draft: q.draft } : {}),
      may: { write: open && this.mayWrite(who, q), answer, cancel: open && this.mayCancel(who, q) },
    };
  }

  /** `who` null: for Ace. */
  list(who = null) {
    return Object.values(this.store.data.connections).filter((b) => b.state === 'active' || b.state === 'ended').map((b) => {
      const open = this.store.of(b.id).filter((q) => !isOver(q.state) && (!who || this.mayRead(who, q)));
      const contact = this.member(b.contact);
      return {
        id: b.id, name: b.name, state: b.state, online: b.online, outdated: b.outdated, person: b.person,
        contact: contact && { id: contact.id, name: contact.name },
        open: open.length, forMe: who ? open.filter((q) => this.isForMe(who, q)).length : 0,
        left: { out: this.left(b.id, 'out'), in: this.left(b.id, 'in') },
      };
    });
  }

  questions(who, box, { before = Infinity, limit = 50 } = {}) {
    if (!this.store.box(box)) throw boxError('not_found');
    const all = this.store.of(box).filter((q) => q.at < before && this.mayRead(who, q)).sort(byAge);
    return { questions: all.slice(0, limit).map((q) => this.show(who, q)), more: all.length > limit };
  }

  /** What was asked for a card, newest first. */
  ofCard(who, card) {
    return this.store.all().filter((q) => q.direction === 'out' && q.card?.id === card && this.mayRead(who, q)).sort(byAge).slice(0, 50).map((q) => this.show(who, q));
  }

  inbox(who) {
    const mine = this.store.all().filter((q) => this.mayRead(who, q));
    const open = mine.filter((q) => this.isForMe(who, q)).sort(byAge);
    const since = this.now() - RECENT.days * DAY;
    // What came back for me, and what was dealt with as the person in charge.
    const recent = mine.filter((q) => q.updatedAt > since && isOver(q.state) && this.responsible(q).includes(who.id)).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, RECENT.count);
    return { open: open.map((q) => this.show(who, q)), recent: recent.map((q) => this.show(who, q)) };
  }
  count(who) { return this.store.open().filter((q) => this.isForMe(who, q)).length; }

  /** `boxes` of a live event for this person. */
  event(who, { question } = {}) {
    const q = question && this.store.question(question);
    return { boxes: this.list(who), ...(q && this.mayRead(who, q) ? { question: this.show(who, q) } : {}) };
  }

  /** Session.asks */
  asksOf(card) {
    const q = this.store.asks.get(card);
    const box = q && this.store.box(q.box);
    return q ? { question: q.id, connection: q.box, box: box.name, person: box.person, since: q.at } : null;
  }

  // ---------- people ----------
  readable(who, id) {
    const q = this.store.question(id);
    if (!q || !this.mayRead(who, q)) throw boxError('not_found');
    return q;
  }
  /** The same with what somebody wants to do with it. */
  usable(who, id, may) {
    const q = this.readable(who, id);
    if (isOver(q.state)) throw boxError(q.disconnected ? 'ended' : 'over');
    if (!may.call(this, who, q)) throw missing();
    return q;
  }
  person(who) { return { kind: 'person', id: who.id, name: who.name }; }

  ask(who, box, { text, kind, card, hideCard } = {}) {
    let title = null;
    if (card != null) {
      title = typeof card === 'string' && this.d.sees(who, card) ? this.d.titleOf(card) : null;
      if (title === null) throw boxError('not_found');
    }
    return this.show(who, this.create({ box, text, kind, card: card ? { id: card, title } : null, showCard: !hideCard, from: this.person(who), people: [who.id] }));
  }

  write(who, id, text) {
    const q = this.usable(who, id, this.mayWrite);
    this.say(q, { type: 'text', text: checked(text), from: this.person(who) });
    return this.show(who, q);
  }

  cancel(who, id) {
    const q = this.usable(who, id, this.mayCancel);
    this.say(q, { type: 'cancel', from: this.person(who) });
    return this.show(who, q);
  }

  answer(who, id, { action, text, release } = {}) {
    const q = this.usable(who, id, this.mayAnswer);
    const from = this.person(who);
    if (action === 'decline') this.say(q, { type: 'decline', from });
    else if (action === 'back') this.say(q, { type: 'text', text: checked(text), from });
    else if (action === 'yes' || action === 'no') this.say(q, { type: 'answer', decision: action, ...(text?.trim?.() ? { text: checked(text) } : {}), from });
    else if (action === 'send') {
      const words = checked(text);
      const fact = release && q.kind === 'question' ? this.checkRelease(who, q.box, release) : null;
      // Sent as Ace suggested it, it is his answer; changed, it is the person's. A decision is always the person's.
      const his = q.kind === 'question' && q.draft?.state === 'ready' && q.draft.text === words;
      this.say(q, { type: 'answer', text: words, ...(his ? { from: { kind: 'ace', name: this.d.aceName() }, by: who.name } : { from }) });
      if (fact) this.addFact(who, q.box, fact);
    } else throw Object.assign(new Error('action must be send, yes, no, back or decline'), { status: 400 });
    return this.show(who, q);
  }

  // ---------- what Ace may say alone ----------
  releasing(who, id) {
    const box = this.store.box(id);
    if (!box) throw boxError('not_found');
    if (!this.mayRelease(who, box)) throw missing();
    return box;
  }
  checkRelease(who, id, text) {
    if (this.releasing(who, id).state === 'ended') throw boxError('ended');
    if (this.store.facts(id).length >= FACT_LIMITS.facts) throw boxError('limit');
    return checkedFact(text);
  }
  addFact(who, box, text) {
    const fact = { id: crypto.randomUUID(), text, at: this.now(), by: { id: who.id, name: who.name }, used: { times: 0, last: null } };
    this.store.data.facts[box] = [...this.store.facts(box), fact];
    this.store.save();
    return fact;
  }
  released(who, box) { this.releasing(who, box); return this.store.facts(box); }
  release(who, box, text) { return this.addFact(who, box, this.checkRelease(who, box, text)); }
  factOf(who, box, id) {
    this.releasing(who, box);
    const fact = this.store.facts(box).find((f) => f.id === id);
    if (!fact) throw boxError('not_found');
    return fact;
  }
  changeFact(who, box, id, text) {
    const fact = Object.assign(this.factOf(who, box, id), { text: checkedFact(text), at: this.now(), by: { id: who.id, name: who.name } });
    this.store.save();
    return fact;
  }
  takeBack(who, box, id) {
    const fact = this.factOf(who, box, id);
    this.store.data.facts[box] = this.store.facts(box).filter((f) => f !== fact);
    this.store.save();
  }

  // ---------- Ace (BoxesForAce in ace.mjs) ----------
  forAce() {
    const view = (q) => (q ? this.viewForAce(q) : null);
    const inOpen = (id) => { const q = this.store.question(id); return q?.direction === 'in' && !isOver(q.state) ? q : null; };
    const from = () => ({ kind: 'ace', name: this.d.aceName() });
    return {
      list: () => this.list(),
      question: (id) => view(this.store.question(id)),
      open: (box) => this.store.open().filter((q) => q.direction === 'out' && (!box || q.box === box)).sort(byAge).map(view),
      facts: (box) => this.store.facts(box).map((f) => ({ ...f })),
      ask: ({ box, text, kind, card = null, people = [], origin }) => {
        if (!people.every((id) => { const p = this.member(id); return p && can(p, 'cards.write'); })) throw missing();
        const title = card && this.d.titleOf(card);
        if (card && title === null) throw boxError('not_found');
        // Nobody looked at the title of the card, so it stays here.
        return view(this.create({ box, text, kind, card: card ? { id: card, title } : null, showCard: false, from: from(), people, origin }));
      },
      write: (id, text) => {
        const q = this.store.question(id);
        if (q?.direction !== 'out') throw boxError('not_found');
        if (isOver(q.state)) throw boxError(q.disconnected ? 'ended' : 'over');
        if (this.aceTurns(q) >= PEER_LIMITS.aceInARow) throw boxError('ace_turns');
        this.say(q, { type: 'text', text: checked(text), from: from() });
        return view(q);
      },
      begin: (id) => {
        const q = inOpen(id);
        if (!q) return;
        q.draft = { state: 'working', text: '', note: null, fact: null };
        if (q.state === 'open') this.sign(q, 'seen'); else this.changed(q);
      },
      answer: (id, { text, facts = [] }) => {
        const q = inOpen(id);
        const used = facts.map((f) => this.store.facts(q?.box).find((x) => x.id === f));
        // `aceAt`: what he was given. A fact that changed since then is not what he read.
        if (!q || q.kind === 'decision' || q.state === 'input' || !text?.trim() || !used.length || used.some((f) => !f || f.at > q.aceAt)) return false;
        if (this.aceTurns(q) >= PEER_LIMITS.aceInARow || bytesOf(text) > PEER_LIMITS.text) return false;
        for (const f of used) f.used = { times: f.used.times + 1, last: this.now() };
        this.say(q, { type: 'answer', text: text.trim(), from: from(), by: used[0].by.name, released: true }, { facts });
        return true;
      },
      suggest: (id, { text, note, fact, decision } = {}) => {
        const q = inOpen(id);
        if (!q) return;
        if (decision) q.kind = 'decision';
        const words = text?.trim() || '';
        q.draft = { state: words ? 'ready' : 'none', text: words, note: note?.trim() || null, fact: q.kind === 'question' && fact?.trim() ? plainLine(fact, FACT_LIMITS.text) : null };
        q.aceDone = true;
        if (q.state === 'working') this.sign(q, 'waiting'); else this.changed(q);
        this.tell(q);
      },
    };
  }

  viewForAce(q) {
    const box = this.store.box(q.box);
    return structuredClone({
      id: q.id, box: { id: q.box, name: box.name, person: box.person }, direction: q.direction, kind: q.kind, state: q.state,
      disconnected: !!q.disconnected, undelivered: q.delivery === 'failed', text: q.text, card: q.card, from: q.from,
      askedBy: q.askedBy ?? { kind: q.from.kind, people: [] }, origin: q.origin ?? null, messages: q.messages, at: q.at,
    });
  }

  /** How many messages of an Ace stand at the end. What a person sent of his is the person's. */
  aceTurns(q) {
    const all = [q, ...q.messages.filter((m) => m.delivery !== 'failed')];
    return all.length - 1 - all.findLastIndex((m) => m.from.kind === 'person' || (m.by && !m.released));
  }

  askAce(q) {
    q.aceAt = this.now();
    q.aceDone = false;
    let alone = false;
    try { alone = this.ace.onQuestion(this.viewForAce(q)) === true; } catch (err) { console.warn(`boxes: Ace: ${err.message}`); }
    if (isOver(q.state) || q.aceDone) return;
    // Once somebody knows of it, waiting quietly helps nobody.
    if (alone && q.kind === 'question' && !q.asked) { q.holdUntil ??= this.now() + HOLD; this.changed(q); } else this.tell(q);
  }

  // ---------- telling people ----------
  /** The person has to do something. Everybody responsible hears it once for each turn. */
  tell(q) {
    if (this.waitsFor(q) !== 'here') return;
    q.holdUntil = null;
    q.asked = true;
    const box = this.store.box(q.box);
    const people = this.responsible(q).filter((id) => !q.told?.includes(id));
    q.told = [...(q.told || []), ...people];
    this.changed(q);
    if (people.length) this.d.notify(q.direction === 'in' ? pushes.asked(q, box, people) : pushes.cameBack(q, box, people));
  }

  /** Whoever is in charge changed: open questions go to the new person. */
  peopleChanged() {
    for (const q of this.store.open()) if (q.asked && !q.holdUntil) this.tell(q);
    this.d.changed({});
  }

  /** A question of ours came back: Ace goes on, tried again until he took it. */
  handOver(q) {
    q.handed = false;
    this.store.save();
    if (this.handing.has(q.id)) return void this.handing.set(q.id, Infinity); // again, once he took the one before
    this.tryHandOver(q);
  }
  async tryHandOver(q) {
    this.handing.set(q.id, this.now());
    try {
      await this.ace.onAnswer(this.viewForAce(q));
      if (this.handing.get(q.id) === Infinity) return void this.tryHandOver(q);
      q.handed = true;
      this.store.save();
      this.handing.delete(q.id);
    } catch (err) {
      console.warn(`boxes: Ace: ${err.message}`);
      this.handing.delete(q.id);
      q.handAgainAt = this.now() + HAND_OVER_AGAIN;
    }
  }

  changed(q) {
    this.store.save();
    this.d.changed({ question: q.id, ...(q.direction === 'out' && q.card?.id ? { card: q.card.id } : {}) });
  }

  // ---------- time ----------
  tick() {
    const now = this.now();
    for (const q of this.store.all()) {
      if (q.handed === false && !this.handing.has(q.id) && now >= (q.handAgainAt ?? 0)) this.tryHandOver(q);
      if (isOver(q.state)) continue;
      if (now >= q.at + RUNS_OUT) { this.close(q, 'expired'); continue; }
      if (q.holdUntil && now >= q.holdUntil) this.tell(q);
      if (this.waitsFor(q) === 'here' && !q.reminded && now >= nextMorning(q.turnAt)) {
        q.reminded = true;
        this.store.save();
        this.d.notify(pushes.reminder(q, this.store.box(q.box), this.responsible(q)));
      }
    }
    this.flush();
  }

  /** Over without a message: it ran out, was cut off or never got there. */
  close(q, state, more = {}) {
    Object.assign(q, { state, updatedAt: this.now(), holdUntil: null, ...more });
    delete q.draft;
    this.store.data.outgoing = this.store.data.outgoing.filter((o) => o.message.question !== q.id);
    this.changed(q);
    if (q.direction === 'out') this.handOver(q);
  }

  // ---------- out ----------
  left(box, direction) {
    const since = this.now() - (direction === 'in' ? DAY_IN : DAY);
    return Math.max(0, PEER_LIMITS.questionsPerDay - this.store.of(box).filter((q) => q.direction === direction && q.createdAt > since).length);
  }

  create({ box: id, text, kind = 'question', card, showCard, from, people, origin }) {
    const box = this.store.box(id);
    if (!box) throw boxError('not_found');
    if (box.state !== 'active') throw boxError('ended');
    if (!['question', 'decision'].includes(kind)) throw Object.assign(new Error('kind must be question or decision'), { status: 400 });
    const words = checked(text);
    if (this.left(id, 'out') < 1) throw boxError('limit');
    const at = this.now();
    const q = {
      id: crypto.randomUUID(), askId: crypto.randomUUID(), box: id, direction: 'out', kind, state: 'open', text: words, card, from,
      askedBy: { kind: from.kind, people }, ...(origin === undefined ? {} : { origin }), at, createdAt: at, updatedAt: at, turnAt: at, delivery: 'waiting', messages: [], hashes: {},
    };
    this.store.add(q);
    this.queue(q, { id: q.askId, type: 'ask', from, kind, text: words, ...(card && showCard ? { card: plainLine(card.title, PEER_LIMITS.card) } : {}) });
    this.changed(q);
    return q;
  }

  /** A message of this box in a question that is open. */
  say(q, message, { facts } = {}) {
    const state = stateAfter(q.state, message.type, q.direction === 'out' ? 'asker' : 'answerer');
    if (!state) throw boxError('over');
    const m = { id: crypto.randomUUID(), ...message };
    this.moveOn(q, state);
    q.messages.push({ ...m, at: this.now(), side: 'here', delivery: 'waiting', ...(facts ? { facts } : {}) });
    this.queue(q, m);
    if (q.direction === 'in') { delete q.draft; q.aceDone = true; }
    this.changed(q);
  }

  /** `seen` and `waiting`: how far Ace is, without words. */
  sign(q, type) {
    const id = crypto.randomUUID();
    this.moveOn(q, stateAfter(q.state, type, 'answerer') ?? q.state);
    q.signs = [...(q.signs || []), id].slice(-10);
    this.queue(q, { id, type, from: { kind: 'ace', name: this.d.aceName() } });
    this.changed(q);
  }

  moveOn(q, state) {
    const before = this.waitsFor(q);
    q.state = state;
    q.updatedAt = this.now();
    if (isOver(state)) q.holdUntil = null;
    if (this.waitsFor(q) !== before) Object.assign(q, { turnAt: q.updatedAt, told: [] });
  }

  queue(q, { from, by, ...message }) {
    const name = (s) => plainLine(s, PEER_LIMITS.name) ?? 'Agentbox';
    this.store.data.outgoing.push({
      connection: q.box,
      message: { ...message, question: q.id, at: new Date(this.now() * 1000).toISOString(), from: { kind: from.kind, name: name(from.name) }, ...(by ? { by: name(by) } : {}), state: q.state },
    });
    setImmediate(() => this.flush());
  }

  /** Gives agentbox what it does not have yet, in order. It keeps it and carries it over. */
  async flush() {
    if (this.flushing || this.stopped) return;
    this.flushing = true;
    clearTimeout(this.retry);
    try {
      for (let next; !this.stopped && (next = this.store.data.outgoing[0]);) {
        const status = await this.d.send(next).catch(() => 0);
        const refused = status === 400 || status === 409;
        if (status !== 200 && !refused) {
          this.failures = (this.failures ?? 0) + 1;
          this.retry = setTimeout(() => this.flush(), RETRY_MS[Math.min(this.failures, RETRY_MS.length) - 1]);
          this.retry.unref?.();
          return;
        }
        this.failures = 0;
        this.store.data.outgoing = this.store.data.outgoing.filter((o) => o !== next);
        if (refused) this.delivered(next.connection, { id: next.message.id, result: 'refused', reason: 'closed' });
        else this.store.save();
      }
    } finally { this.flushing = false; }
  }

  /** What became of a message of ours. Can come twice. */
  delivered(box, { id, result, reason }) {
    const sent = this.store.sent(box, id);
    if (!sent) return this.store.save();
    const { q, message, sign } = sent;
    const is = result === 'refused' ? 'failed' : 'delivered';
    const what = message || (sign ? null : q);
    if (what?.delivery === is) return;
    if (what) what.delivery = is;
    // They say it is over: then it is, unless they answered meanwhile. Ours that they did not take does not count.
    const undone = q.direction === 'in' && (q.state === 'answered' || q.state === 'declined');
    if (is === 'failed' && (what === q || reason === 'closed') && (!isOver(q.state) || undone)) return this.close(q, 'cancelled');
    this.changed(q);
  }

  // ---------- in ----------
  /** POST /api/internal/boxes */
  news({ connections, connection, messages, results } = {}) {
    if (Array.isArray(connections)) { this.connections(connections); return { ok: true }; }
    if (typeof connection === 'string' && Array.isArray(results)) { for (const r of results) this.delivered(connection, r); return { ok: true }; }
    if (typeof connection === 'string' && Array.isArray(messages)) return { results: this.receive(connection, messages) };
    throw Object.assign(new Error('connections, messages or results'), { status: 400 });
  }

  connections(list) {
    const known = this.store.data.connections;
    const now = Object.fromEntries(list.filter((b) => typeof b?.id === 'string').map((b) => [b.id, b]));
    for (const [id, old] of Object.entries(known)) if (!now[id] && this.store.of(id).length) now[id] = { ...old, state: 'ended', online: null };
    if (JSON.stringify(known) === JSON.stringify(now)) return;
    this.store.data.connections = now;
    this.store.save();
    for (const q of this.store.open()) if (now[q.box]?.state === 'ended') this.close(q, 'cancelled', { disconnected: true });
    this.peopleChanged();
  }

  receive(connection, messages) {
    const box = this.store.box(connection);
    // Not known yet, or not confirmed: no result, so it comes again.
    if (!box || (box.state !== 'active' && box.state !== 'ended')) return [];
    const after = [];
    const results = messages.slice(0, PEER_LIMITS.messages).flatMap((raw) => {
      const id = raw?.id;
      if (typeof id !== 'string') return [];
      const message = readPeerMessage(raw);
      const reason = !message ? 'invalid' : box.state === 'ended' ? 'closed' : this.take(box, message, after);
      return [reason === 'ok' || reason === 'known' ? { id, result: reason } : { id, result: 'refused', reason }];
    });
    this.store.save();
    for (const run of after) run();
    return results;
  }

  /** One message: `ok`, `known`, or why not. `after`: what follows once it is on the disk. */
  take(box, m, after) {
    const hash = hashOf(m);
    const q = this.store.question(m.question);
    const seen = this.store.of(box.id).find((x) => x.hashes[m.id]);
    if (seen) return seen.hashes[m.id] === hash ? 'known' : 'changed';
    if (q && q.box !== box.id) return 'closed';
    const now = this.now();
    const sent = Date.parse(m.at) / 1000;
    const from = { kind: m.from.kind, name: m.from.name };
    if (m.type === 'ask') {
      if (q) return 'changed';
      if (this.left(box.id, 'in') < 1) return 'limit';
      // Their clock counts as long as it can be right: then it runs out on both boxes at the same time.
      const at = sent <= now && sent > now - RUNS_OUT ? sent : now;
      const asked = {
        id: m.question, askId: m.id, box: box.id, direction: 'in', kind: m.kind, state: 'open', text: m.text, card: m.card ? { id: null, title: m.card } : null, from,
        at, createdAt: now, updatedAt: now, turnAt: now, messages: [], hashes: { [m.id]: hash },
      };
      this.store.add(asked);
      after.push(() => this.askAce(asked));
      return 'ok';
    }
    const state = q ? stateAfter(q.state, m.type, q.direction === 'in' ? 'asker' : 'answerer') : null;
    if (!state) return 'closed';
    const words = m.type === 'text' || m.type === 'answer';
    if (words && m.from.kind === 'ace' && !(m.by && !m.released) && this.aceTurns(q) >= PEER_LIMITS.aceInARow) return 'ace_turns';
    if (m.type === 'text' && q.messages.length >= MESSAGES_MAX) return 'limit';
    // Decisions are made by a person, whatever they released.
    if (q.kind === 'decision' && m.type === 'answer' && m.from.kind === 'ace') return 'invalid';
    const told = q.told;
    this.moveOn(q, state);
    q.hashes[m.id] = hash;
    if (m.type === 'seen' || m.type === 'waiting') { after.push(() => this.changed(q)); return 'ok'; }
    q.messages.push({
      id: m.id, at: Math.min(now, sent), side: 'there', from, type: m.type,
      ...(m.text ? { text: m.text } : {}), ...(m.decision ? { decision: m.decision } : {}), ...(m.by ? { by: m.by } : {}), ...(m.released ? { released: true } : {}),
    });
    if (q.direction === 'in') {
      delete q.draft;
      // Words they add are news for whoever knew of the question already.
      if (m.type === 'text') { if (told) q.told = []; after.push(() => this.askAce(q)); } else after.push(() => this.changed(q));
      return 'ok';
    }
    after.push(() => {
      if (m.type === 'text') { q.told = []; this.tell(q); } else {
        this.changed(q);
        this.d.notify(pushes.cameBack(q, box, this.responsible(q)));
      }
      this.handOver(q);
    });
    return 'ok';
  }
}
