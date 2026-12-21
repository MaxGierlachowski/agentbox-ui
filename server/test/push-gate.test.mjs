// The push budget and context gate (src/push-gate.mjs): one daily budget for the pushes of an assistant
// (scripts through POST /api/notify, sessions they open, the system bot's posts), dedupe by a caller's
// (group, stateKey), and holding non-urgent pushes while the user is unlikely to look (quiet hours, a busy
// calendar block, away) until they can be released together.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PushGate } from '../src/push-gate.mjs';

const at = (d, hm) => { const [h, m] = hm.split(':').map(Number); return new Date(2030, 0, d, h, m).getTime(); };

function gate({ budget = {}, quietHours = null, start = at(5, '10:00'), dir } = {}) {
  const clock = { now: start };
  const sent = [];
  const logged = [];
  const cfg = { pushBudget: { enabled: true, perDay: 5, urgentPerDay: 1, perType: { ask: 3, digest: 2 }, holdHours: 24, hold: { quietHours: true, busy: true, away: true }, ...budget }, quietHours };
  const g = new PushGate(dir || fs.mkdtempSync(path.join(os.tmpdir(), 'push-gate-')), {
    settings: () => cfg, send: (ev) => sent.push(ev), log: (e) => logged.push(e), now: () => clock.now, timers: false,
  });
  return { g, sent, logged, clock, cfg };
}
const ev = (title, extra = {}) => ({ category: 'notify', source: 'notify', title, body: title, tag: `t:${title}`, url: '#/inbox', ttl: 86400, ...extra });

test('switched off, every push goes out as before and nothing is counted', () => {
  const { g, sent } = gate({ budget: { enabled: false } });
  for (let i = 0; i < 8; i++) assert.equal(g.offer(ev(`n${i}`)).outcome, 'passed');
  assert.equal(sent.length, 8);
  assert.equal(g.status().today.total, 0);
});

test('non-urgent pushes stop at the daily ceiling; the rest is held, not lost', () => {
  const { g, sent } = gate();
  const out = [];
  for (let i = 0; i < 7; i++) out.push(g.offer(ev(`n${i}`)).outcome);
  assert.deepEqual(out, ['sent', 'sent', 'sent', 'sent', 'sent', 'held', 'held']);
  assert.equal(sent.length, 5);
  assert.equal(g.status().today.total, 5);
  assert.deepEqual(g.status().held.map((h) => [h.title, h.why]), [['n5', 'budget'], ['n6', 'budget']]);
});

test('typed sub-caps inside the ceiling: at most 3 asks and 2 digests, other types still go out', () => {
  const { g } = gate({ budget: { perDay: 10 } });
  const asks = [1, 2, 3, 4].map((i) => g.offer(ev(`ask${i}`), { type: 'ask' }).outcome);
  assert.deepEqual(asks, ['sent', 'sent', 'sent', 'held']);
  const digests = [1, 2, 3].map((i) => g.offer(ev(`brief${i}`), { type: 'digest' }).outcome);
  assert.deepEqual(digests, ['sent', 'sent', 'held']);
  assert.equal(g.offer(ev('info1')).outcome, 'sent');
  assert.deepEqual(g.status().today, { total: 6, urgent: 0, byType: { ask: 3, digest: 2, info: 1 } });
});

test('one urgent push on top of the ceiling; a second urgent one counts as a normal push', () => {
  const { g, sent, logged } = gate({ budget: { perDay: 2 } });
  g.offer(ev('a'));
  g.offer(ev('b'));
  assert.equal(g.offer(ev('fire'), { urgent: true }).outcome, 'sent');
  assert.equal(g.offer(ev('fire2'), { urgent: true }).outcome, 'held');
  assert.deepEqual(sent.map((e) => e.title), ['a', 'b', 'fire']);
  assert.deepEqual(g.status().today, { total: 2, urgent: 1, byType: { info: 2 } });
  assert.ok(logged.some((e) => /urgent/.test(e.reason) && e.title === 'fire2'), 'the demotion is logged');
});

test('dedupe by (group, stateKey) within 24 h only: no key never dedupes, a new state or group goes out', () => {
  const { g, sent, clock } = gate({ budget: { perDay: 99 } });
  const o = (title, meta) => g.offer(ev(title), meta).outcome;
  assert.equal(o('CI 2/3', { group: 'pr-1', stateKey: 'ci=2of3' }), 'sent');
  assert.equal(g.duplicate('pr-1', 'ci=2of3'), true);
  assert.equal(o('CI two of three, reworded', { group: 'pr-1', stateKey: 'ci=2of3' }), 'duplicate');
  assert.equal(o('CI 3/3', { group: 'pr-1', stateKey: 'ci=3of3' }), 'sent');
  assert.equal(o('CI 3/3', { group: 'pr-2', stateKey: 'ci=3of3' }), 'sent');
  assert.equal(o('mail A', { group: 'mail' }), 'sent');
  assert.equal(o('mail A', { group: 'mail' }), 'sent', 'without a stateKey the text is never compared');
  clock.now += 25 * 3600e3;
  assert.equal(g.duplicate('pr-1', 'ci=2of3'), false);
  assert.equal(o('CI 2/3 again', { group: 'pr-1', stateKey: 'ci=2of3' }), 'sent');
  assert.equal(sent.length, 6);
  assert.equal(g.status().today.total, 1, 'a suppressed repeat counts 0');
});

