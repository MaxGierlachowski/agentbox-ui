import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asTyped, Outbox, turnRefusal, typedPart } from '../src/outbox.mjs';

const fakeBoard = () => ({ data: {}, saves: 0, save() { this.saves++; } });
const QUEUED = JSON.stringify({ _queued_prompt: true });
const waiting = (ob, sid, text, extra = {}) => {
  const e = ob.add(sid, { text, afterMsgId: 10, afterSeq: 100, ...extra });
  return ob.update(e.id, { status: 'waiting', ...extra });
};

test('an entry is removed once Hermes wrote the message as a user row', () => {
  const ob = new Outbox(fakeBoard());
  waiting(ob, 's', 'Bitte auch X');
  assert.equal(ob.reconcile('s', [{ id: 9, content: 'Bitte auch X' }], [], true), false, 'older rows do not count');
  assert.equal(ob.reconcile('s', [{ id: 12, content: 'Bitte auch X' }], [], true), true);
  assert.equal(ob.forSession('s').length, 0);
});

test("forwarded to Hermes' FIFO: queued -> started -> taken over, never lost while queued", () => {
  const ob = new Outbox(fakeBoard());
  const e = waiting(ob, 's', 'Danach Y', { admissionId: 'a1' });
  ob.reconcile('s', [], [{ seq: 101, admission_id: 'a1', status: 'queued', text: 'Danach Y' }], false, 0);
  ob.reconcile('s', [], [{ seq: 101, admission_id: 'a1', status: 'queued', text: 'Danach Y' }], false, 60000);
  assert.equal(ob.get(e.id).status, 'queued');
  ob.reconcile('s', [], [{ seq: 101, admission_id: 'a1', status: 'started', text: 'Danach Y' }], true);
  assert.equal(ob.get(e.id).status, 'started');
  ob.reconcile('s', [{ id: 20, content: 'Danach Y' }], [{ seq: 101, admission_id: 'a1', status: 'terminal', outcome: 'completed' }], true);
  assert.equal(ob.get(e.id), null);
});

test('an admission found by text (no id in the answer) and one that ended without a turn', () => {
  const ob = new Outbox(fakeBoard());
  const e = waiting(ob, 's', 'Z');
  ob.reconcile('s', [], [{ seq: 99, admission_id: 'old', status: 'queued', text: 'Z' }, { seq: 102, admission_id: 'a2', status: 'queued', text: 'Z' }], true);
  assert.equal(ob.get(e.id).admissionId, 'a2', 'only admissions after the send count');
  ob.reconcile('s', [], [{ seq: 102, admission_id: 'a2', status: 'terminal', outcome: 'cancelled', text: 'Z' }], false);
  assert.equal(ob.get(e.id).status, 'lost');
  assert.equal(ob.get(e.id).error, 'cancelled');
});

test('a _queued_prompt row keeps the entry as "queued" until Hermes re-places it', () => {
  const ob = new Outbox(fakeBoard());
  const e = waiting(ob, 's', 'Danach bitte Y');
  ob.reconcile('s', [{ id: 11, content: 'Danach bitte Y', display_metadata: QUEUED }], [], true);
  assert.equal(ob.get(e.id).status, 'queued');
  assert.equal(ob.get(e.id).rowId, 11);
  ob.reconcile('s', [{ id: 11, content: 'Danach bitte Y', display_metadata: QUEUED, active: 0 }, { id: 15, content: 'Danach bitte Y' }], [], false);
  assert.equal(ob.get(e.id), null);
});

test('merged queued prompts take over every entry they contain', () => {
  const ob = new Outbox(fakeBoard());
  waiting(ob, 's', 'A');
  waiting(ob, 's', 'B');
  ob.reconcile('s', [{ id: 15, content: 'A\n\nB' }], [], false);
  assert.equal(ob.forSession('s').length, 0);
});

