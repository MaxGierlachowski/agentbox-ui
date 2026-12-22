// GET /api/artifacts through the real server (ADR 0044): which chats count, the count on the card, the
// file through the chat's own endpoint, ::preview directives as attachments, live pickup of new replies.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startServer, fakeHermesSchema } from './helpers/server.mjs';

const TOKEN = 'test-token-artifacts';
const auth = { authorization: `Bearer ${TOKEN}` };
let srv;
let files;
let dbFile;
const put = (rel, body = 'x') => { const f = path.join(files, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, body); return f; };
const get = (url) => fetch(`${srv.base}${url}`, { headers: auth });
const json = async (url) => { const r = await get(url); assert.equal(r.status, 200, url); return r.json(); };
const names = (r) => r.items.map((i) => i.name);

async function ready(query = '') {
  const deadline = Date.now() + 10000;
  for (;;) {
    const r = await json(`/api/artifacts${query}`);
    if (r.index.state === 'ready' && r.index.scanned >= r.index.total) return r;
    if (Date.now() > deadline) throw new Error(`index not ready: ${JSON.stringify(r.index)}`);
    await new Promise((res) => setTimeout(res, 50));
  }
}

test.before(async () => {
  files = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'agentbox-ui-artifacts-files-')));
  const page = put('out/page.html', '<h1>Quartalsübersicht</h1>');
  const chart = put('out/chart.png', 'png');
  const code = put('src/tool.py', 'print(1)');
  const shown = put('out/shown.html', '<p>shown</p>');
  const hiddenFile = put('out/hidden.html', '<p>hidden</p>');
  const otherProfile = put('out/other-profile.html', '<p>other</p>');
  const child = put('out/child.html', '<p>child</p>');
  const quickFile = put('out/quick.pdf', '%PDF');
  const archivedFile = put('out/archived.md', '# old');
  put('out/db-password.txt', 'no');
  srv = await startServer({ AGENTBOX_UI_TOKEN: TOKEN, AGENTBOX_UI_FILE_ROOTS: files }, {
    data: { 'quick-chat.json': { sessions: { 'quick-1': { createdAt: Date.now() / 1000 - 30, text: 'a pdf please' } } } },
    stateDb: async (file) => {
      dbFile = file;
      const db = await fakeHermesSchema(file);
      const t = Date.now() / 1000 - 100;
      let ts = t;
      const session = (id, o = {}) => db.prepare('INSERT INTO sessions (id, source, title, started_at, last_activity_at, message_count, hidden, parent_session_id, profile_name, archived) VALUES (?, ?, ?, ?, ?, 2, ?, ?, ?, ?)')
        .run(id, 'cli', o.title ?? id, t, t, o.hidden ? 1 : 0, o.parent ?? null, o.profile ?? 'default', o.archived ? 1 : 0);
      const msg = (sid, role, content, toolCalls = null) => db.prepare('INSERT INTO messages (session_id, role, content, tool_calls, timestamp) VALUES (?, ?, ?, ?, ?)').run(sid, role, content, toolCalls, ++ts);
      session('main', { title: 'Report chat' });
      msg('main', 'user', 'build it');
      msg('main', 'assistant', `Here:\n\n::preview{file="${page}"}\n\nMEDIA:${chart}\nRefused: ${files}/out/db-password.txt`,
        JSON.stringify([{ id: 'w', function: { name: 'write_file', arguments: JSON.stringify({ path: code, content: 'print(1)' }) } }]));
      msg('main', 'assistant', 'Opened it.', JSON.stringify([{ id: 'd', function: { name: 'desktop_preview', arguments: JSON.stringify({ action: 'open', path: shown }) } }]));
      session('hidden', { hidden: true });
      msg('hidden', 'assistant', `MEDIA:${hiddenFile}`);
      session('elsewhere', { profile: 'work' });
      msg('elsewhere', 'assistant', `MEDIA:${otherProfile}`);
      session('child', { parent: 'main' });
      msg('child', 'assistant', `MEDIA:${child}`);
      session('quick-1', { title: 'Quick one' });
      msg('quick-1', 'user', 'a pdf please');
      msg('quick-1', 'assistant', `MEDIA:${quickFile}`);
      session('old', { archived: true, title: 'Archived chat' });
      msg('old', 'user', 'notes');
      msg('old', 'assistant', `MEDIA:${archivedFile}`);
      db.close();
    },
  });
});
test.after(async () => { await srv?.stop(); fs.rmSync(files, { recursive: true, force: true }); });

