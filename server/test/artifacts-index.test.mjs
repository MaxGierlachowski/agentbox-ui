// The artifact index (src/artifacts.mjs, ADR 0044) on its own: detection, incremental build, restart,
// compacted / taken-back messages, deleted sessions, missing and refused files, search.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ArtifactIndex, artifactKind, extractPreviews, fold, mentionsOf, toolFiles } from '../src/artifacts.mjs';
import { createFileAccess } from '../src/file-access.mjs';
import { Store } from '../src/store.mjs';
import { fakeHermesSchema } from './helpers/server.mjs';

const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'agentbox-ui-artifacts-')));

test('detection: MEDIA, ::preview, links, mentions, desktop_preview and write_file', () => {
  const home = '/home/u';
  const row = {
    content: [
      'Here it is:',
      '::preview{file="/home/u/out/Report Page.html"}',
      'MEDIA:/home/u/out/chart.png',
      'See [the deck](/home/u/out/deck.pdf), the code in `/home/u/src/app.ts` and /home/u/notes/todo.md.',
      '```',
      '::preview{file="/home/u/out/example.html"}',
      '```',
    ].join('\n'),
    tool_calls: JSON.stringify([
      { id: 'a', function: { name: 'desktop_preview', arguments: JSON.stringify({ action: 'open', path: '/home/u/out/live.html' }) } },
      { id: 'b', function: { name: 'write_file', arguments: JSON.stringify({ path: '/home/u/src/util.py', content: 'x' }) } },
      { id: 'c', function: { name: 'desktop_preview', arguments: JSON.stringify({ action: 'close' }) } },
    ]),
  };
  const got = Object.fromEntries(mentionsOf(row, { home }).map((m) => [m.key, [m.via, m.delivered, m.explicit]]));
  assert.deepEqual(got, {
    '/home/u/out/chart.png': ['media', 1, 1],
    '/home/u/out/Report Page.html': ['preview', 1, 1],
    '/home/u/out/deck.pdf': ['link', 1, 0],
    '/home/u/src/app.ts': ['mention', 0, 0],
    '/home/u/notes/todo.md': ['mention', 0, 0],
    '/home/u/out/live.html': ['desktop_preview', 1, 0],
    '/home/u/src/util.py': ['write_file', 0, 0],
  });
  // The directive in a code block stays text; the real one leaves the text.
  const p = extractPreviews(row.content, { home });
  assert.deepEqual(p.paths, ['/home/u/out/Report Page.html']);
  assert.doesNotMatch(p.text, /Report Page/);
  assert.match(p.text, /example\.html/);
  assert.deepEqual(toolFiles('not json'), []);
  assert.equal(artifactKind('a.HTML'), 'html');
  assert.equal(artifactKind('b.xlsx'), 'table');
  assert.equal(artifactKind('c.ts'), 'other');
  assert.equal(fold('Übersicht ÄÖ'), 'ubersicht ao');
});

/** A world: a state.db, a home with files, an index over both. */
async function world() {
  const dir = tmp();
  const home = path.join(dir, 'home');
  const put = (rel, body = 'x') => { const f = path.join(home, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, body); return f; };
  const dbFile = path.join(dir, 'state.db');
  const db = await fakeHermesSchema(dbFile);
  let ts = 1000;
  const session = (id, extra = {}) => db.prepare('INSERT INTO sessions (id, source, title, started_at, last_activity_at, message_count, hidden, parent_session_id, profile_name) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)')
    .run(id, extra.source || 'cli', extra.title ?? id, ts, ts, extra.hidden ? 1 : 0, extra.parent ?? null, extra.profile ?? null);
  const msg = (sid, content, { role = 'assistant', toolCalls = null } = {}) => Number(db.prepare('INSERT INTO messages (session_id, role, content, tool_calls, timestamp) VALUES (?, ?, ?, ?, ?)')
    .run(sid, role, content, toolCalls, ++ts).lastInsertRowid);
  const store = new Store(dbFile);
  const files = createFileAccess({ roots: [home], home });
  const make = () => new ArtifactIndex({ file: path.join(dir, 'data', 'artifacts', 'default.db'), store, files, source: dbFile, home, budgetMs: 2, sweepMs: 0, log: () => {} });
  const index = make().open();
  return { dir, home, put, db, session, msg, store, files, index, make, done: async () => { await index.stop(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); } };
}

