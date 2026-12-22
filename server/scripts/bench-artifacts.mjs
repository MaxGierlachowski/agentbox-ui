// Benchmark of the artifact index (ADR 0044) on a synthetic Hermes database of a heavy user's size:
// 49,000 sessions, 280,000 messages (about the share of assistant / tool / user rows and of file mentions seen
// in a real one), with a few thousand real files on disk. Measures the first build, the longest event-loop
// block while it runs, an incremental run, and query times. Nothing outside a temp directory is touched.
//
//   node server/scripts/bench-artifacts.mjs [--sessions 49000] [--messages 280000] [--keep]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import { ArtifactIndex } from '../src/artifacts.mjs';
import { createFileAccess } from '../src/file-access.mjs';
import { Store } from '../src/store.mjs';

const arg = (name, def) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? Number(process.argv[i + 1]) : def; };
const SESSIONS = arg('sessions', 49000);
const MESSAGES = arg('messages', 280000);
const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'agentbox-ui-bench-')));
const home = path.join(dir, 'home');
let seed = 42;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const WORDS = 'report summary quarter plan draft overview analysis notes chart table export page invoice roadmap review budget forecast design proposal'.split(' ');
const words = (n) => Array.from({ length: n }, () => pick(WORDS)).join(' ');

// Files: 3000 that exist (html with text, images, pdf, csv, md, code), the rest of the mentions point at missing ones.
const EXTS = ['html', 'html', 'png', 'png', 'pdf', 'csv', 'md', 'ts', 'py', 'json'];
const filePaths = [];
for (let i = 0; i < 3000; i++) {
  const ext = pick(EXTS);
  const f = path.join(home, 'out', `p${i % 50}`, `${pick(WORDS)}-${i}.${ext}`);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, ext === 'html' ? `<html><body><h1>${words(3)}</h1><p>${words(2000)}</p></body></html>` : ext === 'csv' ? `a,b\n${words(2)},1\n` : words(200));
  filePaths.push(f);
}
const missing = Array.from({ length: 3000 }, (_, i) => path.join(home, 'gone', `${pick(WORDS)}-${i}.${pick(EXTS)}`));
const anyFile = () => (rnd() < 0.7 ? pick(filePaths) : pick(missing));

const dbFile = path.join(dir, 'state.db');
const db = new DatabaseSync(dbFile);
db.exec(`PRAGMA journal_mode = WAL;
  CREATE TABLE sessions (id TEXT PRIMARY KEY, source TEXT, created_source TEXT, title TEXT, started_at REAL, ended_at REAL, end_reason TEXT, last_activity_at REAL,
    last_activity_description TEXT, message_count INTEGER DEFAULT 0, tool_call_count INTEGER DEFAULT 0, archived INTEGER DEFAULT 0, hidden INTEGER DEFAULT 0,
    parent_session_id TEXT, profile_name TEXT, model TEXT, model_config TEXT, cwd TEXT);
  CREATE TABLE messages (id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT, role TEXT, content TEXT, tool_calls TEXT, tool_name TEXT, tool_call_id TEXT,
    timestamp REAL, display_kind TEXT, display_metadata TEXT, active INTEGER DEFAULT 1, compacted INTEGER DEFAULT 0);
  CREATE INDEX idx_messages_session ON messages (session_id, timestamp);`);
