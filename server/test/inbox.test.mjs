// Inbox.dismiss() and POST /api/inbox/dismiss: clearing stale history entries from the inbox list
// itself (not just read/unread state), scoped to what the caller can see.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Inbox } from '../src/inbox.mjs';

const mk = () => fs.mkdtempSync(path.join(os.tmpdir(), 'agentbox-ui-inbox-'));

const flush = () => new Promise((r) => setTimeout(r, 400)); // save() debounces its write by 300ms

test('dismiss: removes the given ids, leaves the rest, is idempotent for unknown ids', async () => {
  const dir = mk();
  const inbox = new Inbox(dir, { maxDays: 100000 });
  inbox.add({ id: 'a', kind: 'automation', source: 'cron', title: 'A' });
  inbox.add({ id: 'b', kind: 'automation', source: 'cron', title: 'B' });
  inbox.add({ id: 'c', kind: 'automation', source: 'cron', title: 'C' });
  const removed = inbox.dismiss(['a', 'c', 'nope']);
  assert.deepEqual(removed.sort(), ['a', 'c']);
  assert.deepEqual(inbox.items.map((x) => x.id), ['b']);
  assert.equal(inbox.has('a'), false);
  assert.equal(inbox.get('a'), null);
  await flush();
  fs.rmSync(dir, { recursive: true, force: true });
});

test("dismiss('all'): clears every entry visible per the filter, keeps hidden ones", async () => {
  const dir = mk();
  const inbox = new Inbox(dir, { maxDays: 100000 });
  inbox.add({ id: 'a', kind: 'automation', source: 'cron', title: 'A' });
  inbox.add({ id: 'b', kind: 'agent-done', source: 'agent', provider: 'offswitch', title: 'B' });
  const visible = (x) => x.source !== 'agent'; // mirrors inboxVisible: an off plugin's entries are hidden
  const removed = inbox.dismiss('all', visible);
  assert.deepEqual(removed, ['a']);
  assert.deepEqual(inbox.items.map((x) => x.id), ['b']);
  await flush();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('dismiss: persists to disk and survives a fresh load (same file as add/markRead)', async () => {
  const dir = mk();
  const inbox = new Inbox(dir, { maxDays: 100000 });
  inbox.add({ id: 'a', kind: 'automation', source: 'cron', title: 'A' });
  inbox.add({ id: 'b', kind: 'automation', source: 'cron', title: 'B' });
  inbox.dismiss(['a']);
  await flush();
  const reloaded = new Inbox(dir, { maxDays: 100000 });
  assert.deepEqual(reloaded.items.map((x) => x.id), ['b']);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('server: POST /api/inbox/dismiss removes entries and updates /api/inbox + unread', async () => {
  const { startServer, fakeHermesState } = await import('./helpers/server.mjs');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agentbox-ui-inbox-srv-'));
  const home = path.join(root, 'hermes');
  const dir = path.join(home, 'cron', 'output', 'j1');
  fs.mkdirSync(dir, { recursive: true });
  const header = (name, id, mode) => `---\nid: cron:${id}:2026-11-25_09-00-00\nname: ${name}\njob: ${id}\nmode: ${mode}\n---\n`;
  fs.writeFileSync(path.join(dir, '2026-11-25_09-00-00.md'), `${header('noisy-job', 'j1', 'no_agent (script)')}**Status:** ok\n\nAll green.\n`);
  await fakeHermesState(path.join(home, 'state.db'), [{ id: 'chat-1', title: 'A chat', messages: [{ role: 'user', content: 'hi' }] }]);
  const srv = await startServer({ AGENTBOX_UI_TOKEN: 'tok-dismiss', HERMES_HOME: home, AGENTBOX_UI_AUTOMATIONS_BACKFILL_HOURS: '1' });
  try {
    const hdrs = { authorization: 'Bearer tok-dismiss' };
    const get = async (p) => (await fetch(`${srv.base}${p}`, { headers: hdrs })).json();
    let items = [];
    for (let i = 0; i < 40 && !items.length; i++) { await new Promise((r) => setTimeout(r, 100)); items = (await get('/api/inbox')).items; }
    assert.equal(items.length, 1);
    const id = items[0].id;
    const dismissRes = await fetch(`${srv.base}/api/inbox/dismiss`, { method: 'POST', headers: { ...hdrs, 'content-type': 'application/json' }, body: JSON.stringify({ ids: [id] }) });
    assert.equal(dismissRes.status, 200);
    const body = await dismissRes.json();
    assert.deepEqual(body, { ok: true, removed: [id], unread: 0 });
    assert.deepEqual((await get('/api/inbox')).items, []);
    // dismissing again is a no-op, not an error
    const again = await (await fetch(`${srv.base}/api/inbox/dismiss`, { method: 'POST', headers: { ...hdrs, 'content-type': 'application/json' }, body: JSON.stringify({ ids: [id] }) })).json();
    assert.deepEqual(again.removed, []);
  } finally {
    await srv.stop();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('moving an inbox entry to its started chat updates clients without publishing another event', () => {
  const inbox = new Inbox(mk());
  inbox.add({ id: 'finished', sessionId: 'draft:release', kind: 'agent-done' });
  const published = [];
  inbox.on('item', (item, { publish = true } = {}) => { if (publish) published.push(item); });
  inbox.update('finished', { sessionId: 'release' }, { publish: false });
  assert.equal(inbox.get('finished').sessionId, 'release');
  assert.equal(published.length, 0);
});