const skillTurn = (words) => `[IMPORTANT: The user has invoked the "wrap-up" skill, indicating they want you to follow its instructions.]\n\nStep one.${words && `\n\nThe user has provided the following instruction alongside the skill invocation: ${words}`}`;
const planTurn = (words) => `Plan it, do not build it.\n\n${words}`;
const PLAIN = 'in red';
/** Commands that read alike in the transcript: the beginning of each other, twice the same, words of a plain message. */
const ALIKE = [
  ['/wrap-up', skillTurn('')], ['/wrap-up', skillTurn('')], ['/wrap-up in red', skillTurn('in red')], ['/wrap-up in red\n\nplease', skillTurn('in red\n\nplease')],
  ['/plan a shed', planTurn('a shed')], ['/plan a shed', planTurn('a shed')], ['/plan a shed in red', planTurn('a shed in red')], ['/plan a shed\n\nin red', planTurn('a shed\n\nin red')],
];
let submissions = 0;
const submit = (ob, text, typed, extra = {}) => waiting(ob, 's', text, { submissionId: `sub-${++submissions}`, ...(typed ? { typed, expanded: text.length } : {}), ...extra });
const command = (ob, [typed, text], extra) => submit(ob, text, typed, extra);
/** The row of a turn, as Hermes writes it: with the ids its messages were submitted under. */
const rowOf = (id, entries, extra = {}) => ({ id, content: entries.map((e) => e.text).join('\n\n'), display_metadata: JSON.stringify({ submission_id: entries[0].submissionId, ...(entries.length > 1 ? { submission_ids: entries.map((e) => e.submissionId) } : {}) }), ...extra });
const left = (ob) => ob.forSession('s').map((e) => e.id);
const TICK = 5000;

test('messages that read alike: whatever arrives, and however often it is read, only its own entry goes', () => {
  for (const reverse of [false, true]) {
    for (let arrived = 0; arrived <= ALIKE.length; arrived += 1) {
      const ob = new Outbox(fakeBoard());
      const delivered = [];
      ob.onDelivered = (e, row) => delivered.push([e.id, row.id]);
      const entries = [...ALIKE.map((alike) => command(ob, alike)), submit(ob, PLAIN)];
      const order = reverse ? [...entries].reverse() : entries;
      const rows = [];
      for (const [index, entry] of [order[arrived], ...order.filter((_, at) => at !== arrived)].entries()) {
        rows.push(rowOf(20 + index, [entry]));
        for (let pass = 0; pass < 5; pass += 1) ob.reconcile('s', rows, [], true, pass * TICK);
        assert.deepEqual(delivered.at(-1), [entry.id, 20 + index]);
        assert.equal(delivered.length, index + 1);
        assert.equal(left(ob).length, entries.length - index - 1);
      }
    }
  }
});

test('several of them in one turn: exactly those go, a plain message among them too', () => {
  const ob = new Outbox(fakeBoard());
  const entries = [...ALIKE.map((alike) => command(ob, alike)), submit(ob, PLAIN)];
  const [first, second, third] = [[entries[0], entries[8], entries[3]], [entries[7], entries[4]], [entries[1], entries[2], entries[5], entries[6]]];
  const rows = [];
  let open = entries.map((e) => e.id);
  for (const turn of [first, second, third]) {
    rows.push(rowOf(30 + rows.length, turn));
    open = open.filter((id) => !turn.some((e) => e.id === id));
    for (let pass = 0; pass < 5; pass += 1) { ob.reconcile('s', rows, [], true, pass * TICK); assert.deepEqual(left(ob), open); }
  }
  assert.deepEqual(open, []);
});

test('a failed, lost or unanswered command stays while one that reads alike runs', () => {
  for (const status of ['failed', 'lost', 'unknown']) {
    for (const stays of ALIKE) {
      const ob = new Outbox(fakeBoard());
      const kept = command(ob, stays, { status });
      const rows = ALIKE.map((alike, index) => rowOf(20 + index, [command(ob, alike)]));
      for (let pass = 0; pass < 10; pass += 1) ob.reconcile('s', rows, [], false, pass * TICK);
      assert.deepEqual(ob.forSession('s').map((e) => [e.id, e.status]), [[kept.id, status]]);
    }
  }
});

