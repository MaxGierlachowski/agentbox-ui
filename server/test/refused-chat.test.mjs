// A new chat whose model has no account: Hermes accepts the message, then the turn fails before its first step.
// The card keeps the message as its title and the thread says why, also after "send again".
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startServer } from './helpers/server.mjs';
import { fakeGateway } from './helpers/fake-gateway.mjs';

const headers = { authorization: 'Bearer t0k', 'content-type': 'application/json' };

async function until(fn) {
  for (let i = 0; i < 200; i++) {
    const v = await fn();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 30));
  }
  throw new Error('timed out');
}

test('a refused first message shows its text on the card and the reason in the thread', async () => {
  let started;
  let gw;
  let n = 0;
  const srv = await startServer({ AGENTBOX_UI_TOKEN: 't0k' }, {
    sessions: [],
    home: (dir) => {
      const root = path.join(dir, 'hermes');
      started = fakeGateway(root, { handlers: {
        'prompt.submit': ({ session_id, text }) => {
          const admission_id = `a${++n}`;
          const db = new DatabaseSync(path.join(root, 'state.db'), { timeout: 5000 });
          db.prepare('INSERT INTO session_admissions (admission_id, target_session_id, status, outcome, payload_json) VALUES (?, ?, ?, ?, ?)').run(admission_id, session_id, 'terminal', 'failed', JSON.stringify({ text }));
          db.close();
          setTimeout(() => gw.emit({ type: 'message.complete', session_id, payload: { admission_id, status: 'error', outcome: 'failed', text: '⚠️ Hermes is not logged into Nous Portal.', error_surface: { layer: 'auth', code: 'auth_permanent' } } }), 50);
          return { status: 'queued', admission_id };
        },
      } });
    },
  });
  gw = await started;
  const api = async (url, method = 'GET', body) => (await fetch(srv.base + url, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) })).json();
  try {
    await until(async () => (await api('/api/health')).gateway);
    const { session } = await api('/api/sessions', 'POST', { text: 'Show my limits' });
    const refused = () => until(async () => {
      const thread = await api(`/api/sessions/${encodeURIComponent(session.id)}`);
      const o = thread.messages.at(-1)?.outbox;
      return o?.reason && { card: thread.session, o };
    });
    const first = await refused();
    assert.equal(first.card.title, 'Show my limits');
    assert.equal(first.card.running, false);
    assert.equal(first.o.status, 'lost');
    assert.deepEqual(first.o.reason, { code: 'auth', text: 'Agentbox is not logged into Nous Portal.' });

    await api(`/api/outbox/${first.o.id}/retry`, 'POST');
    const again = await refused();
    assert.notEqual(again.o.id, first.o.id);
    assert.equal(again.o.reason.code, 'auth');
  } finally { await gw.close(); await srv.stop(); }
});
