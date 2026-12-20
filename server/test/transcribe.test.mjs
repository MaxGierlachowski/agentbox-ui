// POST /api/transcribe: live dictation through Hermes' speech to text (the composer where the device has
// no recognizer). Returns the text only; nothing is stored or sent to a chat.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { startServer } from './helpers/server.mjs';
import { fakeGateway } from './helpers/fake-gateway.mjs';

const TOKEN = 'test-token-transcribe';
const auth = { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' };
let srv;
let gw;

test.before(async () => {
  let started;
  srv = await startServer({ AGENTBOX_UI_TOKEN: TOKEN }, { sessions: [], home: (dir) => { started = fakeGateway(path.join(dir, 'hermes')); } });
  gw = await started;
  const end = Date.now() + 10000;
  while (Date.now() < end) {
    if ((await (await fetch(`${srv.base}/api/health`, { headers: auth })).json()).gateway) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`gateway did not connect:\n${srv.log()}`);
});
test.after(async () => { await gw?.close(); await srv?.stop(); });

const transcribe = (json) => fetch(`${srv.base}/api/transcribe`, { method: 'POST', headers: auth, body: JSON.stringify(json) });
const b64 = (s) => Buffer.from(s).toString('base64');

test('the recording so far comes back as text', async () => {
  const res = await transcribe({ data: b64('Bitte den Bericht bis Freitag'), type: 'audio/webm' });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { text: 'Bitte den Bericht bis Freitag' });
});

test('Hermes without speech to text: 502 with its reason', async () => {
  const res = await transcribe({ data: b64('silence'), type: 'audio/mp4' });
  assert.equal(res.status, 502);
  assert.match((await res.json()).error, /no STT provider/);
});

test('anything but audio is refused', async () => {
  assert.equal((await transcribe({ data: b64('x'), type: 'image/png' })).status, 400);
  assert.equal((await transcribe({ type: 'audio/webm' })).status, 400);
});
