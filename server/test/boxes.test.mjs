// Questions between two boxes (ADR 0055): two of them talk to each other here, with a clock that is moved by hand.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { Boxes, nextMorning } from '../src/boxes/index.mjs';
import { People } from '../src/people.mjs';
import { person } from './helpers/team.mjs';

const DAY = 86400;
const LINK = 'link';
const START = new Date(2026, 11, 30, 14, 20).getTime() / 1000;
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise(setImmediate); };
const refused = (code) => (err) => { assert.equal(err.code, code, err.message); return true; };

/** One box with an owner, a member who is in charge of the connection, another member and a viewer. */
function box(name, clock, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'boxes-'))) {
  const people = new People(dir, { now: () => clock.now });
  const who = Object.fromEntries([person('olga', 'owner'), person('mia', 'member'), person('max', 'member'), person('vic', 'viewer')].map((p) => [p.id, people.seen(p)]));
  const b = { name, dir, who, people, pushes: [], sent: [], changes: [], down: false, hidden: new Set() };
  b.make = () => {
    b.boxes = new Boxes({
      dir, people, now: () => clock.now, aceName: () => 'Ace', sees: (p, card) => !b.hidden.has(`${p.id}:${card}`),
      titleOf: (id) => (id === 'gone' ? null : `Card ${id}`), notify: (ev) => b.pushes.push(ev), changed: (c) => b.changes.push(c),
      send: async (out) => { if (b.down) throw new Error('down'); b.sent.push(out); return b.carry ? b.carry(out) : 200; },
    });
    return b.boxes;
  };
  b.make();
  b.link = (more = {}) => b.boxes.news({ connections: [{ id: LINK, name: `${name}'s friend`, state: 'active', person: 'Them', contact: 'mia', online: true, seenAt: null, outdated: false, ...more }] });
  b.link();
  b.told = () => b.pushes.splice(0).map((ev) => [ev.title, ev.about.people.join()]);
  return b;
}

/** Two boxes; `off` keeps back what is on its way. */
function pair() {
  const clock = { now: START };
  const [here, there] = [box('Here', clock), box('There', clock)];
  const wire = { off: false, waiting: [], clock, here, there };
  const deliver = (from, to, message) => {
    const { results } = to.boxes.news({ connection: LINK, messages: [message] });
    from.boxes.news({ connection: LINK, results });
    return results[0];
  };
  for (const [from, to] of [[here, there], [there, here]]) {
    from.carry = ({ message }) => {
      if (wire.off) wire.waiting.push(() => deliver(from, to, message)); else queueMicrotask(() => deliver(from, to, message));
      return 200;
    };
  }
  wire.on = () => { wire.off = false; for (const run of wire.waiting.splice(0)) run(); };
  return wire;
}
const first = (b, who = b.who.olga) => b.boxes.questions(who, LINK).questions[0];
const message = (more = {}) => ({ id: crypto.randomUUID(), question: crypto.randomUUID(), at: new Date(START * 1000).toISOString(), from: { kind: 'ace', name: 'Ace' }, type: 'ask', kind: 'question', text: 'Which one?', state: 'open', ...more });
const take = (b, ...messages) => b.boxes.news({ connection: LINK, messages }).results.map((r) => r.reason ?? r.result);

