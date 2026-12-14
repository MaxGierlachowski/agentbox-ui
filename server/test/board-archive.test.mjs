// Archive on the board (ADR 0028). Unit tests of src/archive.mjs (batch marks, the archive's pages), then the
// real server: PUT/DELETE one card, archiving all of Done at once and restoring them, archived cards out of
// the board's pages (and the count for the filter), the archive's list, a snooze ended by archiving, new
// activity bringing a card back, and the Chat tab kept apart.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Board } from '../src/board.mjs';
import { Archives, parseArchiveCursor } from '../src/archive.mjs';
import { startServer } from './helpers/server.mjs';

test('Archives: many at once with one save, change events, pages latest first with a cursor', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-archive-'));
  try {
    const b = new Board(dir);
    let saves = 0;
    const save = b.save.bind(b);
    b.save = () => { saves++; save(); };
    const a = new Archives(b);
    const events = [];
    a.on('change', (e) => events.push(e.ids));
    a.archiveMany([{ id: 'a', msgId: 1, at: 100 }, { id: 'b', msgId: 2, at: 300 }, { id: 'c', at: 200 }]);
    assert.equal(saves, 1, 'one write for the batch');
    assert.deepEqual(events, [['a', 'b', 'c']]);
    assert.equal(a.count(b), 3);
    assert.deepEqual(new Board(dir).data.archived.b, { at: 300, msgId: 2 });
    const p1 = a.page(b, { limit: 2 });
    assert.deepEqual(p1.ids, ['b', 'c']);
    assert.equal(p1.nextCursor, '200:c');
    assert.deepEqual(a.page(b, { limit: 2, before: p1.nextCursor }), { ids: ['a'], nextCursor: null });
    assert.deepEqual(a.unarchiveMany(['a', 'nope', 'c']), ['a', 'c']);
    assert.deepEqual(events.at(-1), ['a', 'c']);
    assert.deepEqual(a.unarchiveMany(['nope']), []);
    assert.equal(events.length, 2, 'nothing changed: no event');
    assert.equal(parseArchiveCursor('x'), null);
    assert.deepEqual(parseArchiveCursor('5:id:with:colons'), { ts: 5, id: 'id:with:colons' });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ---------- through the real server ----------
const TOKEN = 'test-token-board-archive';
const auth = { authorization: `Bearer ${TOKEN}` };
let srv;
const now = Date.now() / 1000;
const chat = (id, title) => ({ id, title, messages: [{ role: 'user', content: title }, { role: 'assistant', content: 'Erledigt.' }] });

test.before(async () => {
  srv = await startServer({ AGENTBOX_UI_TOKEN: TOKEN }, {
    sessions: [chat('done-a', 'Rechnung prüfen'), chat('done-b', 'Release planen'), chat('done-c', 'Logs lesen'), chat('open', 'Backup prüfen'), chat('snoozed', 'Angebot nachfassen'), chat('quick-a', 'Zeit in Tokio')],
    data: {
      'board.json': {
        overrides: Object.fromEntries(['done-a', 'done-b', 'done-c'].map((id) => [id, { column: 'done', msgId: 99, userMsgId: 99, at: Date.now() }])),
        snoozed: { snoozed: { until: Math.round(now + 86400), at: Math.round(now - 60), msgId: 999 } },
      },
      'quick-chat.json': { sessions: { 'quick-a': { createdAt: now - 30, text: 'Zeit in Tokio' } } },
    },
  });
});
test.after(async () => { await srv?.stop(); });

const get = (u) => fetch(`${srv.base}${u}`, { headers: auth });
const call = (method, u, json) => fetch(`${srv.base}${u}`, { method, headers: { ...auth, 'content-type': 'application/json' }, ...(json ? { body: JSON.stringify(json) } : {}) });
const page = async () => (await get('/api/sessions?limit=50')).json();
const cards = async () => Object.fromEntries((await page()).sessions.map((s) => [s.id, s]));
const boardFile = () => JSON.parse(fs.readFileSync(path.join(srv.dataDir, 'board.json'), 'utf8'));

test('one card: PUT archives it off the board, DELETE restores it; Hermes is not touched', async () => {
  assert.equal((await page()).archivedCount, 0);
  assert.equal((await call('PUT', '/api/sessions/nope/archive')).status, 404);
  assert.equal((await call('PUT', '/api/sessions/draft:x/archive')).status, 400, 'drafts are deleted, not archived');
  const put = await (await call('PUT', '/api/sessions/open/archive')).json();
  assert.equal(typeof put.session.archivedAt, 'number');
  const p = await page();
  assert.equal(p.sessions.find((s) => s.id === 'open'), undefined, 'off the board');
  assert.equal(p.archivedCount, 1, 'the filter counts it');
  assert.equal(typeof boardFile().archived.open.at, 'number', 'kept in board.json');
  const del = await (await call('DELETE', '/api/sessions/open/archive')).json();
  assert.equal(del.session.archivedAt, undefined);
  assert.ok((await cards()).open, 'back on the board');
  assert.equal((await page()).archivedCount, 0);
});

test('all of Done at once: one call, the archive lists them latest first; restore brings them back', async () => {
  const c = await cards();
  for (const id of ['done-a', 'done-b', 'done-c']) assert.equal(c[id].column, 'done');
  assert.equal((await call('POST', '/api/board/archive', { ids: 'done-a' })).status, 400);
  const r = await (await call('POST', '/api/board/archive', { ids: ['done-a', 'done-b', 'done-c', 'quick-a', 'draft:x', 'nope'] })).json();
  assert.deepEqual(r.ids.sort(), ['done-a', 'done-b', 'done-c'], 'board cards only: no feed entry, draft or unknown id');
  assert.equal(r.archivedCount, 3);
  assert.ok(r.sessions.every((s) => typeof s.archivedAt === 'number'));
  const after = await cards();
  for (const id of ['done-a', 'done-b', 'done-c']) assert.equal(after[id], undefined, `${id} off the board`);
  assert.equal(JSON.parse(fs.readFileSync(path.join(srv.dataDir, 'quick-chat.json'), 'utf8')).archived?.['quick-a'], undefined, 'the feed entry untouched');
  const list = await (await get('/api/board/archive?limit=2')).json();
  assert.equal(list.archivedCount, 3);
  assert.equal(list.sessions.length, 2);
  assert.ok(list.nextCursor, 'a second page');
  assert.ok(list.sessions.every((s) => s.column === 'done' && typeof s.archivedAt === 'number'), 'in their column, marked');
  const rest = await (await get(`/api/board/archive?limit=2&before=${encodeURIComponent(list.nextCursor)}`)).json();
  assert.equal(rest.sessions.length, 1);
  assert.equal(rest.nextCursor, null);
  assert.equal((await get('/api/board/archive?before=bad')).status, 400);
  // Undo: all back in one call.
  const back = await (await call('POST', '/api/board/restore', { ids: ['done-a', 'done-b', 'done-c'] })).json();
  assert.deepEqual(back.ids.sort(), ['done-a', 'done-b', 'done-c']);
  assert.equal(back.archivedCount, 0);
  const again = await cards();
  for (const id of ['done-a', 'done-b', 'done-c']) assert.equal(again[id]?.column, 'done', `${id} back in Done`);
});

test('archiving a snoozed card ends the snooze; snoozing an archived card restores it', async () => {
  assert.equal(typeof (await cards()).snoozed.snoozedUntil, 'number');
  const put = await (await call('PUT', '/api/sessions/snoozed/archive')).json();
  assert.equal(put.session.snoozedUntil, undefined, 'archive ends the snooze');
  assert.equal(boardFile().snoozed.snoozed, undefined);
  const until = Math.round(now + 7200);
  const sn = await (await call('PUT', '/api/sessions/snoozed/snooze', { until })).json();
  assert.equal(sn.session.archivedAt, undefined, 'snooze restores the archived card');
  assert.equal(sn.session.snoozedUntil, until);
  await call('DELETE', '/api/sessions/snoozed/snooze');
});

test('a Chat-tab entry archived through /api/sessions stays in the feed, never on the board', async () => {
  const r = await (await call('PUT', '/api/sessions/quick-a/archive')).json();
  assert.equal(typeof r.item.archivedAt, 'number');
  assert.equal((await cards())['quick-a'], undefined);
  assert.equal((await page()).archivedCount, 0, 'not counted on the board');
  assert.ok(!(await (await get('/api/board/archive')).json()).sessions.some((s) => s.id === 'quick-a'));
  await call('DELETE', '/api/quick/quick-a/archive');
});

test('new activity brings an archived card back to the board', async () => {
  await call('PUT', '/api/sessions/done-a/archive');
  await call('PUT', '/api/sessions/done-b/archive');
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(path.join(srv.home, 'hermes', 'state.db'));
  const ts = Date.now() / 1000;
  db.prepare('INSERT INTO messages (session_id, role, content, timestamp) VALUES (?, ?, ?, ?)').run('done-a', 'assistant', 'Neue Antwort.', ts);
  db.prepare('UPDATE sessions SET last_activity_at = ?, message_count = message_count + 1 WHERE id = ?').run(ts, 'done-a');
  db.close();
  const deadline = Date.now() + 8000;
  let card;
  while (Date.now() < deadline) {
    card = (await cards())['done-a'];
    if (card) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  assert.ok(card, 'back on the board');
  assert.equal(card.archivedAt, undefined);
  assert.equal(boardFile().archived['done-a'], undefined);
  assert.equal(typeof boardFile().archived['done-b'].at, 'number', 'a card without activity stays archived');
  assert.equal((await page()).archivedCount, 1);
});
