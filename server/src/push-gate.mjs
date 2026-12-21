// The push budget and context gate for an assistant's pushes (scripts through POST /api/notify, the sessions
// they open, the system bot's posts). The user's own chats are never gated.
//
//   offer(push, meta) → duplicate (same group + stateKey within a day) | sent | held (budget or context)
//
// - One daily budget (local day): `perDay` non-urgent pushes of every type together, `perType` sub-caps inside
//   it (e.g. ask, digest), `urgentPerDay` urgent pushes on top (past it an urgent push counts as a normal one).
// - Context: while quiet hours, a busy block of the calendar or "away" last, a non-urgent push is held; once the
//   user is free again, what was held goes out as one push. Urgent pushes always pass.
// - A held push older than `holdHours` is dropped and counted; the next digest push says how many.
// - Only times reach this module (busy blocks: from/to, away: yes/no); never what an appointment is about.
// - Off (`pushBudget.enabled` false): every push goes out as before; dedupe by stateKey still applies.
// State lives in <data-dir>/push-gate.json.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { inQuietHours } from './settings.mjs';

const LOG_MAX = 200;
/** The same (group, stateKey) within this long is a repeat: not pushed, not counted. */
export const DEDUPE_MS = 24 * 3600e3;
/** "Away" from a report older than this no longer holds anything (a dead sensor must not mute for good). */
export const AWAY_STALE_MS = 30 * 60e3;
/** Busy blocks from a report older than this are ignored. */
export const BUSY_STALE_MS = 24 * 3600e3;
const BUSY_MAX = 50;
const TICK_MS = 60e3;
const SESSIONS_MAX = 500;
/** How a push counts: `perType` may cap any of them; 'batch' is what a release of several held pushes counts as. */
export const TYPES = ['info', 'ask', 'digest'];

/** The texts of the gate (the server passes its translations; English otherwise). */
export const TEXTS = {
  heldBecause: 'held because: {why}',
  holdQuiet: 'quiet hours until {time}',
  holdBusy: 'appointment until {time}',
  holdAway: 'away',
  heldTitle: '{n} messages held back',
  heldMore: '+{n} held back',
};
const fill = (s, vars = {}) => String(s).replace(/\{(\w+)\}/g, (_, k) => (k in vars ? String(vars[k]) : `{${k}}`));

const dayOf = (ms) => new Date(ms).toDateString();
const identity = (group, stateKey) => `${group || ''}\u0000${stateKey}`;
const hhmm = (ms) => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const toMs = (v) => (typeof v === 'number' ? v : typeof v === 'string' ? Date.parse(v) : NaN);

/** When the quiet window `{ from, to }` that contains `now` ends (local time). */
function quietEnd(quiet, now) {
  const [h, m] = quiet.to.split(':').map(Number);
  const d = new Date(now);
  const end = new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m).getTime();
  return end > now ? end : new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, h, m).getTime();
}

/**
 * How a push about a session goes out: 'direct' (the user's own session, unmarked: as before), 'skip' (a
 * script's quiet session: its turn pushes are not sent), or how the budget counts it. A request in a marked
 * session (an approval, a question) always reaches the user and counts as an ask, quiet or not.
 */
export function routeSessionPush(mark, { request = false } = {}) {
  if (!mark) return 'direct';
  if (request) return { type: 'ask', urgent: !!mark.urgent };
  if (mark.quiet) return 'skip';
  return { type: mark.type || 'info', urgent: !!mark.urgent };
}

