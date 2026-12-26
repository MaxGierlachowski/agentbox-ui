import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createFcmSender } from '../src/push-fcm.mjs';
import { Push } from '../src/push.mjs';

const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const account = { client_email: 'sender@example.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }), project_id: 'demo-project' };

function fakeFetch(sendStatus = 200, sendBody = {}) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init });
    if (String(url).includes('oauth2')) return new Response(JSON.stringify({ access_token: 'at-1', expires_in: 3600 }), { status: 200 });
    return new Response(JSON.stringify(sendBody), { status: sendStatus });
  };
  return { fn, calls };
}

test('send: an HTTP v1 message on the app channel, everything in data as text', async () => {
  const { fn, calls } = fakeFetch();
  const fcm = createFcmSender(JSON.stringify(account), { fetch: fn });
  assert.equal(await fcm.send('tok-123', { title: 'Freigabe nötig', body: 'rm -rf build', tag: 's1', url: '#/inbox', badge: 2 }, { urgent: true }), 'ok');
  assert.equal(await fcm.send('tok-123', { title: 'x' }), 'ok');
  const [first, second] = calls.filter((c) => c.url.includes('messages:send')).map((c) => JSON.parse(c.init.body).message);
  assert.deepEqual(first, {
    token: 'tok-123',
    notification: { title: 'Freigabe nötig', body: 'rm -rf build' },
    data: { url: '#/inbox', tag: 's1', badge: '2' },
    android: { priority: 'HIGH', ttl: '3600s', notification: { channel_id: 'hermes', tag: 's1', notification_count: 2 } },
  });
  assert.equal(second.android.priority, 'NORMAL');
});

test('Push: native tokens need FCM config; with it they get notifications and are dropped when gone', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-push-'));
  const keyFile = path.join(dir, 'sa.json');
  fs.writeFileSync(keyFile, JSON.stringify(account));
  const quiet = () => {};

  const without = new Push(dir, { log: quiet });
  assert.throws(() => without.subscribeNative('dev-1', 'Android', { token: 'x'.repeat(40) }), { status: 501 });

  const { fn, calls } = fakeFetch();
  let answer = fn;
  const push = new Push(dir, { fcmServiceAccount: keyFile, fetch: (...args) => answer(...args), log: quiet });
  push.subscribeNative('dev-1', 'Android · Agentbox app', { token: 'a'.repeat(40) });
  push.subscribeNative('dev-1', 'Android · Agentbox app', { token: 'b'.repeat(40) }); // reinstall: replaces the old token
  assert.equal(push.subs.filter((s) => s.kind === 'fcm').length, 1);
  assert.equal(await push.notify({ category: 'done', source: 'hermes', title: 'Fertig', body: 'ok', tag: 't', url: '#/board' }), 1);
  assert.ok(calls.some((c) => c.url.includes('messages:send') && c.init.body.includes('b'.repeat(40))));

  // An app with several accounts names this backend; the push says which one it is from.
  push.subscribeNative('dev-1', 'Android · Agentbox app', { token: 'c'.repeat(40), account: 'k3x9' });
  await push.notify({ category: 'done', source: 'hermes', title: 'Fertig', body: 'ok', url: '#/board/s1' });
  assert.equal(JSON.parse(calls.at(-1).init.body).message.data.url, '#/board/s1?account=k3x9');

  answer = fakeFetch(404, { error: { details: [{ errorCode: 'UNREGISTERED' }] } }).fn;
  assert.equal(await push.notify({ category: 'done', source: 'hermes', title: 'Fertig', body: 'ok' }), 0);
  assert.equal(push.subs.length, 0);
  fs.rmSync(dir, { recursive: true, force: true });
});