test('a question goes over, its person answers, and the answer comes back', async () => {
  const { here, there } = pair();
  const q = here.boxes.ask(here.who.max, LINK, { text: ' Which cost centre? ', card: 'c1' });
  assert.deepEqual([q.state, q.waitsFor, q.delivery, q.card, q.from, q.forMe], ['open', 'there', 'waiting', { id: 'c1', title: 'Card c1' }, { kind: 'person', id: 'max', name: 'Max' }, false]);
  assert.deepEqual(here.boxes.asksOf('c1'), { question: q.id, connection: LINK, box: "Here's friend", person: 'Them', since: START });
  await settle();
  assert.equal(first(here).delivery, 'delivered');
  const asked = first(there, there.who.mia);
  assert.deepEqual([asked.text, asked.direction, asked.forMe, asked.card, asked.from], ['Which cost centre?', 'in', true, { id: null, title: 'Card c1' }, { kind: 'person', name: 'Max' }]);
  assert.deepEqual(there.told(), [["Max on There's friend asks", 'mia']]);

  const done = there.boxes.answer(there.who.mia, q.id, { action: 'send', text: 'It is 4210.' });
  assert.deepEqual([done.state, done.waitsFor, done.expiresAt, done.may], ['answered', null, null, { write: false, answer: false, cancel: false }]);
  await settle();
  const back = first(here, here.who.max);
  assert.equal(back.state, 'answered');
  assert.deepEqual(back.messages.map((m) => [m.side, m.type, m.text, m.from]), [['there', 'answer', 'It is 4210.', { kind: 'person', name: 'Mia' }]]);
  assert.deepEqual(here.told(), [["Mia, Here's friend answered", 'max']]);
  assert.equal(here.boxes.asksOf('c1'), null);
  assert.throws(() => there.boxes.answer(there.who.mia, q.id, { action: 'decline' }), refused('over'));
  assert.deepEqual(here.boxes.inbox(here.who.max).recent.map((x) => x.id), [q.id]);
});

test('asking back, answering that, declining and taking back', async () => {
  const { here, there, clock } = pair();
  const q = here.boxes.ask(here.who.max, LINK, { text: 'Which one?', card: 'c1', hideCard: true });
  await settle();
  assert.equal(first(there).card, null, 'the title stays here when it was hidden');
  there.boxes.answer(there.who.mia, q.id, { action: 'back', text: 'For what?' });
  await settle();
  assert.deepEqual([first(here, here.who.max).state, first(here, here.who.max).forMe, first(there, there.who.mia).forMe], ['input', true, false]);
  assert.deepEqual(here.told(), [["Mia, Here's friend asks back", 'max']]);
  there.told();
  here.boxes.write(here.who.max, q.id, 'The backup.');
  await settle();
  assert.deepEqual([first(there).state, there.told().length], ['open', 1]);
  there.boxes.answer(there.who.mia, q.id, { action: 'decline' });
  await settle();
  assert.equal(first(here).state, 'declined');

  clock.now += 1;
  const other = here.boxes.ask(here.who.max, LINK, { text: 'Another?' });
  await settle();
  here.boxes.cancel(here.who.max, other.id);
  await settle();
  assert.deepEqual([first(there).state, first(there).messages[0].type], ['cancelled', 'cancel']);
});

test('who reads, answers, writes and releases', async () => {
  const { here, there } = pair();
  const q = here.boxes.ask(here.who.max, LINK, { text: 'Which one?', card: 'c1' });
  await settle();
  // Asked here: the one who asked, whoever is in charge, and who sees all cards.
  assert.equal(here.boxes.readable(here.who.max, q.id).id, q.id);
  assert.equal(here.boxes.readable(here.who.olga, q.id).id, q.id);
  assert.throws(() => here.boxes.readable(here.who.vic, q.id), refused('not_found'));
  assert.throws(() => here.boxes.write(here.who.mia, q.id, 'Me too'), refused('missing_right'));
  assert.throws(() => here.boxes.cancel(here.who.mia, q.id), refused('missing_right'));
  assert.throws(() => here.boxes.answer(here.who.olga, q.id, { action: 'decline' }), refused('missing_right'), 'nobody answers their own box');
  // The project of the card counts too.
  here.hidden.add('mia:c1');
  assert.throws(() => here.boxes.readable(here.who.mia, q.id), refused('not_found'));
  here.hidden.add('max:secret');
  assert.throws(() => here.boxes.ask(here.who.max, LINK, { text: 'x', card: 'secret' }), refused('not_found'));
  // Asked there.
  for (const who of [there.who.max, there.who.vic]) assert.throws(() => there.boxes.answer(who, q.id, { action: 'decline' }), refused('not_found'));
  assert.equal(there.boxes.event(there.who.max, { question: q.id }).question, undefined);
  assert.deepEqual([first(there).may.answer, first(there).forMe], [true, false], 'the owner may answer, but it is not theirs');
  for (const who of [there.who.max, there.who.vic]) assert.throws(() => there.boxes.release(who, LINK, 'x'), refused('missing_right'));
  assert.equal(there.boxes.release(there.who.mia, LINK, 'Cost centre: 4210').by.name, 'Mia');
  assert.equal(there.boxes.released(there.who.olga, LINK).length, 1);
});