export class PushGate {
  /**
   * @param {string} dir the data dir
   * @param {object} o
   * @param {() => {pushBudget: object, quietHours: object|null}} o.settings the system bot's settings
   * @param {(ev: object) => void} o.send delivers one push
   * @param {(entry: object) => void} [o.log] a line for the system bot's log (held, released, dropped)
   * @param {(key: string, vars?: object) => string} [o.text] translations of TEXTS
   */
  constructor(dir, { settings, send, log = () => {}, text = null, now = () => Date.now(), timers = true }) {
    this.file = path.join(dir, 'push-gate.json');
    Object.assign(this, { settingsOf: settings, sendOne: send, logOne: log, now, timers });
    this.text = (key, vars) => fill((text && text(key, vars)) || TEXTS[key] || key, vars);
    fs.mkdirSync(dir, { recursive: true });
    try { this.data = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { this.data = {}; }
    this.data.sent ||= []; // { at, type, urgent }
    this.data.held ||= []; // { id, at, day, ev, type, urgent, why }
    this.data.log ||= [];
    this.data.keys ||= {}; // "group\0stateKey" -> at (dedupe)
    this.data.availability ||= {}; // { busy: { at, blocks: [{ from, to }] }, away: { at, away } }
    this.data.sessions ||= {}; // sessionId -> { quiet, type, urgent, at }
    if (timers) {
      this.timer = setInterval(() => { try { this.tick(); } catch (err) { console.warn(`push-gate: ${err.message}`); } }, TICK_MS);
      this.timer.unref?.();
    }
  }

  stop() { clearInterval(this.timer); }

  get cfg() { return this.settingsOf().pushBudget; }

  save() {
    const cut = this.now() - 3 * 86400e3;
    this.data.sent = this.data.sent.filter((s) => s.at >= cut);
    for (const [k, at] of Object.entries(this.data.keys)) if (this.now() - at >= DEDUPE_MS) delete this.data.keys[k];
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    fs.renameSync(tmp, this.file);
  }

  #note(entry) {
    this.data.log.unshift({ at: this.now(), ...entry });
    if (this.data.log.length > LOG_MAX) this.data.log.length = LOG_MAX;
  }

  today() {
    const day = dayOf(this.now());
    const list = this.data.sent.filter((s) => dayOf(s.at) === day);
    const byType = {};
    for (const s of list) if (!s.urgent) byType[s.type] = (byType[s.type] || 0) + 1;
    return { total: list.filter((s) => !s.urgent).length, urgent: list.filter((s) => s.urgent).length, byType };
  }

  offer(ev, { type = 'info', urgent = false, group = null, stateKey = null } = {}) {
    const c = this.cfg;
    if (!TYPES.includes(type)) type = 'info';
    if (this.duplicate(group, stateKey)) {
      this.#note({ outcome: 'duplicate', type, title: ev.title, group, stateKey });
      this.save();
      return { outcome: 'duplicate' };
    }
    this.#remember(group, stateKey);
    if (!c?.enabled) { this.sendOne(ev); this.save(); return { outcome: 'passed' }; }
    const t = this.today();
    if (urgent) {
      if (t.urgent < c.urgentPerDay) return this.#send(ev, { type, urgent: true });
      this.#note({ outcome: 'demoted', type, title: ev.title, reason: `urgent push counted as a normal one: ${t.urgent}/${c.urgentPerDay} urgent today` });
      this.logOne({ outcome: 'push-demoted', title: ev.title, reason: `urgent push counted as a normal one (${t.urgent}/${c.urgentPerDay} urgent today)` });
      urgent = false;
    }
    const ctx = this.holdReason();
    if (ctx) return this.#hold(ev, { type, urgent, why: ctx.code, reason: ctx.text });
    if (this.#overBudget(t, type)) return this.#hold(ev, { type, urgent, why: 'budget', reason: this.#budgetText(t, type) });
    return this.#send(ev, { type, urgent });
  }

  #budgetText(t, type) {
    const c = this.cfg;
    const cap = c.perType?.[type];
    return t.total >= c.perDay ? `daily push budget reached (${t.total}/${c.perDay})` : `daily ${type} budget reached (${t.byType[type] || 0}/${cap})`;
  }

  // ---------- sessions a script opened: their turn pushes ----------