test('a command that is nowhere becomes unknown, never lost, and a plain message is still lost', () => {
  const ob = new Outbox(fakeBoard());
  const entry = command(ob, ALIKE[0]);
  const typedOnly = submit(ob, '/compact');
  const plain = submit(ob, PLAIN);
  // A row without ids says nothing about a command, however much it reads like one.
  const rows = [{ id: 12, content: skillTurn('') }, { id: 13, content: '/compact' }];
  for (let pass = 0; pass < 10; pass += 1) ob.reconcile('s', rows, [], false, pass * TICK);
  assert.deepEqual([entry, typedOnly, plain].map((e) => ob.get(e.id).status), ['unknown', 'unknown', 'lost']);
});

test("a command in Hermes' FIFO goes by its admission: waiting, done without a row, or refused", () => {
  const ob = new Outbox(fakeBoard());
  const [done, refused, queued] = ['a1', 'a2', 'a3'].map((admissionId) => command(ob, ALIKE[0], { admissionId }));
  const unanswered = command(ob, ALIKE[0], { status: 'unknown' });
  const text = ALIKE[0][1];
  const admissions = [{ seq: 101, admission_id: 'a1', status: 'terminal', outcome: 'completed', text }, { seq: 102, admission_id: 'a2', status: 'terminal', outcome: 'cancelled', text }, { seq: 103, admission_id: 'a3', status: 'queued', text }];
  for (let pass = 0; pass < 10; pass += 1) ob.reconcile('s', [], admissions, false, pass * TICK);
  assert.deepEqual([done, refused, queued, unanswered].map((e) => ob.get(e.id)?.status), [undefined, 'lost', 'queued', 'unknown']);
});

test('a turn reads as it was typed, message by message', () => {
  const ob = new Outbox(fakeBoard());
  const entries = [...ALIKE.map((alike) => command(ob, alike)), submit(ob, PLAIN)];
  for (const order of [entries, [...entries].reverse()]) {
    const row = rowOf(12, order);
    assert.equal(asTyped(row, (id) => { const e = entries.find((entry) => entry.submissionId === id); return e.typed && typedPart(e); }), order.map((e) => e.typed ?? e.text).join('\n\n'));
  }
  assert.equal(asTyped({ content: skillTurn('') }, () => assert.fail()), skillTurn(''), 'a row without ids stays');
});

test('a steer row (wrapped by Hermes) matches the plain text', () => {
  const ob = new Outbox(fakeBoard());
  waiting(ob, 's', 'Stopp, nimm Z');
  ob.reconcile('s', [{ id: 13, display_kind: 'steer', content: '[OUT-OF-BAND USER MESSAGE — x]\nStopp, nimm Z\n[/OUT-OF-BAND USER MESSAGE]' }], [], true);
  assert.equal(ob.forSession('s').length, 0);
});

const steerRow = (id, text, submission) => ({ id, display_kind: 'steer', display_metadata: JSON.stringify({ submission_id: submission }), content: `[OUT-OF-BAND USER MESSAGE — x]\n${text}\n[/OUT-OF-BAND USER MESSAGE]` });

test('steered messages that read alike: each goes with the row of the id Hermes gave it', () => {
  const ob = new Outbox(fakeBoard());
  const [first, second] = ['hermes1', 'hermes2'].map((submissionId) => waiting(ob, 's', 'Weiter', { mode: 'steered', submissionId }));
  const rows = [steerRow(13, 'Weiter', 'hermes1')];
  for (let pass = 0; pass < 3; pass += 1) ob.reconcile('s', rows, [], true, pass * TICK);
  assert.deepEqual(left(ob), [second.id], `only ${first.id} arrived`);
  ob.reconcile('s', [...rows, steerRow(14, 'Weiter', 'hermes2')], [], true);
  assert.deepEqual(left(ob), []);
});