test('dedupe by stateKey works with the budget switched off too (the caller asked for it)', () => {
  const { g, sent } = gate({ budget: { enabled: false } });
  assert.equal(g.offer(ev('x'), { group: 'g', stateKey: 'k' }).outcome, 'passed');
  assert.equal(g.offer(ev('x'), { group: 'g', stateKey: 'k' }).outcome, 'duplicate');
  assert.equal(sent.length, 1);
});

test('a busy calendar block holds non-urgent pushes, logged with why and until when; urgent passes', () => {
  const { g, sent, logged } = gate({ start: at(5, '13:00') });
  g.setAvailability({ busy: [{ from: new Date(at(5, '12:30')).toISOString(), to: new Date(at(5, '14:00')).toISOString(), title: 'never stored' }] });
  assert.equal(g.offer(ev('a'), { type: 'ask' }).outcome, 'held');
  assert.equal(g.offer(ev('b')).outcome, 'held');
  assert.equal(g.offer(ev('fire'), { urgent: true }).outcome, 'sent');
  assert.deepEqual(sent.map((e) => e.title), ['fire']);
  assert.deepEqual(g.status().held.map((h) => h.why), ['busy', 'busy']);
  const line = logged.find((e) => e.outcome === 'push-held');
  assert.equal(line.reason, 'held because: appointment until 14:00');
  assert.doesNotMatch(JSON.stringify(g.data), /never stored/, 'only times are kept, nothing about the appointment');
});

test('when the user is free again, what was held goes out as ONE push and counts once', () => {
  const { g, sent, clock, logged } = gate({ start: at(5, '13:00') });
  g.setAvailability({ busy: [{ from: at(5, '12:30'), to: at(5, '14:00') }] });
  for (const t of ['a', 'b', 'c']) g.offer(ev(t));
  clock.now = at(5, '13:59');
  assert.equal(g.tick(), 0);
  clock.now = at(5, '14:00');
  assert.equal(g.tick(), 3);
  assert.equal(sent.length, 1);
  assert.match(sent[0].title, /3/);
  assert.match(sent[0].body, /a · b · c/);
  assert.equal(g.status().held.length, 0);
  assert.equal(g.status().today.total, 1);
  assert.ok(logged.some((e) => e.outcome === 'push-released'));
});

test('a single held push is released as itself, right when the report makes the user free', () => {
  const { g, sent, clock } = gate({ start: at(5, '13:00') });
  g.setAvailability({ away: true });
  assert.equal(g.offer(ev('only')).outcome, 'held');
  assert.equal(g.status().held[0].why, 'away');
  clock.now = at(5, '13:05');
  g.setAvailability({ away: false });
  assert.deepEqual(sent.map((e) => e.title), ['only']);
  assert.equal(g.tick(), 0);
});

test('away is forgotten once its report is older than 30 minutes (a dead sensor never mutes for good)', () => {
  const { g, clock } = gate({ start: at(5, '13:00') });
  g.setAvailability({ away: true });
  clock.now = at(5, '13:31');
  assert.equal(g.offer(ev('x')).outcome, 'sent');
});

test('quiet hours hold until their end, then release', () => {
  const { g, sent, clock, logged } = gate({ start: at(5, '23:30'), quietHours: { from: '23:00', to: '08:00' } });
  assert.equal(g.offer(ev('night')).outcome, 'held');
  assert.equal(logged.find((e) => e.outcome === 'push-held').reason, 'held because: quiet hours until 08:00');
  clock.now = at(6, '07:59');
  assert.equal(g.tick(), 0);
  clock.now = at(6, '08:00');
  assert.equal(g.tick(), 1);
  assert.deepEqual(sent.map((e) => e.title), ['night']);
});

test('each context signal can be switched off', () => {
  const { g } = gate({ start: at(5, '23:30'), quietHours: { from: '23:00', to: '08:00' }, budget: { hold: { quietHours: false, busy: true, away: false } } });
  g.setAvailability({ away: true });
  assert.equal(g.offer(ev('x')).outcome, 'sent');
});

test('a push held by the budget goes out on the next day', () => {
  const { g, sent, clock } = gate({ budget: { perDay: 1 } });
  g.offer(ev('a'));
  assert.equal(g.offer(ev('b')).outcome, 'held');
  clock.now = at(5, '18:00');
  assert.equal(g.tick(), 0, 'not on the same day');
  clock.now = at(6, '09:00');
  assert.equal(g.tick(), 1);
  assert.deepEqual(sent.map((e) => e.title), ['a', 'b']);
});