test('lists the delivered files of visible chats only, newest first, with counts per kind', async () => {
  const r = await ready();
  assert.deepEqual(names(r), ['archived.md', 'quick.pdf', 'shown.html', 'page.html', 'chart.png']);
  assert.deepEqual(r.counts, { all: 5, document: 1, pdf: 1, html: 2, image: 1 });
  const byName = Object.fromEntries(r.items.map((i) => [i.name, i]));
  assert.equal(byName['quick.pdf'].chats[0].quick, true, 'a Chat-tab chat is marked (its backlink opens the Chat tab)');
  assert.equal(byName['archived.md'].chats[0].archived, true, 'archived chats stay, marked');
  assert.equal(byName['page.html'].chats[0].title, 'Report chat');
  assert.equal(byName['page.html'].status, 'ok');
  // "All files" adds what was only written.
  assert.deepEqual(names(await json('/api/artifacts?scope=all')).sort(), ['archived.md', 'chart.png', 'page.html', 'quick.pdf', 'shown.html', 'tool.py']);
  assert.deepEqual(names(await json('/api/artifacts?kind=html')), ['shown.html', 'page.html']);
  assert.deepEqual(names(await json('/api/artifacts?q=quartals')), ['page.html']);
  assert.deepEqual(names(await json('/api/artifacts?session=main')), ['shown.html', 'page.html', 'chart.png']);
  assert.deepEqual(names(await json('/api/artifacts?session=hidden')), []);
});

test('the file opens through the chat\'s own endpoint, also for ::preview, desktop_preview and write_file', async () => {
  const r = await json('/api/artifacts?session=main&scope=all');
  for (const item of r.items) {
    assert.match(item.file.url, /^\/api\/sessions\/main\/file\?path=/);
    const res = await get(item.file.url.replace('/file?', '/file/text?'));
    assert.ok([200, 415].includes(res.status), `${item.name}: ${res.status}`);
    if (item.kind === 'html') assert.equal(res.status, 200);
  }
  // HTML is still never served inline.
  const page = r.items.find((i) => i.name === 'page.html');
  assert.equal((await get(page.file.url)).status, 415);
});

test('the thread shows ::preview as a file card, not as text; the card carries the count', async () => {
  const thread = await json('/api/sessions/main');
  const reply = thread.messages.find((m) => m.role === 'assistant');
  assert.doesNotMatch(reply.text, /::preview/);
  assert.deepEqual(reply.attachments.map((a) => a.name || a.kind), ['image', 'page.html']);
  assert.equal(thread.session.artifacts, 3);
});

test('a new reply is picked up live; a deleted file stays as missing', async () => {
  const fresh = put('out/fresh.csv', 'a,b\n1,2\n');
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(dbFile);
  db.prepare('INSERT INTO messages (session_id, role, content, timestamp) VALUES (?, ?, ?, ?)').run('main', 'assistant', `MEDIA:${fresh}`, Date.now() / 1000);
  db.prepare("UPDATE sessions SET message_count = message_count + 1, last_activity_at = ? WHERE id = 'main'").run(Date.now() / 1000);
  db.close();
  const deadline = Date.now() + 8000;
  let r;
  do { r = await json('/api/artifacts?session=main'); if (r.items[0]?.name === 'fresh.csv') break; await new Promise((res) => setTimeout(res, 100)); } while (Date.now() < deadline);
  assert.equal(r.items[0].name, 'fresh.csv');
  fs.rmSync(fresh);
  const again = await json('/api/artifacts?session=main');
  const gone = again.items.find((i) => i.name === 'fresh.csv');
  assert.equal(gone.status, 'missing');
  assert.equal(gone.file, undefined);
  assert.equal(gone.chats[0].id, 'main', 'still with its backlink');
});
