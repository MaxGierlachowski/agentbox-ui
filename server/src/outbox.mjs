// Messages sent from the board that Hermes has not written to its transcript yet.
// A prompt sent while a turn runs does not reach state.db.messages until its own turn starts:
//   - gateway-owned sessions (all chats started from the board, Slack, …): Hermes forwards it to the
//     owner's FIFO, session_admissions (status queued → started → terminal), and it runs as the next turn;
//   - sessions run inside the desktop backend: display.busy_input_mode (redirect / steer into the running
//     turn, or a _queued_prompt row), written at the next model iteration; a Stop drops corrections.
// So the board keeps its own record (board.json, every device sees it) until the user row appears, follows
// the admission when there is one, and marks the message "lost" when nothing took it over.
// Hermes writes the id a message was submitted under to its row (all of them when it merges several into one turn), so
// the row says whose it is. A steered message gets its id from Hermes, in the answer to session.steer. Only a row without ids
// (an older Hermes), or an entry whose id we do not know (no answer, or none in it), is matched by its text, and never
// for a slash command: several can read alike, and one must not run twice. So a command is not offered for sending again.

import { randomUUID } from 'node:crypto';
import { productText } from './i18n.mjs';
import { isCommand } from './access.mjs';
import { parseUserMessage } from './user-markers.mjs';

// After a turn ended, Hermes starts the next queued turn and writes leftover corrections within seconds.
const LOST_AFTER_MS = 20000;

const norm = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

const metadataOf = (row) => { try { return JSON.parse(row?.display_metadata || '{}') || {}; } catch { return {}; } };
/** The ids of the messages a transcript row holds, in their order. */
const submissionsOf = (row) => { const { submission_id: one, submission_ids: all } = metadataOf(row); return all || (one ? [one] : []); };

export const isCommandEntry = (e) => isCommand(e.typed ?? e.body ?? e.text);
/** What a command became in the transcript, and what was typed for it (`expanded`: how long the former is). */
export const typedPart = (e) => [e.text.slice(0, e.expanded).trim(), e.typed];
/** A row's text with its commands as they were typed. `partOf`: the typedPart of a submission id, if it was a command. */
export function asTyped(row, partOf) {
  let text = '';
  let rest = String(row.content ?? '');
  for (const [sent, typed] of submissionsOf(row).map(partOf).filter(Boolean)) {
    const at = rest.indexOf(sent);
    if (at < 0) continue;
    text += rest.slice(0, at) + typed;
    rest = rest.slice(at + sent.length);
  }
  return text + rest;
}

export class Outbox {
  constructor(board) {
    this.board = board;
    board.data.outbox ||= [];
    // Up to 0.40.0 a steered message kept our id (a UUID with dashes), which Hermes never saw: found by its text instead.
    for (const e of this.list) if (e.mode === 'steered' && e.submissionId?.includes('-')) delete e.submissionId;
  }

  /** (entry, its transcript row): set by the server. */
  onDelivered() {}

  get list() { return this.board.data.outbox; }

  forSession(sessionId) { return this.list.filter((e) => e.sessionId === sessionId); }

  get(id) { return this.list.find((e) => e.id === id) || null; }

  add(sessionId, { text, afterMsgId, afterSeq = 0, attachments = [], ...more }) {
    // more: `submissionId`, for a command `typed` and `expanded` (typedPart), and on a box with people `by`, who wrote it,
    // and `body`, the text without our notes (sent again with new ones).
    const entry = { id: randomUUID(), sessionId, text, ...more, afterMsgId, afterSeq, attachments, ts: Date.now() / 1000, status: 'sending' };
    this.list.push(entry);
    this.board.save();
    return entry;
  }

  update(id, patch) {
    const e = this.get(id);
    if (!e) return null;
    Object.assign(e, patch);
    this.board.save();
    return e;
  }

  remove(id) {
    const i = this.list.findIndex((e) => e.id === id);
    if (i < 0) return null;
    const [e] = this.list.splice(i, 1);
    this.board.save();
    return e;
  }

