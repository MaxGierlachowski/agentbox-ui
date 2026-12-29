import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { startServer } from './helpers/server.mjs';

test('speech requires a signed-in reader, a saved assistant message and an existing excerpt', async () => {
  const token = randomUUID();
  const server = await startServer({ AGENTBOX_UI_TOKEN: token, AGENTBOX_UI_SPEECH: '' }, {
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
  } finally { await server.stop(); }
});

test('host speech passes only the selected prose to the local engine and forbids caching', async (context) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'speech-'));
  context.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const engine = path.join(dir, 'voice');
  fs.writeFileSync(engine, `#!/usr/bin/env node
const input = require('node:fs').readFileSync(0, 'utf8');
if (input !== 'Open the summary.' || process.argv.slice(2).join() !== 'en') process.exit(1);
process.stdout.write('ID3');
`, { mode: 0o755 });
  const token = randomUUID();
  const server = await startServer({ AGENTBOX_UI_TOKEN: token, AGENTBOX_UI_SPEECH: engine }, {
    sessions: [{ id: 'report', messages: [{ role: 'user', content: 'Check the report' }, { role: 'assistant', content: 'The report is ready. Open [the summary](https://example.com).' }] }],
  });
  try {
    const response = await fetch(server.base + '/api/sessions/report/speech', {
      method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: JSON.stringify({ message: 2, chunk: 1, language: 'de', text: 'Ignored' }),
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'audio/mpeg');
    assert.match(response.headers.get('cache-control'), /no-store/);
    assert.equal(await response.text(), 'ID3');
  } finally { await server.stop(); }
});

test('cancelling synthesis also stops children of a local filter', { skip: process.platform === 'win32' }, async (context) => {
  const { synthesize } = await import('../src/speech.mjs');
  const { setTimeout: wait } = await import('node:timers/promises');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'speech-'));
  context.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const engine = path.join(dir, 'voice');
  const marker = path.join(dir, 'finished');
  fs.writeFileSync(engine, `#!/bin/sh
cd "$(dirname "$0")" || exit 1
(sleep 0.4 && touch finished) &
touch ready
wait
`, { mode: 0o755 });
  const control = new AbortController();
  const result = assert.rejects(synthesize(engine, 'en', 'Test', control.signal));
  for (let attempt = 0; attempt < 100 && !fs.existsSync(path.join(dir, 'ready')); attempt++) await wait(10);
  assert.ok(fs.existsSync(path.join(dir, 'ready')));
  control.abort();
  await result;
  await wait(600);
  assert.ok(!fs.existsSync(marker));
});