test('the person in charge changes, or is gone', async () => {
  const { here, there } = pair();
  here.boxes.ask(here.who.max, LINK, { text: 'Which one?' });
  await settle();
  there.told();
  there.link({ contact: 'max' });
  assert.deepEqual(there.told(), [["Max on There's friend asks", 'max']]);
  assert.equal(there.boxes.inbox(there.who.mia).open.length, 0);
  there.people.changed({ id: 'max', gone: true });
  there.boxes.peopleChanged();
  assert.deepEqual(there.told(), [["Max on There's friend asks", 'olga']]);
  assert.equal(there.boxes.inbox(there.who.olga).open.length, 1);
  there.boxes.peopleChanged();
  assert.deepEqual(there.told(), [], 'nobody hears it twice');
});

test('the other box is away: nothing is lost, doubled or out of order, also over a restart', async () => {
  const wire = pair();
  const { here, there, clock } = wire;
  here.down = true;
  const [a, b] = ['one', 'two'].map((text) => here.boxes.ask(here.who.max, LINK, { text }));
  here.boxes.write(here.who.max, a.id, 'more');
  await settle();
  here.boxes.stop();
  assert.equal(fs.statSync(path.join(here.dir, 'boxes.json')).mode & 0o777, 0o600);
  here.down = false;
  here.make();
  wire.off = true;
  here.boxes.start();
  await settle();
  assert.deepEqual(here.sent.map(({ message: m }) => [m.type, m.text]), [['ask', 'one'], ['ask', 'two'], ['text', 'more']]);
  clock.now += 600;
  wire.on();
  assert.deepEqual([there.boxes.readable(there.who.olga, a.id).messages.map((m) => m.text), there.boxes.questions(there.who.olga, LINK).questions.length], [['more'], 2]);
  // A receipt got lost: everything comes again.
  assert.deepEqual(take(there, ...here.sent.map((x) => x.message)), ['known', 'known', 'known']);
  assert.equal(there.boxes.readable(there.who.olga, a.id).messages.length, 1);
  assert.equal(here.boxes.readable(here.who.max, b.id).delivery, 'delivered');
  here.boxes.stop();
});

test('one reminder on the next morning, over after seven days, and never a yes', async () => {
  const { here, there, clock } = pair();
  const handed = [];
  here.boxes.ace.onAnswer = async (q) => { handed.push(q.state); };
  here.boxes.ask(here.who.max, LINK, { text: 'May we?', kind: 'decision' });
  await settle();
  there.told();
  const at = (now) => { clock.now = now; here.boxes.tick(); there.boxes.tick(); };
  at(nextMorning(START) - 1);
  assert.deepEqual(there.told(), []);
  at(nextMorning(START));
  assert.deepEqual(there.told(), [["There's friend is still waiting for your answer", 'mia']]);
  for (let d = 2; d < 7; d++) at(START + d * DAY);
  assert.deepEqual([there.told(), here.told()], [[], []]);
  at(START + 7 * DAY);
  await settle();
  assert.deepEqual([first(here).state, first(there).state, first(here).messages], ['expired', 'expired', []]);
  assert.deepEqual(handed, ['expired']);
});

test('disconnecting closes what is open and leaves the chat to read', async () => {
  const { here, there } = pair();
  const q = here.boxes.ask(here.who.max, LINK, { text: 'Which one?' });
  await settle();
  there.link({ state: 'ended' });
  assert.deepEqual([first(there).state, first(there).disconnected, first(there).text], ['cancelled', true, 'Which one?']);
  assert.throws(() => there.boxes.answer(there.who.mia, q.id, { action: 'send', text: 'x' }), refused('ended'));
  assert.throws(() => there.boxes.ask(there.who.max, LINK, { text: 'x' }), refused('ended'));
  assert.deepEqual(take(there, message()), ['closed']);
  here.boxes.news({ connections: [] });
  assert.deepEqual([first(here).disconnected, here.boxes.list(here.who.max)[0].state], [true, 'ended'], 'what the box no longer names has ended');
});

