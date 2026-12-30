import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { parseNotify } from '../src/notify.mjs';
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

test('repeated states still reach the inbox, as do messages over budget', async () => {
  const response = await call('/api/settings', { method: 'PUT', json: { systemBot: { limitPush: true, budgetPerDay: 0, holdAway: false } } });
  const { settings } = await response.json();
  assert.equal(settings.systemBot.limitPush, true);
  assert.equal(settings.systemBot.budgetPerDay, 0);
  assert.equal(settings.systemBot.holdAway, false);
  for (const title of ['first', 'repeat']) {
    assert.equal((await notify({ title, group: 'build', stateKey: 'red' })).status, 201);
  }
  const titles = await inboxTitles();
  assert.ok(titles.includes('first') && titles.includes('repeat'));
  const route = '/api/system-bot/pushes/00000000-0000-0000-0000-000000000000';
  assert.equal((await call(route, { method: 'POST', token: NOTIFY_TOKEN })).status, 401);
  assert.equal((await call(route, { method: 'POST' })).status, 404);
});

test('availability accepts times only from authorized reporters', async () => {
  assert.equal((await call('/api/availability', { method: 'POST', json: { away: true } , token: null })).status, 401);
  const now = Date.now();
  const r = await call('/api/availability', { method: 'POST', token: NOTIFY_TOKEN, json: { busy: [{ from: new Date(now - 60e3).toISOString(), to: new Date(now + 3600e3).toISOString(), title: 'Dentist', attendees: ['x'] }], away: false } });
  assert.equal(r.status, 200);
  const body = await r.json();
  assert.equal(JSON.stringify(body).includes('Dentist'), false);
  assert.equal(body.availability.busy.blocks.length, 1);
  assert.equal((await call('/api/availability', { method: 'POST', token: NOTIFY_TOKEN, json: { busy: 'nope' } })).status, 400);
  await call('/api/availability', { method: 'POST', token: NOTIFY_TOKEN, json: { busy: [] } });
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