  /**
   * Marks a session opened (or written to) by a script: `quiet` (its turn pushes are not sent at all), `type`
   * and `urgent` (how its pushes count). Without any of them the session is the user's own: no mark.
   */
  markSession(id, { quiet, type, urgent } = {}) {
    if (!id || (quiet == null && type == null && urgent == null)) return null;
    const m = { quiet: !!quiet, type: TYPES.includes(type) ? type : 'info', urgent: !!urgent, at: this.now() };
    this.data.sessions[id] = m;
    const ids = Object.keys(this.data.sessions);
    if (ids.length > SESSIONS_MAX) for (const k of ids.sort((a, b) => this.data.sessions[a].at - this.data.sessions[b].at).slice(0, ids.length - SESSIONS_MAX)) delete this.data.sessions[k];
    this.save();
    return this.session(id);
  }

  /** The mark of a session ({ quiet, type, urgent }) or null for the user's own sessions. */
  session(id) {
    const m = id && this.data.sessions[id];
    return m ? { quiet: m.quiet, type: m.type, urgent: m.urgent } : null;
  }

  clearSession(id) {
    if (!this.data.sessions[id]) return;
    delete this.data.sessions[id];
    this.save();
  }

  // ---------- context: quiet hours, busy blocks, away ----------

  /**
   * What the user is doing, as far as pushes are concerned: `busy` (from/to only, ISO or epoch ms; replaces the
   * blocks reported before) and/or `away` (boolean). Everything else in the report is dropped. Releases what was
   * held when this makes the user free.
   */
  setAvailability({ busy, away } = {}) {
    const now = this.now();
    if (Array.isArray(busy)) {
      const blocks = busy.map((b) => ({ from: toMs(b?.from), to: toMs(b?.to) })).filter((b) => Number.isFinite(b.from) && Number.isFinite(b.to) && b.to > b.from && b.to > now)
        .sort((a, b) => a.from - b.from).slice(0, BUSY_MAX);
      this.data.availability.busy = { at: now, blocks };
    }
    if (typeof away === 'boolean') this.data.availability.away = { at: now, away };
    this.save();
    this.tick();
    return this.availability();
  }

  /** The current reports, as stored (times only). */
  availability() { return this.data.availability; }

  /** Why a non-urgent push would be held now: `{ code: 'quiet'|'busy'|'away', until?, text }`, or null. */
  holdReason(now = this.now()) {
    const c = this.cfg;
    const hold = c?.hold || {};
    const s = this.settingsOf();
    if (hold.quietHours && s.quietHours && inQuietHours(s.quietHours, new Date(now))) {
      const until = quietEnd(s.quietHours, now);
      return { code: 'quiet', until, text: this.text('holdQuiet', { time: hhmm(until) }) };
    }
    const busy = this.data.availability.busy;
    if (hold.busy && busy && now - busy.at < BUSY_STALE_MS) {
      let until = null;
      for (const b of busy.blocks) {
        if (until == null ? b.from <= now && now < b.to : b.from <= until) until = Math.max(until ?? 0, b.to);
      }
      if (until) return { code: 'busy', until, text: this.text('holdBusy', { time: hhmm(until) }) };
    }
    const away = this.data.availability.away;
    if (hold.away && away?.away && now - away.at < AWAY_STALE_MS) return { code: 'away', text: this.text('holdAway') };
    return null;
  }

