// The gateway client and sessions of another Hermes profile (0.11.2): the socket's ticket is bound to the served
// profile, so Hermes routes a request to a sibling profile only when it names it (`profile`). A session created
// there and then addressed without it is refused (prompt.submit: permission_denied), which is what broke every
// run of the system bot in 0.11.1. The fake gateway refuses it the same way.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { HermesGateway } from '../src/hermes-ws.mjs';
import { fakeGateway } from './helpers/fake-gateway.mjs';
import { fakeHermesSchema } from './helpers/server.mjs';

async function rig() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'hermes-ws-'));
  (await fakeHermesSchema(path.join(home, 'state.db'))).close();
  const gw = await fakeGateway(home);
  const connect = async (setup = () => {}) => {
    const g = new HermesGateway({ hermesHome: home });
    setup(g);
    await g.connect();
    for (let i = 0; i < 100 && !g.connected; i++) await new Promise((r) => setTimeout(r, 20));
    assert.ok(g.connected);
    return g;
  };
  return { home, gw, connect };
}
const close = (g) => { g.ws?.close(); clearTimeout(g.reconnectTimer); g.reconnectTimer = null; g.removeAllListeners(); g.connect = async () => {}; };

test('a session of another profile: every call about it names that profile', async () => {
  const { gw, connect } = await rig();
  const g = await connect();
  try {
    const { id } = await g.createSession({ title: 'probe', hidden: true, profile: 'default-ace' });
    await g.submit(id, { text: 'hello' });
    await g.call('slash.exec', { session_id: id, command: '/refine x' });
    const about = gw.calls.filter((c) => c.params?.session_id === id);
    assert.deepEqual(about.map((c) => [c.method, c.params.profile]), [['prompt.submit', 'default-ace'], ['slash.exec', 'default-ace']]);
    // A session of the served profile stays as it was: no profile.
    const own = await g.createSession({ title: 'mine' });
    await g.submit(own.id, { text: 'hi' });
    assert.equal(gw.calls.at(-1).params.profile, undefined);
  } finally { close(g); await gw.close(); }
});

test('two hidden sessions with one title never share a conversation: Hermes answers a known title with that session', async () => {
  const { gw, connect } = await rig();
  const g = await connect();
  try {
    const long = 'x'.repeat(100);
    for (const title of ['Ace · rule check', 'Ace · rule check', long, long]) await g.createSession({ title, hidden: true });
    await g.createSession({ title: 'A card' });
    const titles = gw.calls.filter((c) => c.method === 'session.create').map((c) => c.params.title);
    assert.equal(new Set(titles).size, 5);
    assert.match(titles[0], /^Ace · rule check · /);
    assert.ok(titles.every((t) => t.length <= 100), 'Hermes takes 100 characters');
    assert.equal(titles[4], 'A card', 'what a person named keeps its name');
  } finally { close(g); await gw.close(); }
});

test('without the profile Hermes refuses with permission_denied (4001); a client after a restart finds it via profileOf', async () => {
  const { gw, connect } = await rig();
  const first = await connect();
  const { id } = await first.createSession({ hidden: true, profile: 'default-ace' });
  close(first);
  const bare = await connect();
  const second = await connect((g) => { g.profileOf = (sid) => (sid === id ? 'default-ace' : null); });
  try {
    await assert.rejects(bare.call('prompt.submit', { session_id: id, text: 'x', submission_id: 's' }), (err) => err.code === 4001 && err.data?.reason === 'permission_denied');
    await second.call('prompt.submit', { session_id: id, text: 'x', submission_id: 's2' });
    assert.equal(gw.calls.at(-1).params.profile, 'default-ace');
  } finally { close(bare); close(second); await gw.close(); }
});

test('a chat started while the gateway restarts waits for it instead of failing', async () => {
  const { home, gw } = await rig();
  const g = new HermesGateway({ hermesHome: home });
  try {
    const session = g.createSession({ title: 'first task' });
    setTimeout(() => g.connect(), 50);
    assert.ok((await session).id);
    g.connected = false;
    await assert.rejects(g.whenConnected(20), /Ace is restarting/);
  } finally { close(g); await gw.close(); }
});
