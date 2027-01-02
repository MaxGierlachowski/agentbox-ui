// Notifications on a box with people (ADR 0053): each push reaches the right person and nobody else. The real server;
// what it would send to Google is written to a file instead.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { person, startTeam, until } from './helpers/team.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'people-push-'));
const sentFile = path.join(dir, 'sent');
const account = path.join(dir, 'account.json');
fs.writeFileSync(sentFile, '');
fs.writeFileSync(account, JSON.stringify({ client_email: 'a@example.com', project_id: 'demo', private_key: crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }) }));
fs.writeFileSync(path.join(dir, 'fetch.mjs'), `import fs from 'node:fs';
globalThis.fetch = async (url, init) => {
  if (!String(url).includes('messages:send')) return Response.json({ access_token: 'x', expires_in: 3600 });
  fs.appendFileSync(${JSON.stringify(sentFile)}, JSON.parse(init.body).message.token.slice(0, 4) + ' ' + JSON.parse(init.body).message.notification.title + '\\n');
  return Response.json({});
};`);

const olga = person('olga', 'owner', { device: 'd-olga' });
const mia = person('mia', 'member', { device: 'd-mia' });
const tom = person('tom', 'member', { device: 'd-tom' });
const TOKENS = { olga: 'olga', mia: 'mia-', tom: 'tom-' };

test('a push goes to the people it is about, on their own devices', async () => {
  // One device from before there were people: it belongs to the owner.
  const old = { kind: 'fcm', endpoint: `fcm:old-${'x'.repeat(40)}`, token: `old-${'x'.repeat(40)}`, platform: 'android', deviceKey: 'proxy:owner', deviceName: 'Phone', createdAt: 1, settings: {} };
  const team = await startTeam({ AGENTBOX_UI_PUSH: 'on', AGENTBOX_UI_FCM_SERVICE_ACCOUNT: account, NODE_OPTIONS: `--import ${path.join(dir, 'fetch.mjs')}` }, {
    data: { 'push.json': { subscriptions: [old] } },
  });
  const { api, gw, internal } = team;
  /** Who got something since the last look, once `n` pushes went out and no more came. */
  const got = async (n) => {
    const read = () => fs.readFileSync(sentFile, 'utf8').split('\n').filter(Boolean).map((l) => l.slice(0, 4)).sort();
    if (n) await until(() => read().length >= n, `${n} pushes`);
    await new Promise((r) => setTimeout(r, 250));
    const list = read();
    fs.writeFileSync(sentFile, '');
    return list;
  };
  try {
    for (const who of [olga, mia, tom]) {
      const r = await api(who, 'POST', '/api/push/native', { token: `${TOKENS[who.id]}${'y'.repeat(40)}`, kind: 'fcm', platform: 'android' });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      await api(who, 'POST', '/api/people/prefs', { notify: 'mine' });
    }
    await got(0);
    const { body: { session } } = await api(mia, 'POST', '/api/sessions', { text: 'Work' });
    await until(() => gw.submitted().length, 'the message');
    const ask = (id) => gw.emit({ type: 'approval.request', session_id: session.id, execution_generation: 1, payload: { prompt_id: id, kind: 'approval', description: 'rm x', choices: ['once', 'deny'], timeout_s: 300 } });

    ask('p1');
    assert.deepEqual(await got(1), ['mia-'], 'only whoever is in charge');
    await api(olga, 'POST', '/api/people/prefs', { notify: 'all' });
    ask('p2');
    assert.deepEqual(await got(3), ['mia-', 'old-', 'olga'], 'and the owner, who wants all, on the old phone too');
    await api(olga, 'POST', '/api/people/prefs', { notify: 'mine' });

    await api(olga, 'POST', `/api/sessions/${session.id}/assign`, { person: 'tom' });
    ask('p3');
    assert.deepEqual(await got(1), ['tom-'], 'the card was given to somebody else');

    await api(olga, 'POST', '/api/notify', { title: 'For Tom', group: 'x', people: ['tom', 'unknown'] });
    assert.deepEqual(await got(1), ['tom-']);
    await api(olga, 'POST', '/api/notify', { title: 'For nobody', group: 'x', people: [] });
    assert.deepEqual(await got(0), []);
    await api(olga, 'POST', '/api/notify', { title: 'For whoever manages automations', group: 'x' });
    assert.deepEqual(await got(2), ['old-', 'olga']);

    await internal('POST', '/api/internal/signin', { person: 'mia', device: { id: 'new', name: 'iPad' } });
    assert.deepEqual(await got(1), ['mia-'], 'a new sign in');

    await api(olga, 'PUT', '/api/settings', { systemBot: { limitPush: true } });
    await api(olga, 'POST', '/api/availability', { away: true });
    await api(olga, 'POST', '/api/notify', { title: 'Private update', people: ['tom'], stateKey: 'ready' });
    await api(olga, 'POST', '/api/notify', { title: 'Own update', people: ['olga'], stateKey: 'ready' });
    const held = (await api(olga, 'GET', '/api/settings')).body.systemBot.pushGate.held;
    assert.deepEqual(held.map((entry) => entry.title), ['Own update']);
    assert.equal((await api(olga, 'POST', `/api/system-bot/pushes/${held[0].id}`, {})).status, 200);
    assert.deepEqual(await got(2), ['old-', 'olga']);
    await api(olga, 'POST', '/api/availability', { away: false });
    assert.deepEqual(await got(1), ['tom-']);

    // Nobody sees or changes the devices of somebody else, and one who left hears nothing any more.
    const theirs = `fcm:${TOKENS.tom}${'y'.repeat(40)}`;
    assert.ok(!JSON.stringify((await api(mia, 'GET', '/api/push')).body).includes(theirs));
    await api(mia, 'POST', '/api/push/unsubscribe', { endpoint: theirs });
    ask('p4');
    assert.deepEqual(await got(1), ['tom-']);
    await internal('POST', '/api/internal/members', { people: [{ id: 'tom', gone: true }] });
    ask('p5');
    assert.deepEqual(await got(3), ['mia-', 'old-', 'olga'], 'the card is free again: whoever may answer');
  } finally { await team.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
});
