// Mid-turn input (docs/features.md "Mid-turn input"): a message typed while the session's turn is running joins that turn via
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

/** The row Hermes writes for a steered message: in its envelope, under an id of its own. */
async function writeSteerRow(srv, id, text, submission) {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(path.join(srv.home, 'hermes', 'state.db'));
  const now = Date.now() / 1000;
  db.prepare('INSERT INTO messages (session_id, role, content, timestamp, display_kind, display_metadata) VALUES (?, ?, ?, ?, ?, ?)')
    .run(id, 'user', `[OUT-OF-BAND USER MESSAGE — x]\n${text}\n[/OUT-OF-BAND USER MESSAGE]`, now, 'steer', JSON.stringify({ submission_id: submission }));
  db.prepare('UPDATE sessions SET message_count = message_count + 1, last_activity_at = ? WHERE id = ?').run(now, id);
  db.close();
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

test('busy session, "/"-prefixed text (a slash command): always prompt.submit FIFO, session.steer is never called', async () => {
  const steerCalls = [];
  const { srv, gw } = await rig({}, {
    'session.steer': (params) => { steerCalls.push(params); return { status: 'queued', text: params.text, execution_generation: params.execution_generation }; },
  });
  try {
    const id = await newRunningSession(srv, gw);
    const res = await api(srv, `/api/sessions/${encodeURIComponent(id)}/messages`, { json: { text: '/compact', images: [], audio: null } });
    assert.equal(res.status, 200);
    assert.equal(steerCalls.length, 0, 'a slash command never joins the running turn via session.steer');
    const sub = await until(srv, () => gw.submitted().filter((s) => s.session_id === id).find((s) => s.text === '/compact'));
    assert.ok(sub, 'the slash command still reaches Hermes via the FIFO');
    const body = await res.json();
    const msg = body.messages.find((m) => m.role === 'user' && m.text === '/compact');
    assert.notEqual(msg?.outbox?.mode, 'steered');
  } finally { await gw.close(); await srv.stop(); }
});

test('busy session, steer call times out: marked unknown, NOT resent via prompt.submit (Hermes may still apply it)', async () => {
  const { srv, gw } = await rig({ AGENTBOX_UI_STEER_TIMEOUT_MS: '200' }, {
    'session.steer': () => new Promise(() => {}), // never answers: the client's own steerTimeoutMs fires
  });
  try {
    const id = await newRunningSession(srv, gw);
    const res = await api(srv, `/api/sessions/${encodeURIComponent(id)}/messages`, { json: { text: 'Nimm doch Y', images: [], audio: null } });
    assert.equal(res.status, 200);
    const body = await res.json();
    const msg = body.messages.find((m) => m.role === 'user' && m.text === 'Nimm doch Y');
    assert.equal(msg?.outbox?.status, 'unknown', 'not resolved yet, but also not silently marked waiting/queued');
    // Give reconcile's periodic sweep a few turns: still no duplicate prompt.submit ever went out.
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(gw.submitted().filter((s) => s.session_id === id && s.text === 'Nimm doch Y').length, 0, 'never resent as a duplicate FIFO submit');
  } finally { await gw.close(); await srv.stop(); }
});

test('busy session, steer call times out, then the transcript shows it landed: outbox entry resolves, still no resend', async () => {
  const { srv, gw } = await rig({ AGENTBOX_UI_STEER_TIMEOUT_MS: '200' }, {
    'session.steer': () => new Promise(() => {}),
  });
  try {
    const id = await newRunningSession(srv, gw);
    const res = await api(srv, `/api/sessions/${encodeURIComponent(id)}/messages`, { json: { text: 'Mach lieber Z', images: [], audio: null } });
    assert.equal(res.status, 200);
    // Hermes applied the steer after all; it shows up in the transcript late, like any mid-turn correction.
    gw.emit({ type: 'message.start', session_id: id, execution_generation: 7, payload: {} });
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(path.join(srv.home, 'hermes', 'state.db'));
    db.prepare('INSERT INTO messages (session_id, role, content, timestamp) VALUES (?, ?, ?, ?)').run(id, 'user', 'Mach lieber Z', Date.now() / 1000);
    db.prepare('UPDATE sessions SET message_count = message_count + 1, last_activity_at = ? WHERE id = ?').run(Date.now() / 1000, id);
    db.close();
    await until(srv, async () => {
      const b = await (await api(srv, `/api/sessions/${encodeURIComponent(id)}`)).json();
      return !b.messages.find((m) => m.role === 'user' && m.text === 'Mach lieber Z')?.outbox;
    }, 8000);
    assert.equal(gw.submitted().filter((s) => s.session_id === id && s.text === 'Mach lieber Z').length, 0, 'never resent as a duplicate FIFO submit');
  } finally { await gw.close(); await srv.stop(); }
});

for (const [what, env, steer] of [
  ['accepted under an id of Hermes', {}, (params) => ({ status: 'queued', text: params.text, execution_generation: params.execution_generation, submission_id: 'hermes1' })],
  ['accepted without an id', {}, (params) => ({ status: 'queued', text: params.text, execution_generation: params.execution_generation })],
  ['timed out', { AGENTBOX_UI_STEER_TIMEOUT_MS: '200' }, () => new Promise(() => {})],
]) {
  test(`busy session, steer ${what}: once its row is there the message is in the thread once, without a mark`, async () => {
    const { srv, gw } = await rig(env, { 'session.steer': steer });
    try {
      const id = await newRunningSession(srv, gw);
      await api(srv, `/api/sessions/${encodeURIComponent(id)}/messages`, { json: { text: 'Auch die Kapitel', images: [], audio: null } });
      await writeSteerRow(srv, id, 'Auch die Kapitel', 'hermes1');
      const shown = async () => (await (await api(srv, `/api/sessions/${encodeURIComponent(id)}`)).json()).messages.filter((m) => m.role === 'user' && m.text === 'Auch die Kapitel');
      const [only] = await until(srv, async () => { const all = await shown(); return all.length === 1 && !all[0].outbox && all; }, 8000);
      assert.equal(only.steer, true);
    } finally { await gw.close(); await srv.stop(); }
  });
}