const names = (r) => r.items.map((i) => i.name);

test('builds incrementally, keeps one entry per file, follows compaction, deletion and the file system', async (t) => {
  const w = await world();
  t.after(w.done);
  const page = w.put('out/page.html', '<html><body><h1>Größenübersicht</h1><script>secretish()</script></body></html>');
  const png = w.put('out/chart.png', 'png');
  w.put('src/app.ts', 'export const x = 1');
  w.put('.ssh/notes.txt', 'nope');
  w.put('out/api-token.txt', 'nope');
  w.session('a', { title: 'Quarterly numbers' });
  w.session('b', { title: 'Second chat' });
  w.msg('a', 'make a page', { role: 'user' });
  const a1 = w.msg('a', `Done.\n\nMEDIA:${page}`);
  w.msg('a', `And the chart: MEDIA:${png}\nCode in \`${w.home}/src/app.ts\`, keys in ${w.home}/.ssh/notes.txt and ${w.home}/out/api-token.txt`);
  w.msg('b', `Uploaded: ${w.home}/out/upload.pdf`, { role: 'user' }); // user rows are no artifacts
  const b1 = w.msg('b', `Again: MEDIA:${page}`);
  await w.index.kick();
  assert.equal(w.index.status().state, 'ready');

  const all = w.index.query({ visible: ['a', 'b'] });
  assert.deepEqual(names(all), ['page.html', 'chart.png']);
  assert.deepEqual(all.counts, { all: 2, html: 1, image: 1 });
  const entry = all.items[0];
  assert.deepEqual(entry.chats.map((c) => [c.id, c.msgId, c.firstMsgId]), [['b', b1, b1], ['a', a1, a1]]);
  // "All files": the source file too; never the refused ones, never the user's upload.
  assert.deepEqual(names(w.index.query({ visible: ['a', 'b'], scope: 'all' })).sort(), ['app.ts', 'chart.png', 'page.html']);
  assert.equal(w.index.countFor('a'), 2);
  assert.equal(w.index.countFor('b'), 1);
  // One chat only.
  assert.deepEqual(names(w.index.query({ visible: ['a', 'b'], session: 'b' })), ['page.html']);
  // Not visible: not listed.
  assert.deepEqual(names(w.index.query({ visible: ['a'], session: 'b' })), []);

  // New messages are picked up by the watermark, not by scanning again.
  const rowsBefore = w.index.stats.rows;
  const pdf = w.put('out/deck.pdf', '%PDF');
  w.msg('a', `Deck: [deck](${pdf})`);
  await w.index.kick(['a']);
  assert.equal(w.index.stats.rows - rowsBefore, 1);
  assert.deepEqual(names(w.index.query({ visible: ['a', 'b'] })), ['deck.pdf', 'page.html', 'chart.png']);

  // Taken back (/undo) and compacted rows leave; coming back restores them.
  w.db.prepare('UPDATE messages SET active = 0 WHERE id = ?').run(b1);
  await w.index.kick(['b']);
  assert.deepEqual(names(w.index.query({ visible: ['a', 'b'], session: 'b' })), []);
  assert.equal(w.index.countFor('b'), 0);
  w.db.prepare('UPDATE messages SET active = 1, compacted = 1 WHERE id = ?').run(b1);
  await w.index.kick(['b']);
  assert.deepEqual(names(w.index.query({ visible: ['a', 'b'], session: 'b' })), []);

  // A file that is gone stays, marked missing.
  fs.rmSync(png);
  w.index.db.prepare('UPDATE files SET recheck = 1').run();
  await w.index.kick();
  const chart = w.index.query({ visible: ['a', 'b'] }).items.find((i) => i.name === 'chart.png');
  assert.equal(chart.status, 'missing');
  assert.equal(chart.size, null);

  // A deleted session takes its entries along (found on the full run).
  w.db.prepare("DELETE FROM messages WHERE session_id = 'a'").run();
  w.db.prepare("DELETE FROM sessions WHERE id = 'a'").run();
  w.index.full = true;
  await w.index.kick();
  assert.deepEqual(names(w.index.query({ visible: ['a', 'b'], scope: 'all' })), []);
  assert.equal(w.index.countFor('a'), 0);
});