test('a held push older than 24 h is dropped, never late; the next digest push says how many', () => {
  const { g, sent, clock, logged } = gate({ budget: { perDay: 1 } });
  g.offer(ev('a'));
  g.offer(ev('b')); // held (budget)
  clock.now = at(6, '09:00');
  g.offer(ev('c')); // today's one push, before the release could run
  clock.now = at(6, '10:01');
  assert.equal(g.tick(), 0);
  assert.equal(g.status().held.length, 0, 'b dropped after 24 h');
  assert.equal(g.status().deferred, 1);
  assert.ok(logged.some((e) => e.outcome === 'push-dropped' && e.title === 'b'));
  clock.now = at(7, '08:00');
  g.offer(ev('Brief', { body: 'today' }), { type: 'digest' });
  assert.equal(sent.at(-1).body, 'today · +1 held back');
  assert.equal(g.status().deferred, 0);
  assert.deepEqual(sent.map((e) => e.title), ['a', 'c', 'Brief']);
});

test('sessions opened by a script carry a push mark (quiet, type, urgent) that survives a restart', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'push-gate-'));
  const { g } = gate({ dir });
  g.markSession('s1', { quiet: true });
  g.markSession('s2', { type: 'ask', urgent: true });
  g.markSession('s3', {});
  assert.equal(g.session('s3'), null, 'no flag, no mark');
  g.offer(ev('held?')); // counted
  const { g: again } = gate({ dir });
  assert.deepEqual(again.session('s1'), { quiet: true, type: 'info', urgent: false });
  assert.deepEqual(again.session('s2'), { quiet: false, type: 'ask', urgent: true });
  assert.equal(again.status().today.total, 1);
  again.clearSession('s1');
  assert.equal(again.session('s1'), null);
});

test('a mark keeps only known types, and so does an offer', () => {
  const { g } = gate();
  g.markSession('s', { type: 'whatever' });
  assert.equal(g.session('s').type, 'info');
  g.offer(ev('x'), { type: 'whatever' });
  assert.deepEqual(g.status().today.byType, { info: 1 });
});

// ---- settings: systemBot.pushBudget ----
import { normalize } from '../src/settings.mjs';

test('settings: the push budget is off by default with 5 + 1 urgent, ask 3, digest 2, 24 h', () => {
  assert.deepEqual(normalize({}).systemBot.pushBudget, { enabled: false, perDay: 5, urgentPerDay: 1, perType: { ask: 3, digest: 2 }, holdHours: 24, hold: { quietHours: true, busy: true, away: true } });
});

test('settings: a partial change keeps the rest; bad values fall back, unknown types are dropped', () => {
  const s = normalize({ systemBot: { pushBudget: { enabled: true, perDay: 7, perType: { ask: 1, nope: 4, digest: 'x' }, hold: { away: false } } } });
  assert.deepEqual(s.systemBot.pushBudget, { enabled: true, perDay: 7, urgentPerDay: 1, perType: { ask: 1, digest: 2 }, holdHours: 24, hold: { quietHours: true, busy: true, away: false } });
  const later = normalize({ systemBot: { pushBudget: { urgentPerDay: 2 } } }, s);
  assert.equal(later.systemBot.pushBudget.enabled, true);
  assert.equal(later.systemBot.pushBudget.perDay, 7);
  assert.equal(later.systemBot.pushBudget.urgentPerDay, 2);
  assert.equal(normalize({ systemBot: { pushBudget: { perDay: -3, holdHours: 9999 } } }).systemBot.pushBudget.perDay, 0);
  assert.equal(normalize({ systemBot: { pushBudget: { holdHours: 9999 } } }).systemBot.pushBudget.holdHours, 24 * 7);
});

test('a higher budget releases what the budget held; a capped type stays held on that day, even in a batch', () => {
  const { g, sent, cfg, clock } = gate({ budget: { perDay: 4, perType: { ask: 1 } }, start: at(5, '13:00') });
  g.offer(ev('ask1'), { type: 'ask' });
  g.offer(ev('ask2'), { type: 'ask' }); // held: ask cap
  g.offer(ev('i1')); g.offer(ev('i2')); g.offer(ev('i3')); // total 4
  g.offer(ev('i4')); // held: ceiling
  g.setAvailability({ away: true });
  g.offer(ev('i5')); // held: away
  cfg.pushBudget.perDay = 10;
  clock.now = at(5, '13:01');
  g.setAvailability({ away: false });
  assert.equal(sent.length, 5, '4 sent + one batch');
  assert.match(sent.at(-1).title, /^2 /);
  assert.deepEqual(g.status().held.map((h) => h.title), ['ask2']);
  clock.now = at(6, '09:00');
  assert.equal(g.tick(), 1);
  assert.equal(sent.at(-1).title, 'ask2');
});