  /**
   * Releases what was held once that is allowed: context holds when the user is free again, budget holds on a
   * later day. Several go out as one push that counts once. Held pushes older than `holdHours` are dropped and
   * counted for the next digest. Returns how many held pushes went out.
   */
  tick() {
    const c = this.cfg;
    if (!c?.enabled || !this.data.held.length) return 0;
    const now = this.now();
    const today = dayOf(now);
    this.#dropExpired(now);
    if (this.holdReason(now)) return 0;
    const t = this.today();
    // Budget holds go once the budget allows again (a later day, a higher setting); never past a type's cap.
    const ready = this.data.held.filter((h) => h.why !== 'budget' || !this.#typeCapped(t, h.type));
    if (!ready.length) return 0;
    if (ready.length === 1) {
      const [h] = ready;
      if (this.#overBudget(t, h.type)) { if (h.why !== 'budget') { h.why = 'budget'; h.day = today; this.save(); } return 0; }
      this.data.held = this.data.held.filter((x) => x.id !== h.id);
      this.#send(h.ev, { type: h.type, urgent: false });
      this.logOne({ outcome: 'push-released', title: h.ev.title, reason: 'held push sent' });
      return 1;
    }
    if (t.total >= c.perDay) return 0;
    const ids = new Set(ready.map((h) => h.id));
    this.data.held = this.data.held.filter((h) => !ids.has(h.id));
    const titles = ready.map((h) => h.ev.title).filter(Boolean);
    const body = titles.join(' · ');
    this.#send({ category: ready[0].ev.category || 'notify', source: 'hermes', title: this.text('heldTitle', { n: ready.length }), body: body.length > 160 ? `${body.slice(0, 159)}…` : body, tag: 'push-held', url: '#/inbox', ttl: 86400 }, { type: 'batch', urgent: false });
    this.logOne({ outcome: 'push-released', reason: `${ready.length} held pushes sent as one` });
    return ready.length;
  }

  #dropExpired(now) {
    const ttl = (this.cfg.holdHours ?? 24) * 3600e3;
    const old = this.data.held.filter((h) => now - h.at >= ttl);
    if (!old.length) return;
    this.data.held = this.data.held.filter((h) => now - h.at < ttl);
    this.data.deferred = (this.data.deferred || 0) + old.length;
    for (const h of old) {
      this.#note({ outcome: 'dropped', type: h.type, why: h.why, title: h.ev.title });
      this.logOne({ outcome: 'push-dropped', title: h.ev.title, reason: `held push older than ${this.cfg.holdHours ?? 24} h dropped; counted for the next digest` });
    }
    this.save();
  }

  #overBudget(t, type) {
    return t.total >= this.cfg.perDay || this.#typeCapped(t, type);
  }

  #typeCapped(t, type) {
    const cap = this.cfg.perType?.[type];
    return Number.isFinite(cap) && (t.byType[type] || 0) >= cap;
  }

  /** Whether (group, stateKey) was offered within DEDUPE_MS; never without a stateKey (no guessing from text). */
  duplicate(group, stateKey) {
    if (!stateKey) return false;
    const at = this.data.keys[identity(group, stateKey)];
    return Number.isFinite(at) && this.now() - at < DEDUPE_MS;
  }

  #remember(group, stateKey) {
    if (!stateKey) return;
    this.data.keys[identity(group, stateKey)] = this.now();
  }

  #send(ev, { type, urgent }) {
    if (type === 'digest' && this.data.deferred) {
      const more = this.text('heldMore', { n: this.data.deferred });
      ev = { ...ev, body: ev.body ? `${ev.body} · ${more}` : more };
      this.data.deferred = 0;
    }
    this.sendOne(ev);
    this.data.sent.push({ at: this.now(), type, urgent: !!urgent });
    this.#note({ outcome: 'sent', type, urgent: !!urgent, title: ev.title });
    this.save();
    return { outcome: 'sent' };
  }

  #hold(ev, { type, urgent, why, reason }) {
    const h = { id: crypto.randomUUID(), at: this.now(), day: dayOf(this.now()), ev, type, urgent: !!urgent, why };
    this.data.held.push(h);
    this.#note({ outcome: 'held', type, why, title: ev.title, reason });
    this.logOne({ outcome: 'push-held', title: ev.title, reason: this.text('heldBecause', { why: reason }) });
    this.save();
    return { outcome: 'held', why };
  }

  status() {
    return {
      enabled: !!this.cfg?.enabled,
      today: this.today(),
      deferred: this.data.deferred || 0,
      hold: this.cfg?.enabled ? this.holdReason() : null,
      held: this.data.held.map(({ id, at, type, urgent, why, ev }) => ({ id, at, type, urgent, why, title: ev.title })),
      marks: Object.fromEntries(Object.keys(this.data.sessions).map((id) => [id, this.session(id)])),
      log: this.data.log.slice(0, 50),
    };
  }
}
