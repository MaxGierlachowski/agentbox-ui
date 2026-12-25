// A box shared by a team: the proxy names the colleague who writes (X-Agentbox-Member), Ace gets the name with
// the message and the thread shows it. The owner's own messages carry none.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { startServer } from './helpers/server.mjs';
import { fakeGateway } from './helpers/fake-gateway.mjs';

const SECRET = 'test-proxy-secret-0123456789abcdef';
const owner = { 'X-Agentbox-User': 'owner', 'X-Agentbox-Proxy-Secret': SECRET, 'content-type': 'application/json' };
const zoe = { ...owner, 'X-Agentbox-Member': encodeURIComponent('Zoë "Z" Berger') };

async function until(fn) {
  for (let i = 0; i < 200; i++) {
    const v = await fn();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 30));
  }
  throw new Error('timed out');
}

test('a colleague\'s message names them, the owner\'s does not, and a client cannot set a name', async () => {
  let started;
  const srv = await startServer({ AGENTBOX_UI_AUTH: 'proxy', AGENTBOX_UI_PROXY_SECRET: SECRET }, {
    sessions: [],
    home: (dir) => { started = fakeGateway(path.join(dir, 'hermes')); },
  });
  const gw = await started;
  const post = async (url, headers, body) => (await fetch(srv.base + url, { method: 'POST', headers, body: JSON.stringify(body) })).json();
  try {
    await until(async () => (await (await fetch(`${srv.base}/api/health`, { headers: owner })).json()).gateway);
    const { session } = await post('/api/sessions', zoe, { text: 'Hello Ace' });
    const first = await until(() => gw.submitted().find((s) => s.session_id === session.id));
    assert.equal(first.text, '[Agentbox UI: written by "Zoë Z Berger"]\n\nHello Ace');

    const url = `/api/sessions/${encodeURIComponent(session.id)}/messages`;
    const { messages } = await post(url, owner, { text: 'Mine', author: 'Somebody' });
    assert.ok(gw.submitted().some((s) => s.text === 'Mine'));
    const shown = messages.filter((m) => m.role === 'user').map((m) => [m.text, (m.meta || []).find((x) => x.kind === 'author')?.text]);
    assert.deepEqual(shown, [['Hello Ace', 'Zoë Z Berger'], ['Mine', undefined]]);

    await post(url, zoe, { text: '/model' });
    assert.ok(gw.submitted().some((s) => s.text === '/model'), 'a command stays a command');
  } finally { await gw.close(); await srv.stop(); }
});

test('a message that could not be sent: the card does not run, the thread shows the name and not our note', async () => {
  let started;
  const srv = await startServer({ AGENTBOX_UI_AUTH: 'proxy', AGENTBOX_UI_PROXY_SECRET: SECRET }, {
    sessions: [{ id: 's1', messages: [{ role: 'user', content: 'Hello' }, { role: 'assistant', content: 'Hi' }] }],
    home: (dir) => { started = fakeGateway(path.join(dir, 'hermes'), { handlers: { 'prompt.submit': () => { throw new Error('restarting'); } } }); },
  });
  const gw = await started;
  try {
    await until(async () => (await (await fetch(`${srv.base}/api/health`, { headers: owner })).json()).gateway);
    const res = await fetch(`${srv.base}/api/sessions/s1/messages`, { method: 'POST', headers: zoe, body: JSON.stringify({ text: 'Are you there?' }) });
    assert.equal(res.status, 502);
    const { session, messages } = await res.json();
    assert.equal(session.running, false);
    const last = messages.at(-1);
    assert.deepEqual([last.text, last.meta, last.outbox.status], ['Are you there?', [{ kind: 'author', text: 'Zoë Z Berger' }], 'failed']);
  } finally { await gw.close(); await srv.stop(); }
});
