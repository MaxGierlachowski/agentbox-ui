// Plane: the pure parts (no ctx, no network), so they are tested on their own (server/test/plane.test.mjs):
// columns from Plane's state groups and back, the state a move or a chat event goes to, untrusted HTML from Plane
// to plain text and our text to the HTML Plane stores, the conflict rule (Plane wins for fields changed there since
// the last sync), the idempotency key of a summary comment and small helpers.

/** The board's columns: Plane's state groups (Triage counts as Backlog, Cancelled is not shown). */
export const COLUMNS = ['backlog', 'todo', 'started', 'done'];
export const GROUP_COLUMN = { triage: 'backlog', backlog: 'backlog', unstarted: 'todo', started: 'started', completed: 'done', cancelled: null };
export const COLUMN_GROUP = { backlog: 'backlog', todo: 'unstarted', started: 'started', done: 'completed' };
export const GROUPS = ['backlog', 'unstarted', 'started', 'completed', 'cancelled'];
export const PRIORITIES = ['urgent', 'high', 'medium', 'low', 'none'];
export const PRIORITY_TONE = { urgent: 'danger', high: 'warning', medium: 'info', low: 'muted', none: 'default' };
export const GROUP_TONE = { triage: 'default', backlog: 'muted', unstarted: 'default', started: 'info', completed: 'success', cancelled: 'muted' };

/**
 * The state of a project to use for a group: the one named `name` (case-insensitive, in any group) when given and
 * found, else the group's default state, else its first by sequence; null when the project has none.
 */
export function stateFor(states, group, name = '') {
  const list = Array.isArray(states) ? states : [];
  const want = String(name || '').trim().toLowerCase();
  if (want) {
    const named = list.find((s) => String(s.name || '').trim().toLowerCase() === want);
    if (named) return named;
  }
  const inGroup = list.filter((s) => s.group === group).sort((a, b) => (Number(a.sequence) || 0) - (Number(b.sequence) || 0));
  return inGroup.find((s) => s.default) || inGroup[0] || null;
}

/** The column of a state group (null: not on the board). */
export const columnOf = (group) => (Object.hasOwn(GROUP_COLUMN, group) ? GROUP_COLUMN[group] : 'backlog');

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };
function decode(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi, (m, e) => {
    const k = e.toLowerCase();
    if (Object.hasOwn(ENTITIES, k)) return ENTITIES[k];
    if (k.startsWith('#x')) { const n = parseInt(k.slice(2), 16); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ''; }
    if (k.startsWith('#')) { const n = parseInt(k.slice(1), 10); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ''; }
    return m;
  });
}

/**
 * HTML from Plane (descriptions, comments: written by anyone in the workspace, so untrusted) as plain text: no tag,
 * script, style or attribute survives; block elements become line breaks, list items "- ", links "text (url)"
 * with http(s) URLs only. The result goes into the app's Markdown/plain-text sections as text.
 */
