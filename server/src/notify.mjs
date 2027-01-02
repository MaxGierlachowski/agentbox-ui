// POST /api/notify: a free message from a script, another Hermes profile or anything else on this
// machine (the replacement for posting to a chat channel). parseNotify() validates the request body and
// turns it into an inbox entry of kind 'automation' with source 'notify', grouped by `group`.

import crypto from 'node:crypto';
import { TYPES } from './push-gate.mjs';

export const NOTIFY_MAX_BYTES = 64 * 1024;
const LEVELS = ['info', 'warn', 'error'];
/** A section of the app's settings (app/src/lib/nav.ts); one the app does not know opens the entry instead. */
const SECTION_RE = /^[a-z]{1,40}$/;
const SESSION_RE = /^[\w.:-]{1,200}$/;

const bad = (msg) => Object.assign(new Error(msg), { status: 400 });
const plain = (s) => s.replace(/```[\s\S]*?```/g, ' ').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\*\*|__|`/g, '').replace(/^\s*#+\s+/gm, '').replace(/^\s*[-*>]\s+/gm, '');

/** One line for the list: Markdown removed, whitespace folded, at most n characters. */
export function previewText(s, n = 300) {
  const t = plain(String(s ?? '')).replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
}

/**
 * @param {unknown} body  parsed JSON: { title, text?, group?, level?, sessionId?, url?, section?, people?, type?, urgent?, stateKey? }
 *   type (info | ask | digest | done) and urgent: how the push budget counts it (src/push-gate.mjs); stateKey: the same
 *   group + stateKey again within a day suppresses only the repeat push.
 * @returns the inbox entry (without read/at, which Inbox.add() sets). Throws with .status 400 when invalid.
 */
export function parseNotify(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw bad('body must be a JSON object');
  const { title, text = '', group, level = 'info', sessionId, url, section, people, type = 'info', urgent = false, stateKey = null } = body;
  if (typeof title !== 'string' || !title.trim()) throw bad('title is required');
  if (title.length > 200) throw bad('title is longer than 200 characters');
  if (typeof text !== 'string') throw bad('text must be a string');
  if (text.length > 8000) throw bad('text is longer than 8000 characters');
  if (group != null && (typeof group !== 'string' || group.length > 80)) throw bad('group must be a string of at most 80 characters');
  if (!LEVELS.includes(level)) throw bad(`level must be one of ${LEVELS.join(', ')}`);
  if (!TYPES.includes(type)) throw bad(`type must be one of ${TYPES.join(', ')}`);
  if (typeof urgent !== 'boolean') throw bad('urgent must be true or false');
  if (stateKey != null && (typeof stateKey !== 'string' || !stateKey || stateKey.length > 200)) throw bad('stateKey must be a string of at most 200 characters');
  if (sessionId != null && sessionId !== '' && (typeof sessionId !== 'string' || !SESSION_RE.test(sessionId))) throw bad('sessionId is not a valid session id');
  if (section != null && !(typeof section === 'string' && SECTION_RE.test(section))) throw bad('section is not a section of the settings');
  if (people != null && !(Array.isArray(people) && people.length <= 200 && people.every((x) => typeof x === 'string'))) throw bad('people must be a list of ids');
  let link;
  if (url != null && url !== '') {
    if (typeof url !== 'string' || url.length > 2000) throw bad('url must be a string of at most 2000 characters');
    let u;
    try { u = new URL(url); } catch { throw bad('url is not a valid URL'); }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') throw bad('url must be http or https');
    link = u.href;
  }
  const body_ = text.trim();
  return {
    id: `notify:${crypto.randomUUID()}`,
    kind: 'automation',
    source: 'notify',
    group: group?.trim() || 'notify',
    status: level === 'error' ? 'error' : 'ok',
    level,
    title: title.trim(),
    text: previewText(body_),
    body: body_,
    ...(link ? { link } : {}),
    ...(section ? { section } : {}),
    sessionId: sessionId || null,
    ...(people ? { people } : {}),
    type,
    urgent,
    stateKey: stateKey || null,
  };
}

/**
 * POST /api/internal/signin: somebody signed in on a new device. { person, device: { id, name }, at? } from agentbox,
 * `device.id` is what the app removes it by (devices/revoke). The entry is for this person alone.
 */
export function parseSignin(body) {
  const { person, device, at = Date.now() / 1000 } = body || {};
  if (![person, device?.id, device?.name].every((x) => typeof x === 'string' && x && x.length <= 200)) throw bad('person and device { id, name } are required');
  if (!Number.isFinite(at)) throw bad('at must be a time in seconds');
  // The id goes to everybody when an entry is dismissed: it must not name the device.
  const id = crypto.createHash('sha256').update(`${device.id}:${at}`).digest('hex').slice(0, 24);
  return { id: `signin:${id}`, kind: 'signin', source: 'agentbox', people: [person], sessionId: null, title: previewText(device.name, 80), device: { id: device.id, name: device.name }, at };
}

/** Reads a request body of at most NOTIFY_MAX_BYTES as JSON (413 when larger, 400 when not JSON). */
export async function readNotifyBody(req) {
  const declared = Number(req.headers['content-length']);
  if (declared > NOTIFY_MAX_BYTES) throw Object.assign(new Error('payload too large'), { status: 413 });
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > NOTIFY_MAX_BYTES) throw Object.assign(new Error('payload too large'), { status: 413 });
    chunks.push(c);
  }
  try { return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}; } catch { throw bad('body is not valid JSON'); }
}