const t0 = performance.now();
db.exec('BEGIN');
const insS = db.prepare("INSERT INTO sessions (id, source, title, started_at, last_activity_at, message_count, profile_name) VALUES (?, 'cli', ?, ?, ?, ?, 'default')");
const insM = db.prepare('INSERT INTO messages (session_id, role, content, tool_calls, tool_name, timestamp, active, compacted) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
const per = Math.max(1, Math.floor(MESSAGES / SESSIONS));
let ts = Date.now() / 1000 - 400 * 86400;
let made = 0;
for (let s = 0; s < SESSIONS; s++) {
  const id = `s${s}`;
  const n = s === SESSIONS - 1 ? MESSAGES - made : Math.min(per + Math.floor(rnd() * 3) - 1, MESSAGES - made);
  insS.run(id, `${words(3)} ${s}`, ts, ts, n);
  for (let i = 0; i < n; i++) {
    ts += 60;
    const r = rnd();
    const flags = [rnd() < 0.03 ? 0 : 1, rnd() < 0.08 ? 1 : 0];
    if (i === 0) { insM.run(id, 'user', words(12), null, null, ts, ...flags); continue; }
    if (r < 0.5) { insM.run(id, 'tool', `${words(40)} ${rnd() < 0.2 ? anyFile() : ''}`, null, 'terminal', ts, ...flags); continue; }
    const x = rnd();
    let content = words(60);
    let calls = null;
    if (x < 0.02) content += `\n\nMEDIA:${anyFile()}`;
    else if (x < 0.025) content += `\n\n::preview{file="${anyFile()}"}\n`;
    else if (x < 0.06) content += ` See \`${anyFile()}\` and ${anyFile()}.`;
    else if (x < 0.065) content += ` [the page](${anyFile()})`;
    if (rnd() < 0.035) calls = JSON.stringify([{ id: `c${i}`, function: { name: 'write_file', arguments: JSON.stringify({ path: anyFile(), content: words(300) }) } }]);
    insM.run(id, 'assistant', content, calls, null, ts, ...flags);
  }
  made += n;
}
db.exec('COMMIT');
db.close();
const mb = (fs.statSync(dbFile).size / 1048576).toFixed(0);
console.log(`synthetic state.db: ${SESSIONS} sessions, ${made} messages, ${mb} MB, made in ${Math.round(performance.now() - t0)} ms`);

const store = new Store(dbFile);
const files = createFileAccess({ roots: [home], home });
const index = new ArtifactIndex({ file: path.join(dir, 'data', 'artifacts', 'default.db'), store, files, source: dbFile, home, sweepMs: 0, log: () => {} }).open();
const loop = monitorEventLoopDelay({ resolution: 1 });
loop.enable();
const b0 = performance.now();
await index.kick();
const buildMs = performance.now() - b0;
loop.disable();
const st = index.status();
console.log(`first build: ${Math.round(buildMs)} ms (${index.stats.rows} assistant rows, ${index.fileCount()} files listed, ${index.stats.slices} slices)`);
console.log(`event loop while building: max delay ${(loop.max / 1e6).toFixed(1)} ms, p99 ${(loop.percentile(99) / 1e6).toFixed(1)} ms; longest slice ${index.stats.longestSliceMs.toFixed(1)} ms; state ${st.state}`);

const visible = index.sessions().map((s) => s.id);
// Cold: the cache emptied before every run (a change in the index, a new search). Cached: paging, kinds.
const time = (label, fn, runs = 20) => {
  fn();
  const cold = [];
  const warm = [];
  for (let i = 0; i < runs; i++) {
    index.bump();
    let a = performance.now(); fn(); cold.push(performance.now() - a);
    a = performance.now(); fn(); warm.push(performance.now() - a);
  }
  const med = (ms) => ms.sort((x, y) => x - y)[Math.floor(runs / 2)].toFixed(1);
  console.log(`query ${label}: cold median ${med(cold)} ms, max ${cold.at(-1).toFixed(1)} ms · cached median ${med(warm)} ms`);
};
console.log(`sessions with artifacts: ${visible.length}`);
time('first page (all chats)', () => index.query({ visible }));
time('all files', () => index.query({ visible, scope: 'all' }));
time('kind html', () => index.query({ visible, kind: 'html' }));
time('search "forecast"', () => index.query({ visible, q: 'forecast' }));
time('search "rep" (partial)', () => index.query({ visible, q: 'rep' }));
time('one chat', () => index.query({ visible, session: visible[Math.floor(visible.length / 2)] }));
const page2 = index.query({ visible }).nextCursor;
time('second page', () => index.query({ visible, cursor: page2 }));

// Incremental: 200 new replies with files.
const w = new DatabaseSync(dbFile);
w.exec('BEGIN');
for (let i = 0; i < 200; i++) w.prepare("INSERT INTO messages (session_id, role, content, timestamp) VALUES (?, 'assistant', ?, ?)").run(`s${i}`, `MEDIA:${pick(filePaths)}`, (ts += 60));
w.exec('COMMIT');
w.close();
const i0 = performance.now();
await index.kick(Array.from({ length: 200 }, (_, i) => `s${i}`));
console.log(`incremental run (200 new replies in 200 chats): ${Math.round(performance.now() - i0)} ms`);
const f0 = performance.now();
index.full = true;
await index.kick();
console.log(`full recheck (liveness, deleted chats, due files): ${Math.round(performance.now() - f0)} ms, longest slice so far ${index.stats.longestSliceMs.toFixed(1)} ms`);
console.log(`index size: ${(fs.statSync(index.file).size / 1048576).toFixed(1)} MB`);
await index.stop();
if (!process.argv.includes('--keep')) fs.rmSync(dir, { recursive: true, force: true });
else console.log(`kept: ${dir}`);
