import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PushGate } from '../src/push-gate.mjs';
import { Push } from '../src/push.mjs';

function fixture(context) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'push-gate-'));
  context.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const settings = { limitPush: true, holdBusy: true, holdAway: true, budgetPerDay: 2 };
  const sent = [];
  const push = new Push(dir);
  const phone = { endpoint: 'one', deviceKey: 'phone', settings: { skipWhenVisible: true } };
  push.subs = [phone];
  push.sendOne = async (sub, event) => { sent.push([sub.deviceKey, event.title]); return true; };
  const clock = { now: Date.now() };
  const open = () => new PushGate(dir, {
    push, settings: () => settings, postsToday: () => 1, now: () => clock.now,
    badge: () => 0, summary: (count) => String(count),
  });
  return { gate: open(), open, settings, sent, push, phone, clock };
}
const event = (title, category = 'notify') => ({ title, category });
const script = { limited: true };

for (const limitPush of [false, true]) {
  test(`device quiet hours allow only explicit urgency with limitPush=${limitPush}`, async (context) => {
    const { gate, settings, sent, push } = fixture(context);
    settings.limitPush = limitPush;
    push.quiet = () => true;
    await gate.offer(event('approve', 'approval'));
    await gate.offer(event('question'), { ...script, type: 'ask' });
    await gate.offer({ ...event('bot', 'systemBot'), urgent: true });
    await gate.offer(event('urgent'), { ...script, urgent: true });
    await gate.offer({ ...event('urgent question', 'systemBot'), urgent: true }, { urgent: true });
    assert.deepEqual(sent.map(([, title]) => title), ['urgent', 'urgent question']);
    assert.equal(gate.scriptCount(), 0);
    assert.deepEqual(gate.status().held, []);
  });
}

test('approvals, script and bot questions and every urgent push bypass holds and never spend budget', async (context) => {
  const { gate, sent, settings } = fixture(context);
  settings.budgetPerDay = 0;
  gate.setAvailability({ away: true });
  await gate.offer(event('approve', 'approval'), { quiet: true });
  await gate.offer(event('question'), { ...script, type: 'ask', quiet: true });
  await gate.offer({ ...event('bot', 'systemBot'), urgent: true });
  await gate.offer(event('urgent'), { ...script, urgent: true });
  await gate.offer(event('again'), { ...script, urgent: true });
  assert.deepEqual(sent.map(([, title]) => title), ['approve', 'question', 'bot', 'urgent', 'again']);
  assert.equal(gate.scriptCount(), 0);
  assert.deepEqual(gate.status().held, []);
});

test('failed delivery keeps every mixed entry for retry, including across restart', async (context) => {
  const { gate, push, open, sent } = fixture(context);
  gate.setAvailability({ away: true });
  await gate.offer(event('news'), script);
  await gate.offer(event('done', 'done'), script);
  const send = push.sendOne;
  push.sendOne = async () => false;
  gate.setAvailability({ away: false });
  await gate.tick();
  assert.equal(gate.status().held.length, 2);
  assert.equal(gate.scriptCount(), 0);
  push.sendOne = send;
  const restarted = open();
  await Promise.all([restarted.tick(), restarted.tick()]);
  assert.deepEqual(sent, [['phone', '2']]);
  assert.deepEqual(restarted.status().held, []);
  assert.equal(restarted.scriptCount(), 1);
});

test('each device receives only its eligible entries and never repeats successes', async (context) => {
  const { gate, push, phone, sent, clock, settings } = fixture(context);
  settings.budgetPerDay = 3; // One existing proposal and two separate sends.
  push.subs.push({ endpoint: 'two', deviceKey: 'tablet', settings: { done: false } });
  gate.setAvailability({ busy: [{ from: clock.now, to: clock.now + 1000 }] });
  await gate.offer(event('news'), script);
  await gate.offer(event('done', 'done'), script);
  assert.equal(gate.status().held[0].why, 'busy');
  clock.now += 1000;
  phone.settings.notify = false;
  push.quiet = (sub) => sub === phone;
  await gate.tick();
  assert.deepEqual(sent, [['tablet', 'news']]);
  push.quiet = () => false;
  push.setPresence('phone', true);
  await gate.tick();
  assert.equal(sent.length, 1);
  push.setPresence('phone', false);
  await gate.tick();
  assert.deepEqual(sent.at(-1), ['phone', 'done']);
  phone.settings.notify = true;
  await gate.tick();
  assert.deepEqual(sent, [['tablet', 'news'], ['phone', 'done'], ['phone', 'news']]);
  assert.deepEqual(gate.status().held, []);
});

test('shared ceiling, manual release, quiet chats, errors and ordinary chats', async (context) => {
  const { gate, sent } = fixture(context);
  await gate.offer(event('quiet', 'done'), { ...script, quiet: true });
  await gate.offer(event('info'), script);
  await gate.offer(event('digest'), { ...script, type: 'digest' });
  await gate.offer(event('suggestion', 'systemBot'), script);
  await gate.offer(event('error', 'error'));
  await gate.offer(event('chat', 'done'));
  const held = gate.status().held;
  assert.deepEqual(held.map((entry) => entry.why), ['budget', 'budget']);
  await gate.tick(held[1].id, true);
  assert.deepEqual(sent.map(([, title]) => title), ['info', 'error', 'chat', 'suggestion']);
  assert.equal(gate.status().held[0].title, 'digest');
});