test('a steered message whose id Hermes did not tell is found by its text, though its row has one', () => {
  const ob = new Outbox(fakeBoard());
  waiting(ob, 's', 'Stopp, nimm Z', { mode: 'steered', submissionId: undefined });
  ob.reconcile('s', [steerRow(13, 'Stopp, nimm Z', 'hermes1')], [], true);
  assert.deepEqual(left(ob), []);
});

test('steered messages an earlier version marked lost under an id Hermes never saw are found after the update', () => {
  const ours = '11111111-2222-4333-8444-555555555555';
  const entry = (id, more) => ({ id, sessionId: 's', text: id, afterMsgId: 10, attachments: [], ts: 1, status: 'lost', submissionId: ours, ...more });
  const ob = new Outbox({ ...fakeBoard(), data: { outbox: [entry('steered', { mode: 'steered' }), entry('queued', { mode: 'queued' })] } });
  ob.reconcile('s', [steerRow(13, 'steered', '0123456789abcdef0123456789abcdef'), steerRow(14, 'queued', 'other')], [], false);
  assert.deepEqual(left(ob), ['queued'], 'a submitted message still goes by its id only');
});

test('turn over without the message: lost after the grace period, never while running or sending', () => {
  const ob = new Outbox(fakeBoard());
  const e = ob.add('s', { text: 'weg?', afterMsgId: 1 });
  ob.reconcile('s', [], [], false, 0);
  assert.equal(ob.get(e.id).status, 'sending', 'submit still in flight');
  ob.update(e.id, { status: 'waiting' });
  ob.reconcile('s', [], [], true, 0);
  ob.reconcile('s', [], [], false, 1000);
  ob.reconcile('s', [], [], false, 15000);
  assert.equal(ob.get(e.id).status, 'waiting');
  ob.reconcile('s', [], [], false, 22000);
  assert.equal(ob.get(e.id).status, 'lost');
});

test('failed entries stay until retried or dismissed', () => {
  const ob = new Outbox(fakeBoard());
  const e = ob.add('s', { text: 'x', afterMsgId: 1 });
  ob.update(e.id, { status: 'failed', error: 'SESSION_OWNER_BUSY' });
  ob.reconcile('s', [{ id: 2, content: 'x' }], [], false, 99999);
  assert.equal(ob.get(e.id).status, 'failed');
  ob.remove(e.id);
  assert.equal(ob.list.length, 0);
});

test('a refused turn says why, for its own message only', () => {
  const refusal = turnRefusal({ status: 'error', admission_id: 'a1', text: '⚠️ Hermes is not logged into Nous Portal.', error_surface: { layer: 'auth', code: 'auth_permanent' } });
  assert.deepEqual(refusal, { admissionId: 'a1', reason: { code: 'auth', text: 'Agentbox is not logged into Nous Portal.' } });
  assert.equal(turnRefusal({ status: 'complete', admission_id: 'a1', text: 'Hi' }), null);
  const ob = new Outbox(fakeBoard());
  const mine = waiting(ob, 's', 'A', { admissionId: 'a1' });
  const other = waiting(ob, 's', 'B', { admissionId: 'a2' });
  const failed = (id, seq) => ({ seq, admission_id: id, status: 'terminal', outcome: 'failed' });
  ob.reconcile('s', [], [failed('a1', 101), failed('a2', 102)], false, 0, refusal);
  assert.deepEqual(ob.get(mine.id).reason, refusal.reason);
  assert.equal(ob.get(other.id).reason, undefined);
  ob.reconcile('s', [], [failed('a1', 101)], false, 0);
  assert.deepEqual(ob.get(mine.id).reason, refusal.reason, 'it stays after a restart');
});
