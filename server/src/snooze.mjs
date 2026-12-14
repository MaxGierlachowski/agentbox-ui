// Snoozed board cards and archived Chat-tab entries (ADR 0026). Both are agentbox-ui state, never Hermes':
// a snooze lives in data/board.json (`snoozed`, `returned`), an archive mark in data/quick-chat.json
// (`archived`). Hermes' sessions are neither changed nor deleted.
//
// A snooze ends at its time (a timer for the next due one, checked again at start, so a snooze that fell
// due while the backend was down ends right after the restart) or earlier with new activity in the chat
// (wakesOn): like a new reply in Gmail. An archived Chat-tab entry comes back on the same rule.

import { EventEmitter } from 'node:events';

/** The furthest a snooze may reach (a year): a typo in a year field must not hide a card for good. */
export const MAX_SNOOZE_S = 366 * 86400;
/** setTimeout's limit is ~24.8 days; longer waits are re-armed in steps. */
const MAX_TIMER_MS = 6 * 3600 * 1000;
/** A "back" mark (returned) is dropped after this long, opened or not. */
export const RETURNED_TTL_S = 7 * 86400;

/**
 * New activity since the mark: a reply or message after `msgId` once Hermes' turn is over, or something
 * that needs the user now (an approval, a question, an agent's permission). A chat that merely keeps
 * running does not count: snoozing a busy card waits for its answer.
 * @param {{ msgId?: number }} mark  what was stored when it was snoozed / archived
 * @param {{ lastMsgId: number, running: boolean, needsYou: boolean }} now
 */
export function wakesOn(mark, { lastMsgId, running, needsYou }) {
  if (!mark) return false;
  if (needsYou) return true;
  return !running && (lastMsgId ?? 0) > (mark.msgId ?? 0);
}

/** Validates a snooze time (unix seconds) against `now`: in the future and at most MAX_SNOOZE_S ahead. */
export function parseUntil(raw, now = Date.now() / 1000) {
  const until = Number(raw);
  if (!Number.isFinite(until)) throw Object.assign(new Error('until must be a unix time in seconds'), { status: 400 });
  if (until <= now) throw Object.assign(new Error('until lies in the past'), { status: 400 });
  if (until > now + MAX_SNOOZE_S) throw Object.assign(new Error('until is more than a year ahead'), { status: 400 });
  return Math.round(until);
}

/**
 * The board's snoozes over board.data (board.mjs). Emits `wake` with { id, until, reason: 'time' | 'activity' }
 * after a snooze ended (and was saved).
 */
export class Snoozes extends EventEmitter {
  constructor(board, { now = () => Date.now() / 1000, timers = { setTimeout, clearTimeout } } = {}) {
    super();
    this.board = board;
    this.now = now;
    this.timers = timers;
    this.timer = null;
    board.data.snoozed ||= {}; // id -> { until, at, msgId }
    board.data.returned ||= {}; // id -> { at, until, reason }: woke up, shown as "back" until opened
    const cut = this.now() - RETURNED_TTL_S;
    for (const [id, r] of Object.entries(board.data.returned)) if (!(r.at >= cut)) delete board.data.returned[id];
  }

  get data() { return this.board.data.snoozed; }
  get(id) { return Object.hasOwn(this.data, id) ? this.data[id] : null; }
  returned(id) { return Object.hasOwn(this.board.data.returned, id) ? this.board.data.returned[id] : null; }
  ids() { return [...Object.keys(this.data), ...Object.keys(this.board.data.returned)]; }

  /** Snoozes `id` until `until` (unix s). msgId: the chat's last message now (see wakesOn). */
  snooze(id, until, { msgId = 0 } = {}) {
    this.data[id] = { until, at: Math.round(this.now()), msgId };
    delete this.board.data.returned[id];
    this.board.save();
    this.schedule();
    return this.data[id];
  }

  /** Ends a snooze by hand and drops the "back" mark (also used when the card is opened). */
  clear(id) {
    const had = !!this.get(id) || !!this.returned(id);
    delete this.data[id];
    delete this.board.data.returned[id];
    if (had) { this.board.save(); this.schedule(); }
    return had;
  }

  wake(id, reason) {
    const s = this.get(id);
    if (!s) return false;
    delete this.data[id];
    this.board.data.returned[id] = { at: Math.round(this.now()), until: s.until, reason };
    this.board.save();
    this.schedule();
    this.emit('wake', { id, until: s.until, reason });
    return true;
  }

  /** Ends every snooze that is due. Returns their ids. */
  check() {
    const now = this.now();
    const due = Object.entries(this.data).filter(([, s]) => s.until <= now).map(([id]) => id);
    for (const id of due) this.wake(id, 'time');
    this.schedule();
    return due;
  }

  /** One timer for the next due snooze (re-armed after every change). */
  schedule() {
    if (this.timer) this.timers.clearTimeout(this.timer);
    this.timer = null;
    const next = Math.min(...Object.values(this.data).map((s) => s.until));
    if (!Number.isFinite(next)) return;
    const ms = Math.max(0, Math.min((next - this.now()) * 1000, MAX_TIMER_MS));
    this.timer = this.timers.setTimeout(() => { this.timer = null; this.check(); }, ms);
    this.timer?.unref?.();
  }

  /** At start: ends what fell due while the backend was down, then waits for the next one. */
  start() { return this.check(); }
  stop() { if (this.timer) this.timers.clearTimeout(this.timer); this.timer = null; }
}
