// Artifacts (ADR 0044): the files an assistant delivered in a chat, across every chat, searchable.
//
// What counts (mentionsOf):
//   delivered  MEDIA:<path> tags and ::preview{file="…"} directives in assistant replies, files opened with
//              Hermes' desktop_preview tool (action open), and Markdown links / file:// URLs in a reply to a
//              file that is not source code (shared/file-refs.ts)
//   all files  every other local path a reply names (prose, inline code) and files written with write_file
// User uploads are no artifacts (user rows are never read), nor are paths in tool output.
//
// The index lives in the UI's own data directory (<data>/artifacts/<profile>.db, node:sqlite); Hermes'
// state.db is only read. It is built by message id: the first build walks every assistant row in slices that
// yield to the event loop after `budgetMs`, later runs read only rows after the watermark. Rows are indexed
// live or not (compacted, taken back); a flip of that flag, a deleted session or a file that came or went is
// caught by rechecking the sessions the poll reports and by a slow sweep over everything.
//
// Files are judged by src/file-access.mjs (check): `ok` and `missing` files are listed, `refused` ones never.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { performance } from 'node:perf_hooks';
import { extractMediaTags } from './media-tags.mjs';
import { callsOf } from './tool-calls.mjs';
import { extOf, fileKey, findFileRefs, previewKind } from '../../shared/file-refs.ts';

// ---------- detection ----------

/** The kinds the UI filters by, in its order. */
export const KINDS = ['image', 'html', 'pdf', 'document', 'table', 'media', 'other'];
const EXT_KIND = {};
for (const [kind, exts] of [
  ['image', 'png jpg jpeg gif webp avif svg bmp tif tiff heic'],
  ['html', 'html htm xhtml'],
  ['pdf', 'pdf'],
  ['document', 'md markdown mdx txt rtf doc docx odt pages pptx ppt odp epub tex'],
  ['table', 'csv tsv xlsx xls ods numbers'],
  ['media', 'mp3 m4a wav ogg opus flac aac mp4 webm mov mkv avi m4v'],
]) for (const e of exts.split(' ')) EXT_KIND[e] = kind;

/** A file's artifact kind, from its name. */
export const artifactKind = (name) => EXT_KIND[extOf(name)] || 'other';

