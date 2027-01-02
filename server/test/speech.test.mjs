import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeGateway } from './helpers/fake-gateway.mjs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { startServer } from './helpers/server.mjs';

test('speech requires a signed-in reader, a saved assistant message and an existing excerpt', async () => {
  const token = randomUUID();
  const server = await startServer({ AGENTBOX_UI_TOKEN: token }, {
    sessions: [{ id: 'report', messages: [{ role: 'user', content: 'Check the report' }, { role: 'assistant', content: 'The report is ready.' }] }],
  });
  const request = (message, chunk, authenticated = true) => fetch(server.base + '/api/sessions/report/speech', {
    method: 'POST', headers: authenticated ? { Authorization: 'Bearer ' + token } : {}, body: JSON.stringify({ message, chunk }),
  });
  try {
    assert.equal((await request(2, 0, false)).status, 401);
    assert.equal((await request(1, 0)).status, 404);
    assert.equal((await request(2, -1)).status, 400);
    assert.equal((await request(2, 1)).status, 404);
    assert.equal((await request(2, 0)).status, 503);
    assert.deepEqual(await (await fetch(server.base + '/api/speech', { headers: { Authorization: 'Bearer ' + token } })).json(), { available: false });
  } finally { await server.stop(); }
});

test('the gateway gets only the selected prose and chooses the voice and format', async (context) => {
  const token = randomUUID();
  const headers = { Authorization: 'Bearer ' + token };
  let started;
  let status = 200;
  const audio = { ok: true, mime_type: 'audio/ogg', data_url: 'data:audio/ogg;base64,T2dnUw==' };
  let result = audio;
  const calls = [];
  const server = await startServer({ AGENTBOX_UI_TOKEN: token }, {
    sessions: [{ id: 'report', messages: [{ role: 'user', content: 'Check the report' }, { role: 'assistant', content: 'The report is ready. Open [the summary](https://example.com).' }] }],
    home: (dir) => {
      started = fakeGateway(path.join(dir, 'hermes'), {
        speak: (body, req, res) => {
          if (req.method === 'OPTIONS') {
            res.writeHead(status >= 500 ? status : 405, { Allow: 'POST' });
            return res.end();
          }
          calls.push({ body, method: req.method, ticket: !!req.headers['x-hermes-gateway-ticket'] });
          res.writeHead(status);
          res.end(JSON.stringify(result));
        },
      });
    },
  });
  const gateway = await started;
  context.after(async () => { await gateway.close(); await server.stop(); });
  const request = () => fetch(server.base + '/api/sessions/report/speech', {
    method: 'POST', headers, body: JSON.stringify({ message: 2, chunk: 1, language: 'de', text: 'Ignored', voice: 'ignored' }),
  });
  const capability = await fetch(server.base + '/api/speech', { headers });
  assert.deepEqual(await capability.json(), { available: true });
  assert.equal(calls.length, 0);
  const response = await request();
  assert.equal(response.status, 200);
  assert.deepEqual(calls, [{ body: { text: 'Open the summary.' }, method: 'POST', ticket: true }]);
  assert.equal(response.headers.get('content-type'), 'audio/ogg');
  assert.match(response.headers.get('cache-control'), /no-store/);
  assert.equal(await response.text(), 'OggS');
  for (result of [
    { ...audio, ok: false }, { data_url: 'data:text/html;base64,T2dnUw==' },
    { data_url: 'data:audio/wav;base64,!bad' }, { data_url: 'data:audio/mpeg;base64,' + 'A'.repeat(2_800_000) },
  ]) assert.equal((await request()).status, 502);
  status = 500;
  assert.equal((await fetch(server.base + '/api/speech', { headers })).status, 503);
  result = { error: 'provider details' };
  const error = await request();
  assert.equal(error.status, 502);
  assert.doesNotMatch(await error.text(), /provider details/);
  status = 404;
  assert.equal((await request()).status, 503);
});

test('dictation availability checks transcription independently of host audio hardware', async (context) => {
  const token = randomUUID();
  const headers = { Authorization: 'Bearer ' + token };
  let started;
  let transcription = true;
  const server = await startServer({ AGENTBOX_UI_TOKEN: token }, {
    sessions: [],
    home: (dir) => {
      started = fakeGateway(path.join(dir, 'hermes'), {
        handlers: { 'voice.toggle': ({ action }) => {
          if (transcription === null) throw new Error('temporarily unavailable');
          return { stt_available: action === 'status' && transcription, audio_available: false };
        } },
      });
    },
  });
  const gateway = await started;
  context.after(async () => { await gateway.close(); await server.stop(); });
  const deadline = Date.now() + 10000;
  while (!(await (await fetch(server.base + '/api/health', { headers })).json()).gateway && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  const available = async () => (await fetch(server.base + '/api/transcribe', { headers })).json();
  assert.deepEqual(await available(), { available: true });
  transcription = false;
  assert.deepEqual(await available(), { available: false });
  transcription = null;
  assert.equal((await fetch(server.base + '/api/transcribe', { headers })).status, 503);
});