export function htmlToText(html, max = 20000) {
  let s = String(html ?? '');
  if (s.length > 500_000) s = s.slice(0, 500_000);
  s = s.replace(/<(script|style|iframe|object|embed|template|noscript)\b[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<a\b[^>]*?href\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a\s*>/gi, (_m, _q, a, b, c, inner) => {
      const href = decode(a ?? b ?? c ?? '').trim();
      const text = inner.replace(/<[^>]*>/g, '');
      return /^https?:\/\//i.test(href) && decode(text).trim() !== href ? `${text} (${href})` : text;
    })
    .replace(/<br\s*\/?>/gi, '\n')
    // a tight list: Plane wraps each item's text in <p>, which must not add blank lines between items
    .replace(/<li\b[^>]*>\s*(?:<p\b[^>]*>)?/gi, '\n- ')
    .replace(/(?:<\/p\s*>)?\s*<\/li\s*>/gi, '')
    .replace(/<\/(p|div|h[1-6]|ul|ol|blockquote|pre|tr|table)\s*>/gi, '\n')
    .replace(/<(p|div|h[1-6]|ul|ol|blockquote|pre|tr|table)\b[^>]*>/gi, '\n')
    .replace(/<[^>]*>/g, '');
  s = decode(s).replace(/\r\n?/g, '\n').replace(/[ \t ]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
/** Our plain text as the HTML Plane stores for a comment: escaped, paragraphs, line breaks, http(s) links. */
export function textToHtml(text) {
  const link = (line) => esc(line).replace(/https?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)]/g, (u) => `<a href="${u}" target="_blank" rel="noopener noreferrer nofollow">${u}</a>`);
  const paras = String(text ?? '').replace(/\r\n?/g, '\n').trim().split(/\n{2,}/).filter(Boolean);
  // A paragraph's runs of "- " lines become a list, the other lines paragraphs with line breaks.
  const item = /^\s*[-*] /;
  return paras.map((p) => {
    const out = [];
    for (const l of p.split('\n')) {
      const last = out[out.length - 1];
      const kind = item.test(l) ? 'ul' : 'p';
      if (last?.kind === kind) last.lines.push(l);
      else out.push({ kind, lines: [l] });
    }
    return out.map((b) => (b.kind === 'ul'
      ? `<ul>${b.lines.map((l) => `<li><p>${link(l.replace(item, ''))}</p></li>`).join('')}</ul>`
      : `<p>${b.lines.map(link).join('<br>')}</p>`)).join('');
  }).join('') || '<p></p>';
}

/** FNV-1a, hex: a short key for a text (idempotency of comments, no crypto needed). */
export function fnv(s) {
  let h = 0x811c9dc5;
  const str = String(s ?? '');
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}
/** The key of the summary comment for one finished turn of a chat: the same turn never gets a second comment. */
export const turnKey = (chatId, text) => `turn:${chatId}:${fnv(String(text ?? '').trim())}`;

/** The fields we write to Plane, as comparable values. */
export const FIELDS = ['state', 'priority', 'assignees', 'labels'];
const norm = (field, v) => (field === 'assignees' || field === 'labels' ? [...(Array.isArray(v) ? v : [])].map(String).sort().join(',') : String(v ?? ''));
/** Whether a field has the same value (lists in any order). */
export const same = (field, a, b) => norm(field, a) === norm(field, b);

/**
 * A write from Agentbox UI against Plane's current item: fields Plane changed since our last sync (`synced`: the
 * values we saw then) are left alone (Plane wins) and come back as conflicts; the rest is the PATCH.
 */
export function resolveWrite(changes, remote, synced) {
  const patch = {};
  const conflicts = [];
  for (const [field, value] of Object.entries(changes)) {
    if (!FIELDS.includes(field)) continue;
    const changedThere = synced && Object.hasOwn(synced, field) && !same(field, remote?.[field], synced[field]);
    if (changedThere && !same(field, remote?.[field], value)) conflicts.push({ field, ours: value, theirs: remote?.[field] });
    else if (!same(field, remote?.[field], value)) patch[field] = value;
  }
  return { patch, conflicts };
}

/** Ids of a list that may hold ids or expanded objects ({ id, … }). */
export const ids = (list) => (Array.isArray(list) ? list.map((x) => (x && typeof x === 'object' ? x.id : x)).filter(Boolean).map(String) : []);
/** The id of a value that may be an id or an expanded object. */
export const idOf = (v) => (v && typeof v === 'object' ? (v.id ? String(v.id) : null) : v ? String(v) : null);

/** A person's display name from Plane's member/user shapes. */
export function personName(u) {
  if (!u || typeof u !== 'object') return '';
  const m = u.member && typeof u.member === 'object' ? u.member : u;
  const full = [m.first_name, m.last_name].filter(Boolean).join(' ').trim();
  return String(full || m.display_name || m.email || m.id || '').slice(0, 120);
}

/** "YYYY-MM-DD" → unix seconds (UTC midnight), else null. */
export function dayToSecs(d) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d || ''));
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / 1000 : null;
}
/** ISO date-time → unix seconds, else null. */
export function isoToSecs(s) {
  const t = Date.parse(String(s || ''));
  return Number.isFinite(t) ? Math.floor(t / 1000) : null;
}