test('both do something at the same time: both sides agree in the end', async () => {
  const wire = pair();
  const { here, there } = wire;
  const q = here.boxes.ask(here.who.max, LINK, { text: 'Which one?' });
  await settle();
  wire.off = true;
  here.boxes.cancel(here.who.max, q.id);
  there.boxes.answer(there.who.mia, q.id, { action: 'send', text: 'This.' });
  await settle();
  wire.on();
  assert.deepEqual([first(here).state, first(there).state, first(there).messages[0].delivery], ['cancelled', 'cancelled', 'failed']);
});

test('the limits hold against a box that does not keep to them', () => {
  const { there, clock } = pair();
  const asks = Array.from({ length: 21 }, () => message());
  assert.deepEqual(take(there, ...asks.slice(0, 20)), Array(20).fill('ok'));
  assert.deepEqual(take(there, asks[20]), ['limit']);
  assert.equal(there.boxes.list()[0].left.in, 0);
  clock.now += DAY;
  assert.deepEqual(take(there, asks[20]), ['ok']);

  const q = asks[20].question;
  const more = (o) => message({ question: q, type: 'text', kind: undefined, text: 'and?', ...o });
  assert.deepEqual(take(there, ...Array.from({ length: 6 }, () => more())), [...Array(5).fill('ok'), 'ace_turns']);
  assert.deepEqual(take(there, more({ from: { kind: 'person', name: 'Max' } })), ['ok']);
  assert.deepEqual(take(there, more({ text: 'x'.repeat(33 * 1024) })), ['invalid']);
  assert.deepEqual(take(there, more({ from: { kind: 'person', name: 'Max' }, type: 'answer' })), ['closed'], 'the side that asks does not answer');
  assert.deepEqual(take(there, more({ question: crypto.randomUUID() })), ['closed']);
  assert.deepEqual(take(there, { ...asks[0], text: 'Something else' }), ['changed']);
  assert.deepEqual(take(there, message({ question: q })), ['changed']);
});

test('one connection never writes into a question of another', () => {
  const { there } = pair();
  const link = (id) => ({ id, name: id, state: 'active', person: null, contact: 'mia', online: true, seenAt: null, outdated: false });
  there.boxes.news({ connections: [link(LINK), link('other')] });
  const ask = message();
  take(there, ask);
  const { results } = there.boxes.news({ connection: 'other', messages: [message({ question: ask.question, type: 'cancel', kind: undefined, text: undefined })] });
  assert.deepEqual([results[0].reason, first(there).state], ['closed', 'open']);
  assert.deepEqual(there.boxes.news({ connection: 'stranger', messages: [message()] }), { results: [] });
  assert.equal(there.boxes.questions(there.who.olga, 'other').questions.length, 0);
});

test('a question the other box does not take is over here, and Ace hears it', async () => {
  const { here } = pair();
  here.carry = () => 200;
  const handed = [];
  here.boxes.ace.onAnswer = async (q) => { handed.push([q.state, q.undelivered]); };
  const q = here.boxes.ask(here.who.max, LINK, { text: 'Which one?' });
  await settle();
  for (let i = 0; i < 2; i++) here.boxes.news({ connection: LINK, results: [{ id: here.sent[0].message.id, result: 'refused', reason: 'limit' }] });
  await settle();
  assert.deepEqual([here.boxes.readable(here.who.max, q.id).state, first(here).delivery, handed], ['cancelled', 'failed', [['cancelled', true]]]);
});

// ---------- Ace ----------
const fact = 'Cost centre for IT services: 4210';
/** Ace over there, played by hand. */
function withAce(wire, alone = true) {
  const { there } = wire;
  const asked = [];
  there.boxes.ace.onQuestion = (q) => { asked.push(q); return alone; };
  return { asked, ace: there.boxes.forAce() };
}

