// Snooze on the board and archive in the Chat tab (ADR 0026). Unit tests of src/snooze.mjs (clock and
// timers injected), then the real server: a snooze that fell due while it was down, PUT/DELETE, new
// activity bringing a card / feed entry back, the archive filter's field.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Board } from '../src/board.mjs';
import { QuickChats } from '../src/quick-chat.mjs';
import { MAX_SNOOZE_S, RETURNED_TTL_S, Snoozes, parseUntil, wakesOn } from '../src/snooze.mjs';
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

test('QuickChats: archive marks persist and go with the session', () => {
  const dir = tmpDir();
  try {
    const q = new QuickChats(dir);
    q.add('x', { createdAt: 1 });
    assert.equal(q.archive('nope'), null, 'only feed entries');
    q.archive('x', { msgId: 7, at: 100 });
    assert.deepEqual(new QuickChats(dir).archived('x'), { at: 100, msgId: 7 });
    assert.equal(q.unarchive('x'), true);
    assert.equal(q.archived('x'), null);
    q.archive('x', { msgId: 7 });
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
    ],
    data: {
      // card-due fell due while the backend was down; card-later waits for tomorrow.
      'board.json': { snoozed: { 'card-due': { until: Math.round(now - 120), at: Math.round(now - 7200), msgId: 0 }, 'card-later': { until: Math.round(now + 86400), at: Math.round(now - 60), msgId: 999 } } },
      'quick-chat.json': { sessions: { 'quick-a': { createdAt: now - 30, text: 'Wie spät ist es in Tokio?' } } },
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

test('PUT / DELETE /snooze: validates the time, sets snoozedUntil, ends it; Chat-tab sessions are refused', async () => {
  assert.equal((await call('PUT', '/api/sessions/card-open/snooze', { until: now - 10 })).status, 400);
  assert.equal((await call('PUT', '/api/sessions/nope/snooze', { until: now + 3600 })).status, 404);
  assert.equal((await call('PUT', '/api/sessions/quick-a/snooze', { until: now + 3600 })).status, 409);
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

test('new activity brings a snoozed card and an archived feed entry back early', async () => {
  await call('PUT', '/api/sessions/card-open/snooze', { until: Math.round(now + 86400) });
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(path.join(srv.home, 'hermes', 'state.db'));
  const ts = Date.now() / 1000;
  for (const id of ['card-open', 'quick-a']) {
    db.prepare('INSERT INTO messages (session_id, role, content, timestamp) VALUES (?, ?, ?, ?)').run(id, 'assistant', 'Neue Antwort.', ts);
    db.prepare('UPDATE sessions SET last_activity_at = ?, message_count = message_count + 1 WHERE id = ?').run(ts, id);
  }
  db.close();
  const deadline = Date.now() + 8000;
  let card;
  let item;
  while (Date.now() < deadline) {
    card = (await cards())['card-open'];
    item = (await (await get('/api/quick')).json()).items.find((x) => x.id === 'quick-a');
    if (card.snoozedUntil === undefined && item.archivedAt === undefined) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  assert.equal(card.snoozedUntil, undefined, 'snooze ended by the new reply');
  assert.equal(typeof card.returnedAt, 'number', 'and marked as back');
  assert.equal(item.archivedAt, undefined, 'archived entry back in the feed');
  const board = JSON.parse(fs.readFileSync(path.join(srv.dataDir, 'board.json'), 'utf8'));
  assert.equal(board.returned['card-open'].reason, 'activity');
  // The later card's snooze stored msgId 999: older messages never wake it.
  assert.equal(typeof (await cards())['card-later'].snoozedUntil, 'number');
});
