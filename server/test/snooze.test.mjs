// Snooze on the board and archive in the Chat tab (ADR 0026), snooze in the Chat tab (ADR 0027). Unit tests
// of src/snooze.mjs (clock and timers injected), then the real server: a snooze that fell due while it was
// down, PUT/DELETE, new activity bringing a card / feed entry back, the archive filter's field, archive and
// snooze of one feed entry, board and feed kept apart.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Board } from '../src/board.mjs';
import { QuickChats } from '../src/quick-chat.mjs';
import { MAX_SNOOZE_S, RETURNED_TTL_S, Snoozes, parseUntil, wakesOn } from '../src/snooze.mjs';
import { Archives } from '../src/archive.mjs';
import { startServer } from './helpers/server.mjs';

const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'hk-snooze-'));

/** A clock and setTimeout the test moves by hand. */
function fakeTime(start = 1_000_000) {
  let now = start;
  const timers = new Map();
  let next = 1;
  return {
    now: () => now,
    timers: {
      setTimeout: (fn, ms) => { const id = next++; timers.set(id, { fn, at: now + ms / 1000 }); return id; },
      clearTimeout: (id) => { timers.delete(id); },
    },
    pending: () => timers.size,
    /** Moves the clock and runs the timers that fall due on the way. */
    advance(s) {
      const end = now + s;
      for (;;) {
        const due = [...timers.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        timers.delete(due[0]);
        now = Math.max(now, due[1].at);
        due[1].fn();
      }
      now = end;
    },
  };
}

test('wakesOn: a new message once the turn is over, or something that needs the user', () => {
  const mark = { msgId: 10 };
  assert.equal(wakesOn(mark, { lastMsgId: 10, running: false, needsYou: false }), false, 'nothing new');
  assert.equal(wakesOn(mark, { lastMsgId: 12, running: true, needsYou: false }), false, 'still working: wait for the answer');
  assert.equal(wakesOn(mark, { lastMsgId: 12, running: false, needsYou: false }), true, 'answer is there');
  assert.equal(wakesOn(mark, { lastMsgId: 10, running: true, needsYou: true }), true, 'approval / question / permission');
  assert.equal(wakesOn(null, { lastMsgId: 99, running: false, needsYou: true }), false, 'not snoozed');
});

test('parseUntil: in the future, at most a year ahead, a number', () => {
  const now = 1000;
  assert.equal(parseUntil(1500.4, now), 1500);
  assert.throws(() => parseUntil(999, now), /past/);
  assert.throws(() => parseUntil(now + MAX_SNOOZE_S + 10, now), /year/);
  assert.throws(() => parseUntil('soon', now), /unix time/);
});

test('Snoozes: wakes at its time through the timer, marks the card as back, persists in board.json', () => {
  const dir = tmpDir();
  try {
    const clock = fakeTime();
    const s = new Snoozes(new Board(dir), clock);
    const woke = [];
    s.on('wake', (e) => woke.push(e));
    s.snooze('a', clock.now() + 3600, { msgId: 5 });
    s.snooze('b', clock.now() + 7200);
    assert.equal(clock.pending(), 1, 'one timer, for the next due snooze');
    assert.deepEqual(new Board(dir).data.snoozed.a, { until: clock.now() + 3600, at: clock.now(), msgId: 5 }, 'saved');
    clock.advance(3599);
    assert.deepEqual(woke, []);
    clock.advance(1);
    assert.deepEqual(woke, [{ id: 'a', until: 1_003_600, reason: 'time' }]);
    assert.equal(s.get('a'), null);
    assert.equal(s.returned('a').reason, 'time');
    assert.ok(s.get('b'), 'the later one still waits');
    assert.equal(clock.pending(), 1, 're-armed for b');
    clock.advance(3600);
    assert.deepEqual(woke.map((w) => w.id), ['a', 'b']);
    assert.equal(clock.pending(), 0);
    assert.ok(new Board(dir).data.returned.b, 'back mark saved');
    // Opening the card (DELETE) drops the mark; a hand-ended snooze is no wake-up.
    s.clear('a');
    assert.equal(s.returned('a'), null);
    s.snooze('c', clock.now() + 60);
    s.clear('c');
    clock.advance(120);
    assert.deepEqual(woke.map((w) => w.id), ['a', 'b']);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('Snoozes: after a restart, what fell due meanwhile wakes at start; the rest keeps waiting', () => {
  const dir = tmpDir();
  try {
    const clock = fakeTime();
    const before = new Snoozes(new Board(dir), clock);
    before.snooze('due', clock.now() + 600);
    before.snooze('later', clock.now() + 86400);
    before.stop(); // the backend goes down
    clock.advance(3600); // and comes back an hour later
    const after = new Snoozes(new Board(dir), clock);
    const woke = [];
    after.on('wake', (e) => woke.push(e.id));
    assert.deepEqual(after.start(), ['due']);
    assert.deepEqual(woke, ['due']);
    assert.ok(after.get('later'));
    clock.advance(86400);
    assert.deepEqual(woke, ['due', 'later'], 'the timer of the new process wakes the other one');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('Snoozes: long waits re-arm the timer in steps; old back marks are dropped at load', () => {
  const dir = tmpDir();
  try {
    const clock = fakeTime();
    const s = new Snoozes(new Board(dir), clock);
    const woke = [];
    s.on('wake', (e) => woke.push(e.id));
    s.snooze('far', clock.now() + 40 * 86400); // beyond setTimeout's 24.8 days
    clock.advance(40 * 86400 - 1);
    assert.deepEqual(woke, []);
    clock.advance(1);
    assert.deepEqual(woke, ['far']);
    s.stop();
    clock.advance(RETURNED_TTL_S + 1);
    const again = new Snoozes(new Board(dir), clock);
    assert.equal(again.returned('far'), null, 'expired back mark');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('Snoozes over board and Chat tab: one timer, each snooze in its own file, both wake after a restart', () => {
  const dir = tmpDir();
  try {
    const clock = fakeTime();
    const quick = new QuickChats(dir);
    quick.add('q1', { createdAt: 1 });
    const route = { storeOf: (id) => (quick.has(id) ? quick : board) };
    let board = new Board(dir);
    const s = new Snoozes([board, quick], { ...route, ...clock });
    s.snooze('card', clock.now() + 7200, { msgId: 3 });
    s.snooze('q1', clock.now() + 3600, { msgId: 4 });
    assert.equal(clock.pending(), 1, 'one timer for both');
    assert.ok(new Board(dir).data.snoozed.card && !new Board(dir).data.snoozed.q1, 'the card in board.json');
    assert.ok(new QuickChats(dir).data.snoozed.q1 && !new QuickChats(dir).data.snoozed.card, 'the feed entry in quick-chat.json');
    assert.deepEqual(s.ids(quick), ['q1']);
    assert.deepEqual(s.ids(board), ['card']);
    s.stop();
    clock.advance(10_000); // down past both times
    board = new Board(dir);
    const q2 = new QuickChats(dir);
    const after = new Snoozes([board, q2], { storeOf: (id) => (q2.has(id) ? q2 : board), ...clock });
    const woke = [];
    after.on('wake', (e) => woke.push(e.id));
    assert.deepEqual(after.start().sort(), ['card', 'q1']);
    assert.deepEqual(woke.sort(), ['card', 'q1']);
    assert.equal(new QuickChats(dir).data.returned.q1.reason, 'time', 'back mark in quick-chat.json');
    assert.equal(after.returned('q1').reason, 'time');
    // Removing the feed entry takes its marks along.
    q2.remove('q1');
    assert.equal(new QuickChats(dir).data.returned.q1, undefined);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('Archives over board and Chat tab: marks persist in their own file and go with the feed entry', () => {
  const dir = tmpDir();
  try {
    const q = new QuickChats(dir);
    const b = new Board(dir);
    q.add('x', { createdAt: 1 });
    const a = new Archives([b, q], { storeOf: (id) => (q.has(id) ? q : b) });
    a.archive('x', { msgId: 7, at: 100 });
    a.archive('card', { msgId: 3, at: 200 });
    assert.deepEqual(new QuickChats(dir).data.archived.x, { at: 100, msgId: 7 });
    assert.deepEqual(new Board(dir).data.archived.card, { at: 200, msgId: 3 }, 'a card in board.json');
    assert.equal(new QuickChats(dir).data.archived.card, undefined);
    assert.equal(a.unarchive('x'), true);
    assert.equal(a.get('x'), null);
    assert.equal(a.unarchive('x'), false);
    a.archive('x', { msgId: 7 });
    q.remove('x');
    assert.equal(new QuickChats(dir).data.archived.x, undefined);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ---------- through the real server ----------
const TOKEN = 'test-token-snooze';
const auth = { authorization: `Bearer ${TOKEN}` };
let srv;
const now = Date.now() / 1000;

test.before(async () => {
  srv = await startServer({ AGENTBOX_UI_TOKEN: TOKEN }, {
    sessions: [
      { id: 'card-due', title: 'Rechnung prüfen', messages: [{ role: 'user', content: 'Prüfe die Rechnung' }, { role: 'assistant', content: 'Erledigt.' }] },
      { id: 'card-later', title: 'Release planen', messages: [{ role: 'user', content: 'Plane das Release' }, { role: 'assistant', content: 'Mache ich.' }] },
      { id: 'card-open', title: 'Logs lesen', messages: [{ role: 'user', content: 'Lies die Logs' }, { role: 'assistant', content: 'Sieht gut aus.' }] },
      { id: 'quick-a', title: 'Zeit in Tokio', messages: [{ role: 'user', content: 'Wie spät ist es in Tokio?' }, { role: 'assistant', content: '21:04.' }] },
      { id: 'quick-b', title: 'PLZ-Regex', messages: [{ role: 'user', content: 'Regex für eine PLZ?' }, { role: 'assistant', content: '^\\d{5}$' }] },
      { id: 'quick-due', title: 'Geschenk für Anna', messages: [{ role: 'user', content: 'Was wünscht sich Anna?' }, { role: 'assistant', content: 'Ein Kaffeeset.' }] },
      { id: 'quick-old', title: 'Alte Frage', messages: [{ role: 'user', content: 'Alte Frage' }, { role: 'assistant', content: 'Alte Antwort.' }] },
    ],
    data: {
      // card-due fell due while the backend was down; card-later waits for tomorrow.
      'board.json': { snoozed: { 'card-due': { until: Math.round(now - 120), at: Math.round(now - 7200), msgId: 0 }, 'card-later': { until: Math.round(now + 86400), at: Math.round(now - 60), msgId: 999 } } },
      // quick-due fell due while the backend was down; quick-old is the oldest entry, snoozed until tomorrow.
      'quick-chat.json': {
        sessions: { 'quick-a': { createdAt: now - 30, text: 'Wie spät ist es in Tokio?' }, 'quick-b': { createdAt: now - 20, text: 'Regex für eine PLZ?' }, 'quick-due': { createdAt: now - 3 * 86400, text: 'Was wünscht sich Anna?' }, 'quick-old': { createdAt: now - 9 * 86400, text: 'Alte Frage' } },
        snoozed: { 'quick-due': { until: Math.round(now - 60), at: Math.round(now - 7200), msgId: 0 }, 'quick-old': { until: Math.round(now + 86400), at: Math.round(now - 60), msgId: 999 } },
      },
    },
  });
});
test.after(async () => { await srv?.stop(); });

const get = (u) => fetch(`${srv.base}${u}`, { headers: auth });
const call = (method, u, json) => fetch(`${srv.base}${u}`, { method, headers: { ...auth, 'content-type': 'application/json' }, ...(json ? { body: JSON.stringify(json) } : {}) });
const cards = async () => Object.fromEntries((await (await get('/api/sessions?limit=50')).json()).sessions.map((s) => [s.id, s]));

test('restart: a snooze that fell due while the backend was down is over, with an inbox entry', async () => {
  const c = await cards();
  assert.equal(c['card-due'].snoozedUntil, undefined);
  assert.equal(typeof c['card-due'].returnedAt, 'number', 'marked as back');
  assert.equal(typeof c['card-later'].snoozedUntil, 'number', 'still snoozed, and on the first page so the filter can count it');
  const inbox = await (await get('/api/inbox')).json();
  const entry = inbox.items.find((x) => x.kind === 'snooze' && x.sessionId === 'card-due');
  assert.ok(entry, 'inbox entry for the card that came back');
  assert.equal(entry.title, 'Rechnung prüfen');
});

test('restart: a feed entry whose snooze fell due is back in the feed, with an inbox entry for the Chat tab', async () => {
  const feed = await (await get('/api/quick')).json();
  const item = feed.items.find((x) => x.id === 'quick-due');
  assert.equal(item.snoozedUntil, undefined);
  assert.equal(typeof item.returnedAt, 'number', 'marked as back');
  const inbox = await (await get('/api/inbox')).json();
  const entry = inbox.items.find((x) => x.kind === 'snooze' && x.sessionId === 'quick-due');
  assert.ok(entry, 'inbox entry');
  assert.match(entry.text, /Chat/, 'says it is back in the Chat tab, not on the board');
  const q = JSON.parse(fs.readFileSync(path.join(srv.dataDir, 'quick-chat.json'), 'utf8'));
  assert.equal(q.returned['quick-due'].reason, 'time');
  const board = JSON.parse(fs.readFileSync(path.join(srv.dataDir, 'board.json'), 'utf8'));
  assert.equal(board.returned['quick-due'], undefined, 'not in board.json');
});

test('feed and board stay apart: snoozed and returned feed entries are never board cards', async () => {
  const c = await cards();
  for (const id of ['quick-a', 'quick-b', 'quick-due', 'quick-old']) assert.equal(c[id], undefined, `${id} not on the board`);
  // The oldest entry is snoozed: it comes with the first page however small, so the filter counts it.
  const first = await (await get('/api/quick?limit=1')).json();
  const ids = first.items.map((x) => x.id);
  assert.ok(ids.includes('quick-old'), 'snoozed entry on the first page');
  assert.ok(ids.includes('quick-due'), 'returned entry on the first page');
  assert.equal(typeof first.items.find((x) => x.id === 'quick-old').snoozedUntil, 'number');
  const feed = await (await get('/api/quick')).json();
  for (const id of ['card-due', 'card-later', 'card-open']) assert.ok(!feed.items.some((x) => x.id === id), `${id} not in the feed`);
});

test('PUT / DELETE /snooze: validates the time, sets snoozedUntil, ends it', async () => {
  assert.equal((await call('PUT', '/api/sessions/card-open/snooze', { until: now - 10 })).status, 400);
  assert.equal((await call('PUT', '/api/sessions/nope/snooze', { until: now + 3600 })).status, 404);
  assert.equal((await call('PUT', '/api/quick/card-open/snooze', { until: now + 3600 })).status, 404, 'a board chat is not in the feed');
  const until = Math.round(now + 3 * 3600);
  const put = await (await call('PUT', '/api/sessions/card-open/snooze', { until })).json();
  assert.equal(put.session.snoozedUntil, until);
  assert.equal((await cards())['card-open'].snoozedUntil, until);
  const del = await (await call('DELETE', '/api/sessions/card-open/snooze')).json();
  assert.equal(del.session.snoozedUntil, undefined);
  assert.equal(del.session.returnedAt, undefined, 'unsnoozed by hand: not "back"');
  // DELETE also clears the "back" mark (the app does it when the card is opened).
  const opened = await (await call('DELETE', '/api/sessions/card-due/snooze')).json();
  assert.equal(opened.session.returnedAt, undefined);
});

test('archive: PUT marks the feed entry, DELETE restores it; only feed entries', async () => {
  assert.equal((await call('PUT', '/api/quick/card-open/archive')).status, 404, 'a board chat is not in the feed');
  const a = await (await call('PUT', '/api/quick/quick-a/archive')).json();
  assert.equal(typeof a.item.archivedAt, 'number');
  const feed = await (await get('/api/quick')).json();
  assert.equal(typeof feed.items.find((x) => x.id === 'quick-a').archivedAt, 'number', 'the feed carries the mark; the app filters');
  const r = await (await call('DELETE', '/api/quick/quick-a/archive')).json();
  assert.equal(r.item.archivedAt, undefined);
  // Archived again for the activity test below.
  await call('PUT', '/api/quick/quick-a/archive');
});

test('Chat-tab snooze: PUT / DELETE on /api/quick and /api/sessions, archive and snooze exclude each other', async () => {
  const until = Math.round(now + 5 * 3600);
  const put = await (await call('PUT', '/api/quick/quick-b/snooze', { until })).json();
  assert.equal(put.item.snoozedUntil, until, 'the feed entry carries the time');
  assert.equal(put.session.snoozedUntil, until);
  assert.equal((await (await get('/api/quick')).json()).items.find((x) => x.id === 'quick-b').snoozedUntil, until);
  assert.equal((await cards())['quick-b'], undefined, 'still not a board card');
  // Archiving ends the snooze.
  const arch = await (await call('PUT', '/api/quick/quick-b/archive')).json();
  assert.equal(typeof arch.item.archivedAt, 'number');
  assert.equal(arch.item.snoozedUntil, undefined, 'archive ends the snooze');
  assert.equal(JSON.parse(fs.readFileSync(path.join(srv.dataDir, 'quick-chat.json'), 'utf8')).snoozed['quick-b'], undefined);
  // Snoozing an archived entry restores it (the same through /api/sessions).
  const again = await (await call('PUT', '/api/sessions/quick-b/snooze', { until })).json();
  assert.equal(again.item.archivedAt, undefined, 'snooze restores the archived entry');
  assert.equal(again.item.snoozedUntil, until);
  // DELETE wakes it (and drops a "back" mark: opening the thread).
  const del = await (await call('DELETE', '/api/quick/quick-b/snooze')).json();
  assert.equal(del.item.snoozedUntil, undefined);
  assert.equal(del.item.returnedAt, undefined, 'woken by hand: not "back"');
  const opened = await (await call('DELETE', '/api/quick/quick-due/snooze')).json();
  assert.equal(opened.item.returnedAt, undefined, 'opened: the mark is gone');
  // Snoozed again for the activity test below.
  await call('PUT', '/api/quick/quick-b/snooze', { until: Math.round(now + 86400) });
});

test('new activity brings a snoozed card and an archived feed entry back early', async () => {
  await call('PUT', '/api/sessions/card-open/snooze', { until: Math.round(now + 86400) });
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(path.join(srv.home, 'hermes', 'state.db'));
  const ts = Date.now() / 1000;
  for (const id of ['card-open', 'quick-a', 'quick-b']) {
    db.prepare('INSERT INTO messages (session_id, role, content, timestamp) VALUES (?, ?, ?, ?)').run(id, 'assistant', 'Neue Antwort.', ts);
    db.prepare('UPDATE sessions SET last_activity_at = ?, message_count = message_count + 1 WHERE id = ?').run(ts, id);
  }
  db.close();
  const deadline = Date.now() + 8000;
  let card;
  let item;
  let snoozed;
  while (Date.now() < deadline) {
    card = (await cards())['card-open'];
    const items = (await (await get('/api/quick')).json()).items;
    item = items.find((x) => x.id === 'quick-a');
    snoozed = items.find((x) => x.id === 'quick-b');
    if (card.snoozedUntil === undefined && item.archivedAt === undefined && snoozed.snoozedUntil === undefined) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  assert.equal(snoozed.snoozedUntil, undefined, 'snoozed feed entry woken by the new reply');
  assert.equal(typeof snoozed.returnedAt, 'number', 'and marked as back');
  assert.equal(JSON.parse(fs.readFileSync(path.join(srv.dataDir, 'quick-chat.json'), 'utf8')).returned['quick-b'].reason, 'activity');
  assert.equal((await cards())['quick-b'], undefined, 'back in the feed, not on the board');
  assert.equal(card.snoozedUntil, undefined, 'snooze ended by the new reply');
  assert.equal(typeof card.returnedAt, 'number', 'and marked as back');
  assert.equal(item.archivedAt, undefined, 'archived entry back in the feed');
  const board = JSON.parse(fs.readFileSync(path.join(srv.dataDir, 'board.json'), 'utf8'));
  assert.equal(board.returned['card-open'].reason, 'activity');
  // The later card's snooze stored msgId 999: older messages never wake it.
  assert.equal(typeof (await cards())['card-later'].snoozedUntil, 'number');
  assert.equal(typeof (await (await get('/api/quick')).json()).items.find((x) => x.id === 'quick-old').snoozedUntil, 'number');
});