test('Ace answers alone from what was released, and nobody is disturbed', async () => {
  const wire = pair();
  const { here, there, clock } = wire;
  const { asked, ace } = withAce(wire);
  const released = there.boxes.release(there.who.mia, LINK, fact);
  clock.now += 1;
  here.boxes.ask(here.who.max, LINK, { text: 'Which cost centre?' });
  await settle();
  ace.begin(asked[0].id);
  await settle();
  assert.deepEqual([first(here).state, first(there, there.who.mia).forMe, there.told()], ['working', false, []]);
  assert.equal(ace.answer(asked[0].id, { text: 'Guessed', facts: [] }), false);
  assert.equal(ace.answer(asked[0].id, { text: 'Guessed', facts: ['nothing'] }), false);
  assert.equal(ace.answer(asked[0].id, { text: 'It is 4210.', facts: [released.id] }), true);
  await settle();
  const [m] = first(here).messages;
  assert.deepEqual([m.from.kind, m.by, m.released, m.facts], ['ace', 'Mia', true, undefined]);
  assert.deepEqual(first(there, there.who.mia).messages[0].facts, [released.id]);
  assert.deepEqual([there.told(), there.boxes.released(there.who.mia, LINK)[0].used.times], [[], 1]);
});

test('Ace never answers alone: a decision, a fact that was taken back or changed, another connection', async () => {
  const wire = pair();
  const { here, there, clock } = wire;
  const { asked, ace } = withAce(wire);
  const one = there.boxes.release(there.who.mia, LINK, fact);
  clock.now += 1;
  here.boxes.ask(here.who.max, LINK, { text: 'May we?', kind: 'decision' });
  await settle();
  assert.equal(there.told().length, 1, 'a decision goes to the person at once');
  assert.equal(ace.answer(asked[0].id, { text: 'Yes', facts: [one.id] }), false);
  here.boxes.ask(here.who.max, LINK, { text: 'Which?' });
  await settle();
  clock.now += 1;
  there.boxes.changeFact(there.who.mia, LINK, one.id, 'It is 9999');
  assert.equal(ace.answer(asked[1].id, { text: 'It is 4210.', facts: [one.id] }), false);
  there.boxes.takeBack(there.who.mia, LINK, one.id);
  assert.equal(ace.answer(asked[1].id, { text: 'It is 4210.', facts: [one.id] }), false);
  // He notices that it is a decision after all.
  ace.suggest(asked[1].id, { note: 'There is money left.', fact: 'x', decision: true });
  const q = there.boxes.show(there.who.mia, there.boxes.readable(there.who.mia, asked[1].id));
  assert.deepEqual([q.kind, q.draft, q.forMe], ['decision', { state: 'none', text: '', note: 'There is money left.', fact: null }, true]);
  // A decision made by an Ace is not one, whatever the other box says.
  const mine = here.boxes.ask(here.who.max, LINK, { text: 'May we really?', kind: 'decision' });
  await settle();
  assert.deepEqual(take(here, message({ question: mine.id, type: 'answer', kind: undefined, text: 'Sure', by: 'Mia', released: true })), ['invalid']);
});

test('a suggestion and the private note stay here until somebody sends the answer', async () => {
  const wire = pair();
  const { here, there, clock } = wire;
  const { asked, ace } = withAce(wire, false);
  const ask = async (text) => { here.boxes.ask(here.who.max, LINK, { text }); await settle(); return asked.at(-1).id; };
  const one = await ask('Which cost centre?');
  assert.equal(there.told().length, 1);
  ace.begin(one);
  ace.suggest(one, { text: 'It is 4210.', note: 'SECRET NOTE', fact });
  await settle();
  assert.equal(there.told().length, 0, 'the person knows already');
  assert.equal(first(here).state, 'open');
  assert.deepEqual(first(there, there.who.mia).draft, { state: 'ready', text: 'It is 4210.', note: 'SECRET NOTE', fact });
  assert.ok(!JSON.stringify([there.sent, here.boxes.store.data]).includes('4210'));
  clock.now += 1;
  there.boxes.answer(there.who.mia, one, { action: 'send', text: 'It is 4210.', release: fact });
  await settle();
  assert.deepEqual([first(here).messages[0].from.kind, first(here).messages[0].by, first(here).messages[0].released], ['ace', 'Mia', undefined]);
  assert.deepEqual(there.boxes.released(there.who.mia, LINK).map((f) => f.text), [fact]);
  assert.ok(!JSON.stringify([there.sent, here.boxes.store.data]).includes('SECRET'));

  clock.now += 1;
  const two = await ask('And this?');
  ace.suggest(two, { text: 'Same.' });
  there.boxes.answer(there.who.mia, two, { action: 'send', text: 'The same one.' });
  await settle();
  assert.deepEqual(first(here).messages[0].from, { kind: 'person', name: 'Mia' }, 'changed, it is the person’s');
  ace.suggest(two, { text: 'Too late' });
  assert.equal(ace.answer(two, { text: 'Too late', facts: [] }), false);
  assert.equal(first(there).draft, undefined);
});

