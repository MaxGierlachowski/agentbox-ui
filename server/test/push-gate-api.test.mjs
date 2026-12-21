// The push budget through the real server (src/push-gate.mjs): POST /api/notify takes type, urgent and stateKey,
// repeats of a stateKey are dropped, the budget and the context gate show in Settings → the bot (GET
// /api/system-bot: pushGate and the bot's log), availability reports arrive on POST /api/availability, and
// sessions a script opens carry their push mark.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { parseNotify } from '../src/notify.mjs';
import { routeSessionPush } from '../src/push-gate.mjs';
import { startServer } from './helpers/server.mjs';
import { fakeGateway } from './helpers/fake-gateway.mjs';

const TOKEN = 'test-token-push-gate';
const NOTIFY_TOKEN = 'test-token-push-gate-notify';
let srv;
let gw;

test.before(async () => {
  let started;
  srv = await startServer({ AGENTBOX_UI_TOKEN: TOKEN, AGENTBOX_UI_NOTIFY_TOKEN: NOTIFY_TOKEN }, {
    sessions: [],
    home: (dir) => { started = fakeGateway(path.join(dir, 'hermes')); },
  });
  gw = await started;
});
test.after(async () => { await srv?.stop(); await gw?.close(); });

const call = (p, { method = 'GET', json, token = TOKEN } = {}) => fetch(`${srv.base}${p}`, {
  method,
  headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(json ? { 'content-type': 'application/json' } : {}) },
  ...(json ? { body: JSON.stringify(json) } : {}),
});
const notify = (body, token = NOTIFY_TOKEN) => call('/api/notify', { method: 'POST', json: body, token });
const status = async () => (await (await call('/api/system-bot')).json());
const budget = (pushBudget) => call('/api/settings', { method: 'PUT', json: { systemBot: { pushBudget, quietHours: null } } });
const inboxTitles = async () => (await (await call('/api/inbox')).json()).items.map((i) => i.title);

// ---- parseNotify ----

test('parseNotify: type, urgent and stateKey are kept; bad ones are a 400', () => {
  const e = parseNotify({ title: 'x', type: 'ask', urgent: true, stateKey: 'pr-1:ci=red' });
  assert.deepEqual([e.type, e.urgent, e.stateKey], ['ask', true, 'pr-1:ci=red']);
  const d = parseNotify({ title: 'x' });
  assert.deepEqual([d.type, d.urgent, d.stateKey], ['info', false, null]);
  for (const c of [{ title: 'x', type: 'loud' }, { title: 'x', urgent: 'yes' }, { title: 'x', stateKey: 5 }, { title: 'x', stateKey: 'k'.repeat(201) }]) {
    assert.throws(() => parseNotify(c), (err) => err.status === 400, JSON.stringify(c));
  }
});

// ---- the routing of a session's own pushes ----

test('routeSessionPush: the user\'s own sessions push as before; a quiet script session does not; requests count as ask', () => {
  assert.equal(routeSessionPush(null), 'direct');
  assert.equal(routeSessionPush(null, { request: true }), 'direct');
  assert.equal(routeSessionPush({ quiet: true, type: 'info', urgent: false }), 'skip');
  assert.deepEqual(routeSessionPush({ quiet: true, type: 'info', urgent: false }, { request: true }), { type: 'ask', urgent: false });
  assert.deepEqual(routeSessionPush({ quiet: false, type: 'ask', urgent: false }), { type: 'ask', urgent: false });
  assert.deepEqual(routeSessionPush({ quiet: false, type: 'info', urgent: true }), { type: 'info', urgent: true });
});

// ---- POST /api/notify ----

test('a repeat of the same group + stateKey is dropped: no second inbox entry, counted 0', async () => {
  const a = await notify({ title: 'PR 7 CI red', group: 'pr-7', stateKey: '7:ci=red' });
  assert.equal(a.status, 201);
  const b = await notify({ title: 'PR 7: CI is still red (reworded)', group: 'pr-7', stateKey: '7:ci=red' });
  assert.equal(b.status, 200);
  assert.deepEqual(await b.json(), { ok: true, duplicate: true });
  const c = await notify({ title: 'PR 7 CI green', group: 'pr-7', stateKey: '7:ci=green' });
  assert.equal(c.status, 201);
  const titles = await inboxTitles();
  assert.ok(titles.includes('PR 7 CI red') && titles.includes('PR 7 CI green'));
  assert.ok(!titles.includes('PR 7: CI is still red (reworded)'));
});

test('with the budget on, pushes past the ceiling are held and the bot\'s log says why', async () => {
  assert.equal((await budget({ enabled: true, perDay: 1, hold: { quietHours: false, busy: true, away: true } })).status, 200);
  await notify({ title: 'first info', group: 'g1' });
  await notify({ title: 'second info', group: 'g2' });
  const s = await status();
  assert.equal(s.pushGate.enabled, true);
  assert.equal(s.pushGate.today.total, 1);
  assert.deepEqual(s.pushGate.held.map((h) => [h.title, h.why]), [['g2', 'budget']]);
  const line = s.log.find((l) => l.outcome === 'push-held');
  assert.equal(line.reason, 'held because: daily push budget reached (1/1)');
  assert.ok((await inboxTitles()).includes('second info'), 'the inbox entry itself always lands');
});

test('POST /api/availability: notify or board token, times only; a busy block holds and is named in the log', async () => {
  assert.equal((await call('/api/availability', { method: 'POST', json: { away: true } , token: null })).status, 401);
  const now = Date.now();
  const r = await call('/api/availability', { method: 'POST', token: NOTIFY_TOKEN, json: { busy: [{ from: new Date(now - 60e3).toISOString(), to: new Date(now + 3600e3).toISOString(), title: 'Dentist', attendees: ['x'] }], away: false } });
  assert.equal(r.status, 200);
  const body = await r.json();
  assert.equal(JSON.stringify(body).includes('Dentist'), false);
  assert.equal(body.availability.busy.blocks.length, 1);
  await budget({ perDay: 50 });
  await notify({ title: 'during the appointment', group: 'g3' });
  const s = await status();
  assert.equal(s.pushGate.hold.code, 'busy');
  assert.match(s.log.find((l) => l.outcome === 'push-held').reason, /^held because: appointment until \d\d:\d\d$/);
  assert.equal((await call('/api/availability', { method: 'POST', token: NOTIFY_TOKEN, json: { busy: 'nope' } })).status, 400);
  await call('/api/availability', { method: 'POST', token: NOTIFY_TOKEN, json: { busy: [] } });
  const after = await status();
  assert.equal(after.pushGate.hold, null);
  assert.equal(after.pushGate.held.length, 0, 'free again: held pushes went out');
});

test('a session opened with push flags is marked; a later message without flags makes it the user\'s own', async () => {
  const r = await call('/api/sessions', { method: 'POST', json: { title: 'script card', text: 'hello', quiet: true } });
  assert.equal(r.status, 200);
  const id = (await r.json()).session.id;
  assert.deepEqual((await status()).pushGate.marks[id], { quiet: true, type: 'info', urgent: false });
  await call(`/api/sessions/${encodeURIComponent(id)}/messages`, { method: 'POST', json: { text: 'a decision please', pushType: 'ask' } });
  assert.deepEqual((await status()).pushGate.marks[id], { quiet: false, type: 'ask', urgent: false });
  await call(`/api/sessions/${encodeURIComponent(id)}/messages`, { method: 'POST', json: { text: 'my own reply' } });
  assert.equal((await status()).pushGate.marks[id], undefined);
});