test('state dedupe persists for one day per group even while limits are off', async (context) => {
  const { gate, open, settings, sent, clock } = fixture(context);
  settings.limitPush = false;
  const meta = { ...script, group: 'one', stateKey: 'failed' };
  await gate.offer(event('first'), meta);
  const restarted = open();
  await restarted.offer(event('repeat'), meta);
  await restarted.offer(event('other'), { ...meta, group: 'two' });
  clock.now += 86400e3;
  await restarted.offer(event('later'), meta);
  assert.deepEqual(sent.map(([, title]) => title), ['first', 'other', 'later']);
});

test('the last slot is reserved during delivery and restored on failure', async (context) => {
  const { gate, push } = fixture(context);
  const started = Promise.withResolvers();
  const result = Promise.withResolvers();
  push.sendOne = () => { started.resolve(); return result.promise; };
  const sending = gate.offer(event('in flight'), script);
  await started.promise;
  assert.equal(gate.scriptCount(), 1);
  result.resolve(false);
  await sending;
  assert.equal(gate.scriptCount(), 0);
});

test('manual release bypasses presence but respects quiet hours and category switches', async (context) => {
  const { gate, push, phone, sent } = fixture(context);
  gate.setAvailability({ away: true });
  await gate.offer(event('one'), script);
  const [{ id }] = gate.status().held;
  push.setPresence('phone', true);
  push.quiet = () => true;
  phone.settings.notify = false;
  assert.equal(await gate.tick(id, true), false);
  phone.settings.notify = true;
  assert.equal(await gate.tick(id, true), false);
  push.quiet = () => false;
  assert.equal(await gate.tick(id, true), true);
  assert.deepEqual(sent, [['phone', 'one']]);
});

test('a removed destination cannot strand a successful bundle', async (context) => {
  const { gate, push } = fixture(context);
  push.subs.push({ endpoint: 'old', deviceKey: 'old', settings: {} });
  gate.setAvailability({ away: true });
  await gate.offer(event('update'), script);
  push.subs.pop();
  gate.setAvailability({ away: false });
  await gate.tick();
  assert.deepEqual(gate.status().held, []);
});

test('a state skipped on a visible device is still eligible later', async (context) => {
  const { gate, settings, push, sent } = fixture(context);
  settings.limitPush = false;
  const meta = { ...script, stateKey: 'unchanged' };
  push.setPresence('phone', true);
  await gate.offer(event('first'), meta);
  push.setPresence('phone', false);
  await Promise.all([gate.offer(event('second'), meta), gate.offer(event('third'), meta)]);
  assert.deepEqual(sent, [['phone', 'second']]);
});

test('held chats and scripts have identifiable labels', async (context) => {
  const { gate } = fixture(context);
  gate.setAvailability({ away: true });
  await gate.offer({ ...event('Review', 'done'), body: 'Done' }, script);
  await gate.offer({ ...event('notify'), body: 'Backup' }, script);
  assert.deepEqual(gate.status().held.map((item) => item.title), ['Review', 'Backup']);
});

test('a damaged queue is preserved without preventing startup', (context) => {
  const { gate, open } = fixture(context);
  fs.writeFileSync(gate.file, '{');
  assert.deepEqual(open().status().held, []);
  assert.ok(fs.readdirSync(path.dirname(gate.file)).some((name) => name.startsWith('push-gate.json.bad-')));
});

test('queue visibility and each bundle follow current recipient rights', async (context) => {
  const { gate, push, sent } = fixture(context);
  push.subs.push({ endpoint: 'second', deviceKey: 'tablet', settings: {} });
  const allowed = new Set(['phone', 'tablet']);
  gate.canReceive = (message, holder) => allowed.has(holder) && message.about.people.includes(holder);
  gate.setAvailability({ away: true });
  await gate.offer({ ...event('one'), about: { people: ['phone'] } }, script);
  await gate.offer({ ...event('two'), about: { people: ['tablet'] } }, script);
  assert.deepEqual(gate.status('phone').held.map((item) => item.title), ['one']);
  allowed.delete('tablet');
  gate.setAvailability({ away: false });
  await gate.tick();
  assert.deepEqual(sent, [['phone', 'one']]);
  assert.deepEqual(gate.status('tablet').held, []);
});

test('a held completion follows a reassigned chat before the first successful send', async (context) => {
  const { gate, push, sent } = fixture(context);
  push.subs.push({ endpoint: 'second', deviceKey: 'tablet', settings: {} });
  let assignee = 'phone';
  gate.canReceive = (message, holder) => holder === assignee;
  gate.setAvailability({ away: true });
  await gate.offer(event('update', 'done'), script);
  assignee = 'tablet';
  gate.setAvailability({ away: false });
  await gate.tick();
  assert.deepEqual(sent, [['tablet', 'update']]);
});

test('held Ace proposals respect quiet hours at retry and manual release', async (context) => {
  const { gate, settings, sent, clock } = fixture(context);
  settings.quietHours = { from: '22:00', to: '07:00' };
  clock.now = new Date(2026, 11, 17, 21, 45).getTime();
  gate.setAvailability({ away: true });
  await gate.offer(event('proposal', 'systemBot'), { limited: true, paid: true });
  const [{ id }] = gate.status().held;
  clock.now += 31 * 60_000;
  await gate.tick();
  assert.deepEqual(sent, []);
  assert.equal(gate.status().held[0].why, 'quiet');
  assert.equal(await gate.tick(id, true), false);
  clock.now = new Date(2026, 11, 18, 7).getTime();
  await gate.tick();
  assert.deepEqual(sent, [['phone', 'proposal']]);
});