test('Ace takes too long to answer alone: the person hears it', async () => {
  const wire = pair();
  const { here, there, clock } = wire;
  withAce(wire);
  here.boxes.ask(here.who.max, LINK, { text: 'Which?' });
  await settle();
  clock.now += 44; there.boxes.tick();
  assert.deepEqual(there.told(), []);
  clock.now += 1; there.boxes.tick();
  assert.equal(there.told().length, 1);
  // After a restart he gets it again.
  const again = [];
  there.boxes.stop();
  there.make().ace.onQuestion = (q) => { again.push(q.text); return false; };
  there.boxes.start();
  there.boxes.stop();
  assert.deepEqual([again, there.told()], [['Which?'], []]);
});

test('Ace asks for somebody, goes on with the answer, and is told again until he took it', async () => {
  const { here, there, clock } = pair();
  const ace = here.boxes.forAce();
  assert.throws(() => ace.ask({ box: LINK, text: 'x', people: ['max', 'vic'] }), refused('missing_right'));
  assert.throws(() => ace.ask({ box: 'nope', text: 'x', people: ['max'] }), refused('not_found'));
  let fail = true;
  const got = [];
  here.boxes.ace.onAnswer = async (q) => { if (fail) throw new Error('busy'); got.push([q.state, q.origin, q.askedBy, q.messages.at(-1)?.text]); };
  const q = ace.ask({ box: LINK, text: 'Which?', card: 'c1', people: ['max'], origin: { run: 7 } });
  await settle();
  assert.equal(first(there).card, null, 'the title of the card is not sent without a person');
  assert.equal(first(here, here.who.max).id, q.id);
  assert.deepEqual(there.told(), [["Ace on There's friend asks", 'mia']]);
  there.boxes.answer(there.who.mia, q.id, { action: 'send', text: 'This.' });
  await settle();
  assert.deepEqual(got, []);
  here.boxes.stop();
  fail = false;
  const { onAnswer } = here.boxes.ace;
  here.make().ace.onAnswer = onAnswer;
  clock.now += 61;
  here.boxes.tick();
  await settle();
  here.boxes.tick();
  await settle();
  assert.deepEqual(got, [['answered', { run: 7 }, { kind: 'ace', people: ['max'] }, 'This.']]);
  // Six in a row, then a person has to write.
  const again = here.boxes.forAce();
  const talk = again.ask({ box: LINK, text: '1', people: ['max'] });
  for (let i = 2; i <= 6; i++) again.write(talk.id, String(i));
  assert.throws(() => again.write(talk.id, '7'), refused('ace_turns'));
  here.boxes.write(here.who.max, talk.id, 'Me');
  again.write(talk.id, '7');
});

test('twenty questions a day, and what is too long or empty', async () => {
  const { here } = pair();
  assert.throws(() => here.boxes.ask(here.who.max, LINK, { text: 'x'.repeat(33 * 1024) }), refused('too_long'));
  assert.throws(() => here.boxes.ask(here.who.max, LINK, { text: '  ' }), /required/);
  assert.throws(() => here.boxes.release(here.who.mia, LINK, 'x'.repeat(501)), refused('too_long'));
  for (let i = 0; i < 20; i++) here.boxes.ask(here.who.max, LINK, { text: `${i}` });
  assert.throws(() => here.boxes.ask(here.who.max, LINK, { text: 'one more' }), refused('limit'));
  const page = here.boxes.questions(here.who.max, LINK, { limit: 5 });
  assert.deepEqual([page.questions.length, page.more], [5, true]);
});