// ::preview{file="/path"} on a line of its own (outside fenced code): a file the reply shows.
const PREVIEW_LINE = /^[ \t]*::preview\{([^}\n]*)\}[ \t]*$/gm;
const ATTR = /([\w-]+)\s*=\s*"([^"\n]*)"/g;
const FENCE = /^ {0,3}(```|~~~)[^\n]*\n[\s\S]*?(?:\n {0,3}\1[^\n]*(?=\n|$)|$)/gm;

const expandHome = (key, home) => (key.startsWith('~/') ? path.join(home, key.slice(2)) : key);

/**
 * Pulls `::preview{file="…"}` directives out of a reply (Hermes' desktop app shows the file there).
 * @returns {{ text: string, paths: string[] }} the text without them, unique expanded paths in order.
 */
export function extractPreviews(text, { home = os.homedir() } = {}) {
  const src = String(text ?? '');
  if (!src.includes('::preview{')) return { text: src, paths: [] };
  const fences = [...src.matchAll(FENCE)].map((m) => [m.index, m.index + m[0].length]);
  const paths = [];
  let out = '';
  let at = 0;
  for (const m of src.matchAll(PREVIEW_LINE)) {
    if (fences.some(([s, e]) => m.index >= s && m.index < e)) continue;
    const attrs = Object.fromEntries([...m[1].matchAll(ATTR)].map((a) => [a[1].toLowerCase(), a[2]]));
    const key = fileKey(attrs.file || attrs.path || attrs.src || '');
    if (!key) continue;
    const p = expandHome(key, home);
    if (!paths.includes(p)) paths.push(p);
    out += src.slice(at, m.index);
    at = m.index + m[0].length;
  }
  if (!paths.length) return { text: src, paths };
  return { text: (out + src.slice(at)).replace(/\n{3,}/g, '\n\n').trim(), paths };
}

/** MEDIA tags and ::preview directives of a reply: the files it hands over, and the text without them. */
export function deliveredFiles(text, { home = os.homedir() } = {}) {
  const media = extractMediaTags(text, { home });
  const prev = extractPreviews(media.text, { home });
  return { text: prev.text, media: media.paths, previews: prev.paths.filter((p) => !media.paths.includes(p)) };
}

/** Files an assistant row's tool calls open (desktop_preview, action open) or write (write_file). */
export function toolFiles(toolCallsJson) {
  if (!toolCallsJson) return [];
  const out = [];
  for (const list of callsOf(toolCallsJson).values()) {
    for (const { name, args } of list) {
      if (name === 'desktop_preview') {
        if (args.action && args.action !== 'open') continue;
        const k = fileKey(String(args.path || args.file || args.target || args.url || ''));
        if (k) out.push({ key: k, via: 'desktop_preview' });
      } else if (name === 'write_file') {
        const k = fileKey(String(args.path || args.file_path || ''));
        if (k) out.push({ key: k, via: 'write_file' });
      }
    }
  }
  return out;
}

/**
 * Every file one assistant row names: { key (as the chat's file endpoint knows it), via, delivered, explicit }.
 * `explicit`: attached by the reply itself (MEDIA, ::preview), so allowed outside the file roots (file-access.mjs).
 */
export function mentionsOf(row, { home = os.homedir() } = {}) {
  const out = new Map();
  const add = (key, via, delivered, explicit) => {
    const cur = out.get(key);
    if (!cur || delivered > cur.delivered || (delivered === cur.delivered && explicit > cur.explicit)) out.set(key, { key, via, delivered, explicit });
  };
  if (row.content) {
    const d = deliveredFiles(row.content, { home });
    for (const p of d.media) add(p, 'media', 1, 1);
    for (const p of d.previews) add(p, 'preview', 1, 1);
    for (const r of findFileRefs(d.text)) {
      const linked = (r.via === 'link' || r.via === 'url') && artifactKind(r.key) !== 'other';
      add(r.key, linked ? r.via : 'mention', linked ? 1 : 0, 0);
    }
  }
  for (const f of toolFiles(row.tool_calls)) add(f.key, f.via, f.via === 'desktop_preview' ? 1 : 0, 0);
  return [...out.values()];
}

/** Lower case, without diacritics (ü → u): what search compares. */
export const fold = (s) => String(s ?? '').normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase();

const HTML_DROP = /<(script|style|noscript|template)\b[\s\S]*?<\/\1\s*>/gi;
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
/** Searchable text of a text file: the first `max` bytes, HTML and SVG without markup; '' for binary content. */
export function searchText(file, name, max) {
  let buf;
  try {
    const fd = fs.openSync(file, 'r');
    try {
      buf = Buffer.alloc(max);
      buf = buf.subarray(0, fs.readSync(fd, buf, 0, max, 0));
    } finally { fs.closeSync(fd); }
  } catch { return ''; }
  if (buf.subarray(0, 8192).includes(0)) return '';
  let text = buf.toString('utf8').replace(/\uFFFD$/, '');
  if (['html', 'htm', 'xhtml', 'svg', 'xml'].includes(extOf(name))) {
    text = text.replace(HTML_DROP, ' ').replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]*>/g, ' ')
      .replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(parseInt(e.slice(1).replace(/^x/i, ''), /^#x/i.test(e) ? 16 : 10) || 32) : ENTITIES[e.toLowerCase()] ?? m));
  }
  return text.replace(/\s+/g, ' ').trim().normalize('NFC');
}
const TEXT_EXTS = new Set(['html', 'htm', 'xhtml', 'svg']);
const hasText = (name) => TEXT_EXTS.has(extOf(name)) || ['text', 'markdown', 'csv'].includes(previewKind(name));

// ---------- the index ----------

const SCHEMA = 1;
const SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT);
  CREATE TABLE IF NOT EXISTS mentions (
    msg_id INTEGER NOT NULL, path TEXT NOT NULL, session_id TEXT NOT NULL, key TEXT NOT NULL, via TEXT NOT NULL,
    delivered INTEGER NOT NULL, explicit INTEGER NOT NULL, ts REAL, live INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY (msg_id, path)) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS mentions_path ON mentions (path, session_id);
  CREATE INDEX IF NOT EXISTS mentions_session ON mentions (session_id, msg_id);
  CREATE TABLE IF NOT EXISTS files (
    id INTEGER PRIMARY KEY, path TEXT NOT NULL UNIQUE, name TEXT NOT NULL, kind TEXT NOT NULL, fold TEXT NOT NULL,
    explicit INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'pending', recheck INTEGER NOT NULL DEFAULT 0,
    size INTEGER, mtime REAL, mime TEXT, text_mtime REAL, checked REAL);
  CREATE INDEX IF NOT EXISTS files_due ON files (status, recheck);
  CREATE INDEX IF NOT EXISTS files_checked ON files (checked);
  CREATE VIRTUAL TABLE IF NOT EXISTS files_fts USING fts5 (name, path, body, tokenize = 'trigram remove_diacritics 1');
  CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY, title TEXT, first_prompt TEXT, fold TEXT, source TEXT, archived INTEGER, hidden INTEGER,
    parent TEXT, profile TEXT, cwd TEXT, started REAL, stale INTEGER NOT NULL DEFAULT 1) WITHOUT ROWID;`;

const now = () => Date.now() / 1000;

export class ArtifactIndex extends EventEmitter {
  /**
   * @param {object} o
   * @param {string} o.file          the index database
   * @param {import('./store.mjs').Store} o.store   Hermes' state.db (read-only)
   * @param {ReturnType<import('./file-access.mjs').createFileAccess>} o.files
   * @param {string} [o.source]      identity of the state.db (its path): another one starts the index again
   * @param {number} [o.budgetMs]    work per slice before yielding to the event loop
   * @param {number} [o.textBytes]   how much of a text file search reads
   * @param {number} [o.sweepMs]     interval of the full recheck (0: never)
   */
  constructor({ file, store, files, source = '', home = os.homedir(), budgetMs = 8, textBytes = 64 * 1024, sweepMs = 120_000, recheckAfterS = 600, log = (m) => console.log(m) }) {
    super();
    Object.assign(this, { file, store, files, source, home, budgetMs, textBytes, sweepMs, recheckAfterS, log });
    this.db = null;
    this.mark = 0;
    this.state = 'off';
    this.pending = new Set();
    this.dirty = false;
    this.full = true; // the first run sweeps too (things changed while the backend was down)
    this.running = null;
    this.counts = new Map();
    this.sessionCache = null;
    this.version = 0;
    this.cache = new Map();
    this.lastSessionCount = -1;
    this.stats = { longestSliceMs: 0, slices: 0, buildMs: null, rows: 0 };
    this.timer = null;
  }

  open() {
    // Paths, chat titles and the start of text files: private like the inbox (directory 0700, files 0600; SQLite
    // gives its -wal and -shm files the database file's mode).
    fs.mkdirSync(path.dirname(this.file), { recursive: true, mode: 0o700 });
    try { fs.chmodSync(path.dirname(this.file), 0o700); } catch {}
    if (!fs.existsSync(this.file)) fs.writeFileSync(this.file, '', { mode: 0o600 });
    try { fs.chmodSync(this.file, 0o600); } catch {}
    this.db = new DatabaseSync(this.file);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 2000;');
    this.db.exec(SCHEMA_SQL);
    const meta = Object.fromEntries(this.db.prepare('SELECT k, v FROM meta').all().map((r) => [r.k, r.v]));
    const top = this.store.maxMessageId();
    // Another schema, another state.db, or one that was replaced (fewer messages than we saw): start over.
    if (meta.schema && (Number(meta.schema) !== SCHEMA || (meta.source ?? '') !== this.source || Number(meta.mark || 0) > top)) {
      this.log(`artifacts: index rebuilt (${Number(meta.schema) !== SCHEMA ? 'new schema' : 'another state.db'})`);
      this.db.exec('DELETE FROM mentions; DELETE FROM files; DELETE FROM files_fts; DELETE FROM sessions; DELETE FROM meta;');
    }
    this.setMeta({ schema: SCHEMA, source: this.source });
    this.mark = Number(this.db.prepare("SELECT v FROM meta WHERE k = 'mark'").get()?.v || 0);
    this.state = this.db.prepare("SELECT v FROM meta WHERE k = 'built'").get()?.v === '1' ? 'ready' : 'building';
    this.recount();
    return this;
  }

  start() {
    if (!this.db) this.open();
    this.kick();
    if (this.sweepMs) { this.timer = setInterval(() => { this.full = true; this.kick(); }, this.sweepMs); this.timer.unref?.(); }
    return this;
  }

  async stop() {
    clearInterval(this.timer);
    this.timer = null;
    this.stopped = true;
    await this.running?.catch(() => {});
    this.db?.close();
    this.db = null;
  }

  setMeta(o) {
    const st = this.db.prepare('INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v');
    for (const [k, v] of Object.entries(o)) st.run(k, String(v));
  }

  /** New messages or changed sessions (ids from the poll): picked up in the background. Resolves when done. */
  kick(changed = []) {
    for (const id of changed) this.pending.add(id);
    if (this.running) { this.dirty = true; return this.running; }
    this.running = this.run().catch((err) => { this.log(`artifacts: ${err.stack || err.message}`); }).finally(() => { this.running = null; });
    return this.running;
  }

  /** Waits for the current run (tests, the benchmark). */
  idle() { return this.running || Promise.resolve(); }

  status() {
    const total = this.store.maxMessageId();
    return { state: this.state, scanned: Math.min(this.mark, total), total, ...(this.stats.buildMs != null ? { buildMs: this.stats.buildMs } : {}) };
  }

  // Slices: work until the budget is spent, then let the event loop run.
  async slice() {
    const t = performance.now();
    const spent = t - this.sliceStart;
    if (spent < this.budgetMs) return;
    if (spent > this.stats.longestSliceMs) this.stats.longestSliceMs = spent;
    this.stats.slices++;
    await new Promise((r) => setImmediate(r));
    this.sliceStart = performance.now();
  }

  async run() {
    const t0 = performance.now();
    this.sliceStart = t0;
    do {
      if (this.stopped) return;
      this.dirty = false;
      const changed = new Set(this.pending);
      this.pending.clear();
      const full = this.full;
      this.full = false;
      const touched = new Set();
      await this.scan(touched);
      await this.refreshSessions(changed, touched, full);
      await this.recheckLive(full ? null : [...changed], touched);
      if (full) this.db.prepare('UPDATE files SET recheck = 1 WHERE checked < ? AND recheck = 0').run(now() - this.recheckAfterS);
      await this.checkFiles(touched);
      if (this.state === 'building') {
        this.state = 'ready';
        this.setMeta({ built: 1 });
        this.stats.buildMs = Math.round(performance.now() - t0);
        this.log(`artifacts: index built in ${this.stats.buildMs} ms (${this.stats.rows} replies, ${this.fileCount()} files)`);
      }
      const before = this.counts;
      this.recount();
      for (const [id, n] of this.counts) if (before.get(id) !== n) touched.add(id);
      for (const id of before.keys()) if (!this.counts.has(id)) touched.add(id);
      if (touched.size) { this.sessionCache = null; this.bump(); this.emit('change', [...touched]); }
    } while (this.dirty && !this.stopped);
    const last = performance.now() - this.sliceStart;
    if (last > this.stats.longestSliceMs) this.stats.longestSliceMs = last;
  }

  fileCount() { return this.db.prepare("SELECT count(*) AS n FROM files WHERE status IN ('ok', 'missing')").get().n; }

  /** Assistant rows after the watermark → mentions; new paths wait as `pending` files. */
  async scan(touched) {
    const insMention = this.db.prepare(`INSERT INTO mentions (msg_id, path, session_id, key, via, delivered, explicit, ts, live)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO UPDATE SET live = excluded.live`);
    const insFile = this.db.prepare(`INSERT INTO files (path, name, kind, fold, explicit) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (path) DO UPDATE SET explicit = 1, recheck = 1 WHERE excluded.explicit = 1 AND files.explicit = 0`);
    const insSession = this.db.prepare('INSERT OR IGNORE INTO sessions (id, stale) VALUES (?, 1)');
    for (;;) {
      if (this.stopped) return;
      const rows = this.store.assistantRowsAfter(this.mark, 100);
      if (!rows.length) return;
      this.db.exec('BEGIN');
      try {
        for (const r of rows) {
          const found = mentionsOf(r, { home: this.home });
          for (const m of found) {
            const p = this.files.expand(m.key);
            if (!p) continue;
            const name = path.basename(p);
            insFile.run(p, name, artifactKind(name), fold(`${name} ${p}`), m.explicit);
            insMention.run(r.id, p, r.session_id, m.key, m.via, m.delivered, m.explicit, r.timestamp ?? null, r.live ? 1 : 0);
          }
          if (found.length) { insSession.run(r.session_id); touched.add(r.session_id); }
        }
        this.mark = rows.at(-1).id;
        this.setMeta({ mark: this.mark });
        this.db.exec('COMMIT');
      } catch (err) { this.db.exec('ROLLBACK'); throw err; }
      this.stats.rows += rows.length;
      await this.slice();
    }
  }

  /** Session facts for new and changed sessions; on a full run (or when sessions went away) every one, to drop deleted ones. */
  async refreshSessions(changed, touched, full) {
    const count = this.store.sessionCount();
    const all = full || count < this.lastSessionCount;
    this.lastSessionCount = count;
    const ids = all
      ? this.db.prepare('SELECT id FROM sessions').all().map((r) => r.id)
      : [...new Set([...this.db.prepare('SELECT id FROM sessions WHERE stale = 1').all().map((r) => r.id), ...[...changed].filter((id) => this.hasSession(id))])];
    const up = this.db.prepare(`UPDATE sessions SET title = ?, first_prompt = ?, fold = ?, source = ?, archived = ?, hidden = ?, parent = ?,
      profile = ?, cwd = ?, started = ?, stale = 0 WHERE id = ?`);
    for (let i = 0; i < ids.length; i += 200) {
      if (this.stopped) return;
      const chunk = ids.slice(i, i + 200);
      const facts = new Map(this.store.sessionFacts(chunk).map((f) => [f.id, f]));
      this.db.exec('BEGIN');
      try {
        for (const id of chunk) {
          const f = facts.get(id);
          if (!f) {
            // Deleted in Hermes: its mentions go, files no chat names any more go with them.
            this.db.prepare('DELETE FROM mentions WHERE session_id = ?').run(id);
            this.db.prepare('DELETE FROM sessions WHERE id = ?').run(id);
            touched.add(id);
            continue;
          }
          up.run(f.title ?? null, f.first_prompt ?? null, fold(f.title || f.first_prompt || ''), f.source ?? null, f.archived ? 1 : 0, f.hidden ? 1 : 0,
            f.parent_session_id ?? null, f.profile_name ?? null, f.cwd ?? null, f.started_at ?? null, id);
          if (changed.has(id)) touched.add(id);
        }
        this.db.exec('COMMIT');
      } catch (err) { this.db.exec('ROLLBACK'); throw err; }
      await this.slice();
    }
    if (all) this.dropOrphans();
  }

  hasSession(id) { return !!this.db.prepare('SELECT 1 FROM sessions WHERE id = ?').get(id); }

  dropOrphans() {
    const gone = this.db.prepare('SELECT id FROM files f WHERE NOT EXISTS (SELECT 1 FROM mentions m WHERE m.path = f.path)').all().map((r) => r.id);
    if (!gone.length) return;
    this.db.exec('BEGIN');
    for (const id of gone) {
      this.db.prepare('DELETE FROM files_fts WHERE rowid = ?').run(id);
      this.db.prepare('DELETE FROM files WHERE id = ?').run(id);
    }
    this.db.exec('COMMIT');
  }

  /** Mentions of these sessions (all: null) that were compacted or taken back since, or came back. */
  async recheckLive(sessionIds, touched) {
    if (sessionIds && !sessionIds.length) return;
    const page = sessionIds
      ? this.db.prepare('SELECT msg_id, live, session_id FROM mentions WHERE session_id IN (SELECT value FROM json_each(?)) AND msg_id > ? ORDER BY msg_id LIMIT 500')
      : this.db.prepare('SELECT msg_id, live, session_id FROM mentions WHERE msg_id > ? ORDER BY msg_id LIMIT 500');
    const set = this.db.prepare('UPDATE mentions SET live = ? WHERE msg_id = ?');
    let after = 0;
    for (;;) {
      if (this.stopped) return;
      const rows = sessionIds ? page.all(JSON.stringify(sessionIds), after) : page.all(after);
      if (!rows.length) return;
      after = rows.at(-1).msg_id;
      const byMsg = new Map(rows.map((r) => [r.msg_id, r]));
      const live = new Set(this.store.liveMessageIds([...byMsg.keys()]));
      const flips = [...byMsg.values()].filter((r) => (r.live === 1) !== live.has(r.msg_id));
      if (flips.length) {
        this.db.exec('BEGIN');
        for (const r of flips) { set.run(live.has(r.msg_id) ? 1 : 0, r.msg_id); touched.add(r.session_id); }
        this.db.exec('COMMIT');
      }
      await this.slice();
    }
  }

  /** Judges new files and files due for a recheck (file-access.mjs), and reads text files for search. */
  async checkFiles(touched) {
    const due = this.db.prepare("SELECT id, path, name, explicit, status, mtime, text_mtime FROM files WHERE status = 'pending' OR recheck = 1 LIMIT 50");
    const set = this.db.prepare('UPDATE files SET status = ?, size = ?, mtime = ?, mime = ?, recheck = 0, checked = ? WHERE id = ?');
    const setText = this.db.prepare('UPDATE files SET text_mtime = ? WHERE id = ?');
    const ftsDel = this.db.prepare('DELETE FROM files_fts WHERE rowid = ?');
    const ftsIns = this.db.prepare('INSERT INTO files_fts (rowid, name, path, body) VALUES (?, ?, ?, ?)');
    const sessionsOf = this.db.prepare('SELECT DISTINCT session_id FROM mentions WHERE path = ?');
    for (;;) {
      if (this.stopped) return;
      const rows = due.all();
      if (!rows.length) return;
      for (const f of rows) {
        const c = this.files.check(f.path, { explicit: !!f.explicit });
        const mtime = c.status === 'ok' ? c.mtimeMs / 1000 : null;
        this.db.exec('BEGIN');
        try {
          set.run(c.status, c.status === 'ok' ? c.size : null, mtime, c.status === 'ok' ? c.mime : null, now(), f.id);
          // Name and path always searchable; the content of text files too, re-read when the file changed.
          const wantText = c.status === 'ok' && hasText(f.name);
          if (f.status === 'pending' || (wantText && f.text_mtime !== mtime) || (!wantText && f.text_mtime != null)) {
            ftsDel.run(f.id);
            if (c.status !== 'refused') ftsIns.run(f.id, f.name, f.path, wantText ? searchText(c.file, f.name, this.textBytes) : '');
            setText.run(wantText ? mtime : null, f.id);
          }
          this.db.exec('COMMIT');
        } catch (err) { this.db.exec('ROLLBACK'); throw err; }
        if (f.status !== c.status) for (const r of sessionsOf.all(f.path)) touched.add(r.session_id);
        await this.slice();
      }
    }
  }

  /** Delivered artifacts per session (live, not refused): the count on the chat's button. */
  recount() {
    this.counts = new Map(this.db.prepare(`
      SELECT m.session_id AS id, count(DISTINCT m.path) AS n FROM mentions m JOIN files f ON f.path = m.path
      WHERE m.live = 1 AND m.delivered = 1 AND f.status IN ('ok', 'missing') GROUP BY m.session_id`).all().map((r) => [r.id, r.n]));
  }

  countFor(id) { return this.counts.get(id) || 0; }

  /** The sessions that have artifacts, with what visibility and titles need. */
  sessions() {
    this.sessionCache ||= this.db.prepare('SELECT id, title, first_prompt, fold, source, archived, hidden, parent, profile, cwd, started FROM sessions WHERE stale = 0').all();
    return this.sessionCache;
  }

  /** A file that was ok and is gone now (found by a live check): missing from now on, rechecked by the sweep. */
  markMissing(p) {
    if (this.db.prepare("UPDATE files SET status = 'missing', size = NULL WHERE path = ? AND status = 'ok'").run(p).changes) this.bump();
  }

  /** A missing file that is there again: judged again by the next run. */
  markRecheck(p) {
    this.db.prepare('UPDATE files SET recheck = 1 WHERE path = ?').run(p);
    this.kick();
  }

  /**
   * One page of artifacts, newest mention first.
   * @param {object} o
   * @param {string[]} o.visible     the sessions the caller may show (profile, hidden, project already applied)
   * @param {string}  [o.session]    only this chat
   * @param {string}  [o.kind]       one of KINDS
   * @param {'delivered'|'all'} [o.scope]
   * @param {string}  [o.q]          search: file name, path, content of text files, chat titles
   * @param {string}  [o.cursor]     `<at>:<path>` of the last item of the previous page
   * @param {number}  [o.limit]
   */
  query({ visible, session = null, kind = null, scope = 'delivered', q = '', cursor = null, limit = 60 }) {
    const vis = session ? visible.filter((id) => id === session) : visible;
    // Every matching file once (a few thousand rows at most), newest first; counts, kind and paging from there.
    // Cached per index version, so paging, switching kinds and the chat pane after the tab cost nothing.
    const all = this.matching(vis, scope, q);
    const counts = { all: all.length };
    for (const r of all) counts[r.kind] = (counts[r.kind] || 0) + 1;
    let list = kind && KINDS.includes(kind) ? all.filter((r) => r.kind === kind) : all;
    const c = parseCursor(cursor);
    if (c) list = list.filter((r) => r.at < c.at || (r.at === c.at && r.path < c.path));
    const n = Math.max(1, Math.min(Number(limit) || 60, 200));
    const page = list.slice(0, n);
    // Per item: the chats that name it (latest mention first), with the key their file endpoint knows.
    const visSet = vis.length > 64 ? new Set(vis) : null;
    const shown = (id) => (visSet ? visSet.has(id) : vis.includes(id));
    const chats = new Map();
    if (page.length) {
      for (const r of this.db.prepare(`
        SELECT m.path, m.session_id AS id, max(m.msg_id) AS last, min(m.msg_id) AS first, max(COALESCE(m.ts, 0)) AS at, max(m.delivered) AS delivered,
          (SELECT k.key || char(0) || k.explicit FROM mentions k WHERE k.path = m.path AND k.session_id = m.session_id AND k.live = 1
             ORDER BY k.explicit DESC, k.msg_id DESC LIMIT 1) AS keyx
        FROM mentions m INDEXED BY mentions_path
        WHERE m.path IN (SELECT value FROM json_each(?)) AND m.live = 1
        GROUP BY m.path, m.session_id ORDER BY at DESC`).all(JSON.stringify(page.map((r) => r.path)))) {
        if (!shown(r.id)) continue;
        const [key, explicit] = String(r.keyx).split('\0');
        if (!chats.has(r.path)) chats.set(r.path, []);
        chats.get(r.path).push({ id: r.id, msgId: r.last, firstMsgId: r.first, at: r.at, delivered: !!r.delivered, key, explicit: explicit === '1' });
      }
    }
    const items = page.map((r) => ({ ...r, delivered: !!r.delivered, chats: chats.get(r.path) || [] }));
    const last = page.at(-1);
    return { items, nextCursor: list.length > n && last ? `${last.at}:${last.path}` : null, counts, total: counts.all };
  }

  /** The files matching visibility, scope and search, newest mention first (cached per index version). */
  matching(vis, scope, q) {
    const key = `${this.version}|${scope}|${q}|${vis.join(',')}`;
    const hit = this.cache.get(key);
    if (hit) { this.cache.delete(key); this.cache.set(key, hit); return hit; }
    const params = { $vis: JSON.stringify(vis) };
    const where = ["f.status IN ('ok', 'missing')"];
    if (scope !== 'all') where.push('g.delivered = 1');
    const search = this.searchClause(q, params);
    if (search) where.push(`f.path IN (${search})`);
    const rows = this.db.prepare(`
      WITH g AS (
        SELECT m.path, max(COALESCE(m.ts, 0)) AS at, max(m.delivered) AS delivered
        FROM mentions m WHERE m.live = 1 AND m.session_id IN (SELECT value FROM json_each($vis))
        GROUP BY m.path)
      SELECT f.path, f.name, f.kind, f.status, f.size, f.mtime, f.mime, g.at, g.delivered
      FROM g JOIN files f ON f.path = g.path WHERE ${where.join(' AND ')}
      ORDER BY g.at DESC, f.path DESC`).all(params);
    this.cache.set(key, rows);
    if (this.cache.size > 16) this.cache.delete(this.cache.keys().next().value);
    return rows;
  }

  /** Anything listed may have changed: cached results go. */
  bump() { this.version++; this.cache.clear(); }

  /**
   * SQL selecting the paths that match the search (every word in the file's name, path or text, or in the
   * title of a chat naming it), null for no search, false for a search that cannot match.
   */
  searchClause(q, params) {
    const words = fold(q).normalize('NFC').split(/\s+/).map((w) => w.trim()).filter(Boolean).slice(0, 8);
    if (!words.length) return null;
    // FTS5 trigram finds words of 3+ characters anywhere (partial words too); shorter ones go through LIKE on
    // the folded name and path.
    const long = words.filter((w) => [...w].length >= 3);
    const short = words.filter((w) => [...w].length < 3);
    const parts = [];
    if (long.length) {
      params.$fts = long.map((w) => `"${w.replace(/"/g, '""')}"`).join(' AND ');
      parts.push('SELECT f2.path FROM files_fts JOIN files f2 ON f2.id = files_fts.rowid WHERE files_fts MATCH $fts');
    }
    short.forEach((w, i) => {
      params[`$s${i}`] = `%${w.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
      parts.push(`SELECT f3.path FROM files f3 WHERE f3.fold LIKE $s${i} ESCAPE '\\'`);
    });
    const fileHits = parts.join(' INTERSECT ');
    const titleIds = this.sessions().filter((s) => words.every((w) => (s.fold || '').includes(w))).map((s) => s.id);
    params.$titles = JSON.stringify(titleIds);
    return `${fileHits} UNION SELECT mt.path FROM mentions mt WHERE mt.live = 1 AND mt.session_id IN (SELECT value FROM json_each($titles))`;
  }
}

function parseCursor(raw) {
  if (!raw) return null;
  const i = String(raw).indexOf(':');
  if (i <= 0) return null;
  const at = Number(raw.slice(0, i));
  const p = raw.slice(i + 1);
  return Number.isFinite(at) && p ? { at, path: p } : null;
}