  /**
   * Match the open entries of one session against what Hermes stored. Returns true when anything changed.
   * @param {{ id: number, content: string, display_kind?: string, display_metadata?: string, active?: number }[]} rows  user rows
   * @param {{ seq: number, admission_id: string, status: string, outcome?: string, text?: string }[]} admissions
   * @param {boolean} running  a turn is in flight for this session
   * @param {{ admissionId: string, reason: { code: string, text: string } } | null} [refusal]  why the last turn failed
   */
  reconcile(sessionId, rows, admissions, running, now = Date.now(), refusal = null) {
    let changed = false;
    const set = (e, patch) => {
      for (const [k, v] of Object.entries(patch)) if (e[k] !== v) { e[k] = v; changed = true; }
    };
    const usedRows = new Set();
    const usedAdm = new Set();
    for (const e of [...this.forSession(sessionId)]) {
      if (e.status === 'failed') continue;
      const isCommandText = isCommandEntry(e);
      const want = norm(parseUserMessage(e.text).text);

      // 1) In the transcript: taken over. By its id, else by text: exact first (two identical messages claim two rows),
      //    else a row that contains it (Hermes merges consecutive queued prompts, voice turns append a transcript).
      const own = e.submissionId && rows.find((r) => submissionsOf(r).includes(e.submissionId));
      const open = own || isCommandText ? [] : rows.filter((r) => r.id > e.afterMsgId && r.active !== 0 && !usedRows.has(r.id) && !(e.submissionId && submissionsOf(r).length))
        .map((r) => ({ r, got: norm(parseUserMessage(r.content, { kind: r.display_kind }).text) }));
      const exact = open.find((x) => (want ? x.got === want : true));
      const hit = own || exact?.r || (want ? open.find((x) => x.got.includes(want))?.r : null);
      if (hit && !queuedRow(hit)) {
        if (exact) usedRows.add(hit.id);
        this.list.splice(this.list.indexOf(e), 1);
        this.onDelivered(e, hit);
        changed = true;
        continue;
      }
      if (hit) { usedRows.add(hit.id); set(e, { rowId: hit.id, status: 'queued' }); }

      // 2) Hermes' FIFO: by admission id from the submit answer, else by text.
      const adm = (e.admissionId && admissions.find((a) => a.admission_id === e.admissionId))
        || (!e.admissionId && !isCommandText && admissions.find((a) => a.seq > (e.afterSeq || 0) && !usedAdm.has(a.seq) && norm(a.text) === norm(e.text)));
      if (adm) {
        usedAdm.add(adm.seq);
        if (!e.admissionId) set(e, { admissionId: adm.admission_id });
        if (adm.status === 'queued' || adm.status === 'started') {
          set(e, { status: adm.status });
          if (e.idleSince) { delete e.idleSince; changed = true; }
          continue;
        }
        if (isCommandText && adm.outcome === 'completed') { this.list.splice(this.list.indexOf(e), 1); changed = true; continue; } // a row without ids
        if (adm.status === 'terminal' && adm.outcome && adm.outcome !== 'completed') {
          set(e, { status: 'lost', error: adm.outcome, ...(refusal?.admissionId === adm.admission_id ? { reason: refusal.reason } : {}) });
          continue;
        }
      }

      if (e.status === 'sending' || e.status === 'lost' || (isCommandText && e.status === 'unknown')) continue; // submit in flight / already marked
      if (running) { if (e.idleSince) { delete e.idleSince; changed = true; } continue; }
      // 3) Nothing running and the message is nowhere: lost after a grace period.
      if (!e.idleSince) { e.idleSince = now; changed = true; continue; }
      if (now - e.idleSince >= LOST_AFTER_MS) set(e, { status: isCommandText ? 'unknown' : 'lost' });
    }
    if (changed) this.board.save();
    return changed;
  }
}

/** Why Hermes refused a turn (a `message.complete` with an error card), or null. */
export function turnRefusal(p) {
  if (p?.status !== 'error' || !p.admission_id || !p.error_surface) return null;
  const text = String(p.error || p.error_surface.message || p.text || '').replace(/^⚠️\s*/, '').trim();
  return { admissionId: p.admission_id, reason: { code: p.error_surface.layer || 'unknown', text: productText(text).slice(0, 300) } };
}

export const queuedRow = (row) => metadataOf(row)._queued_prompt === true;