test('a restart continues from the watermark; another state.db starts over', async (t) => {
  const w = await world();
  t.after(w.done);
  const f1 = w.put('out/one.html', '<p>one</p>');
  w.session('a');
  w.msg('a', `MEDIA:${f1}`);
  await w.index.kick();
  await w.index.stop();
  // Private like the inbox: the directory 0700, the database and its WAL 0600.
  if (process.platform !== 'win32') {
    assert.equal(fs.statSync(path.dirname(w.index.file)).mode & 0o777, 0o700);
    for (const f of [w.index.file, `${w.index.file}-wal`].filter((f) => fs.existsSync(f))) assert.equal(fs.statSync(f).mode & 0o777, 0o600, f);
  }

  const f2 = w.put('out/two.html', '<p>two</p>');
  w.msg('a', `MEDIA:${f2}`);
  const again = w.make().open();
  t.after(() => again.stop());
  assert.equal(again.status().state, 'ready');
  await again.kick();
  assert.equal(again.stats.rows, 1, 'only the new row is read');
  assert.deepEqual(names(again.query({ visible: ['a'] })), ['two.html', 'one.html']);
  await again.stop();

  const other = new ArtifactIndex({ file: again.file, store: w.store, files: w.files, source: '/elsewhere/state.db', home: w.home, sweepMs: 0, log: () => {} }).open();
  t.after(() => other.stop());
  assert.equal(other.status().state, 'building');
  await other.kick();
  assert.equal(other.stats.rows, 2);
});

test('search: name, path, content of text files, chat titles; partial words and umlauts', async (t) => {
  const w = await world();
  t.after(w.done);
  const page = w.put('out/umsatz-bericht.html', '<html><head><style>.x{}</style></head><body><p>Die Größenübersicht für März</p></body></html>');
  const csv = w.put('data/zahlen.csv', 'name,wert\nÄpfel,3\n');
  const img = w.put('pics/photo.png', 'png');
  w.session('a', { title: 'Strategie Workshop' });
  w.session('b', { title: 'Other' });
  w.msg('a', `MEDIA:${page}`);
  w.msg('b', `MEDIA:${csv}\nMEDIA:${img}`);
  await w.index.kick();
  const find = (q) => names(w.index.query({ visible: ['a', 'b'], q })).sort();
  assert.deepEqual(find('bericht'), ['umsatz-bericht.html']); // part of the name
  assert.deepEqual(find('größenüb'), ['umsatz-bericht.html']); // content, partial word
  assert.deepEqual(find('übersicht märz'), ['umsatz-bericht.html']); // several words
  assert.deepEqual(find('APFEL'), ['zahlen.csv']); // umlaut folded, case-insensitive
  assert.deepEqual(find('workshop'), ['umsatz-bericht.html']); // chat title
  assert.deepEqual(find('/pics/'), ['photo.png']); // path
  // Two characters. The dot keeps it from matching the random letters of the temp folder, which is part of every path.
  assert.deepEqual(find('o.'), ['photo.png']);
  assert.deepEqual(find('style'), []); // markup is not content
  assert.deepEqual(find('nothing-like-this'), []);
  // Paging with a cursor.
  const one = w.index.query({ visible: ['a', 'b'], limit: 1 });
  assert.equal(one.items.length, 1);
  const two = w.index.query({ visible: ['a', 'b'], limit: 5, cursor: one.nextCursor });
  assert.equal(two.items.length, 2);
  assert.ok(!two.items.some((i) => i.path === one.items[0].path));
  assert.equal(w.index.query({ visible: ['a', 'b'], kind: 'table' }).items[0].name, 'zahlen.csv');
});
