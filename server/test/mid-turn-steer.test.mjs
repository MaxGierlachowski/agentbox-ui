// Agentbox #<mid-turn-steer>: a message typed while the session's turn is running joins that turn via
// Hermes' session.steer (gateway/session_busy_controls.py), instead of always waiting in the FIFO
// (prompt.submit, intent 'queue'). Falls back to prompt.submit when steer is rejected (not running any
// more, a managed worker, unsupported) so nothing is lost. End to end through the real server and a fake
// Hermes gateway (helpers/fake-gateway.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { startServer } from './helpers/server.mjs';
import { fakeGateway } from './helpers/fake-gateway.mjs';

const TOKEN = 'test-token-steer';
const auth = { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' };
const api = (srv, url, init = {}) => fetch(`${srv.base}${url}`, { ...init, headers: auth, ...(init.json ? { method: 'POST', body: JSON.stringify(init.json) } : {}) });
async function until(srv, fn, ms = 6000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out:\n${srv.log()}`);
    await new Promise((r) => setTimeout(r, 30));
  }
}

async function rig(env = {}, handlers = {}) {
  let started;
  const srv = await startServer({ AGENTBOX_UI_TOKEN: TOKEN, ...env }, {
    sessions: [],
    home: (dir) => { started = fakeGateway(path.join(dir, 'hermes'), { handlers }); },
  });
  const gw = await started;
  await until(srv, async () => (await (await api(srv, '/api/health')).json()).gateway);
  return { srv, gw };
}

async function newRunningSession(srv, gw, generation = 7) {
  const { session } = await (await api(srv, '/api/sessions', { json: { text: 'Start', images: [], audio: null } })).json();
  await until(srv, () => gw.submitted().find((s) => s.session_id === session.id));
  // The turn is in flight: Hermes streams message.start with the live execution_generation.
  gw.emit({ type: 'message.start', session_id: session.id, execution_generation: generation, payload: {} });
  await new Promise((r) => setTimeout(r, 50));
  return session.id;
}

test('busy session, steer accepted: session.steer is called with the live generation, not prompt.submit', async () => {
  const steerCalls = [];
  const { srv, gw } = await rig({}, {
    'session.steer': (params) => { steerCalls.push(params); return { status: 'queued', text: params.text, execution_generation: params.execution_generation }; },
  });
  try {
    const id = await newRunningSession(srv, gw);
    const before = gw.submitted().length;
    const res = await api(srv, `/api/sessions/${encodeURIComponent(id)}/messages`, { json: { text: 'Stopp, nimm Z', images: [], audio: null } });
    assert.equal(res.status, 200);
    assert.equal(steerCalls.length, 1);
    assert.equal(steerCalls[0].session_id, id);
    assert.equal(steerCalls[0].execution_generation, 7);
    assert.equal(steerCalls[0].text, 'Stopp, nimm Z');
    assert.equal(gw.submitted().length, before, 'no fallback prompt.submit once steer is accepted');
    const body = await res.json();
    const msg = body.messages.find((m) => m.role === 'user' && m.text === 'Stopp, nimm Z');
    assert.ok(msg?.outbox, 'the sent message is in the thread, marked by its outbox entry');
    assert.equal(msg.outbox.mode, 'steered');
  } finally { await gw.close(); await srv.stop(); }
});

test('busy session, steer rejected (turn ended just before delivery): falls back to prompt.submit', async () => {
  const { srv, gw } = await rig({}, {
    'session.steer': (params) => ({ status: 'rejected', text: params.text, execution_generation: params.execution_generation, delivered: false }),
  });
  try {
    const id = await newRunningSession(srv, gw);
    const res = await api(srv, `/api/sessions/${encodeURIComponent(id)}/messages`, { json: { text: 'Doch noch das', images: [], audio: null } });
    assert.equal(res.status, 200);
    const sub = await until(srv, () => gw.submitted().filter((s) => s.session_id === id).find((s) => s.text === 'Doch noch das'));
    assert.ok(sub, 'the message still reaches Hermes via the FIFO');
  } finally { await gw.close(); await srv.stop(); }
});

test('busy session, steer refused outright (managed worker / unsupported): falls back to prompt.submit', async () => {
  const { srv, gw } = await rig({}, {
    'session.steer': () => { throw Object.assign(new Error('unsupported_control'), { code: 4001, data: { reason: 'unsupported_control' } }); },
  });
  try {
    const id = await newRunningSession(srv, gw);
    const res = await api(srv, `/api/sessions/${encodeURIComponent(id)}/messages`, { json: { text: 'Egal, weiter', images: [], audio: null } });
    assert.equal(res.status, 200);
    const sub = await until(srv, () => gw.submitted().filter((s) => s.session_id === id).find((s) => s.text === 'Egal, weiter'));
    assert.ok(sub);
  } finally { await gw.close(); await srv.stop(); }
});

test('idle session: still a plain prompt.submit, session.steer is never called', async () => {
  const steerCalls = [];
  const { srv, gw } = await rig({}, {
    'session.steer': (params) => { steerCalls.push(params); return { status: 'queued' }; },
  });
  try {
    const { session } = await (await api(srv, '/api/sessions', { json: { text: 'Start', images: [], audio: null } })).json();
    await until(srv, () => gw.submitted().find((s) => s.session_id === session.id));
    gw.emit({ type: 'message.complete', session_id: session.id, payload: {} });
    await new Promise((r) => setTimeout(r, 50));
    const res = await api(srv, `/api/sessions/${encodeURIComponent(session.id)}/messages`, { json: { text: 'Danach bitte Y', images: [], audio: null } });
    assert.equal(res.status, 200);
    assert.equal(steerCalls.length, 0);
    await until(srv, () => gw.submitted().filter((s) => s.session_id === session.id).find((s) => s.text === 'Danach bitte Y'));
  } finally { await gw.close(); await srv.stop(); }
});

test('AGENTBOX_UI_MID_TURN_INPUT=queue: busy session still goes through the FIFO, never session.steer', async () => {
  const steerCalls = [];
  const { srv, gw } = await rig({ AGENTBOX_UI_MID_TURN_INPUT: 'queue' }, {
    'session.steer': (params) => { steerCalls.push(params); return { status: 'queued' }; },
  });
  try {
    const id = await newRunningSession(srv, gw);
    const res = await api(srv, `/api/sessions/${encodeURIComponent(id)}/messages`, { json: { text: 'Immer FIFO', images: [], audio: null } });
    assert.equal(res.status, 200);
    assert.equal(steerCalls.length, 0);
    await until(srv, () => gw.submitted().filter((s) => s.session_id === id).find((s) => s.text === 'Immer FIFO'));
  } finally { await gw.close(); await srv.stop(); }
});
