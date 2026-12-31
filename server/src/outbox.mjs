// Messages sent from the board that Hermes has not written to its transcript yet.
// A prompt sent while a turn runs does not reach state.db.messages until its own turn starts:
//   - gateway-owned sessions (all chats started from the board, Slack, …): Hermes forwards it to the
//     owner's FIFO, session_admissions (status queued → started → terminal), and it runs as the next turn;
//   - sessions run inside the desktop backend: display.busy_input_mode (redirect / steer into the running
//     turn, or a _queued_prompt row), written at the next model iteration; a Stop drops corrections.
// So the board keeps its own record (board.json, every device sees it) until the user row appears, follows
// the admission when there is one, and marks the message "lost" when nothing took it over.

import { randomUUID } from 'node:crypto';
import { productText } from './i18n.mjs';
import { parseUserMessage, SKILL_WORDS } from './user-markers.mjs';

// After a turn ended, Hermes starts the next queued turn and writes leftover corrections within seconds.
const LOST_AFTER_MS = 20000;

const norm = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

/** What a command became in the transcript, and what was typed for it (`expanded`: how long the former is). */
export const typedPart = (e) => [e.text.slice(0, e.expanded).trim(), e.typed];
/**
 * A transcript text with such parts as they were typed, and which of them it holds. What one command became can be the
 * beginning of what another became (the same skill without words): the longest goes first, and each stands on its own lines.
 */
function readTyped(content, parts) {
  const held = new Set();
  let text = content;
  for (const part of [...parts].sort(([sentA], [sentB]) => sentB.length - sentA.length)) {
    const [sent, typed] = part;
    if (!sent) continue;
    for (let at = text.indexOf(sent); at >= 0; at = text.indexOf(sent, at + 1)) {
      const before = text.slice(0, at);
      const after = text.slice(at + sent.length);
      if ((before && !before.endsWith('\n')) || (after && !after.startsWith('\n')) || after.startsWith(`\n\n${SKILL_WORDS}`)) continue;
      text = before + typed + after;
      held.add(part);
      break;
    }
  }
  return { text, held };
}
export const asTyped = (content, parts) => readTyped(content, parts).text;

export class Outbox {
  constructor(board) {
    this.board = board;
    board.data.outbox ||= [];
  }

  /** (entry, its transcript row): set by the server. */
  onDelivered() {}

  get list() { return this.board.data.outbox; }

  forSession(sessionId) { return this.list.filter((e) => e.sessionId === sessionId); }

  get(id) { return this.list.find((e) => e.id === id) || null; }

  add(sessionId, { text, afterMsgId, afterSeq = 0, attachments = [], ...writer }) {
    // writer: on a box with people `by`, who wrote it, and `body`, the text without our notes (sent again with new ones).
    const entry = { id: randomUUID(), sessionId, text, ...writer, afterMsgId, afterSeq, attachments, ts: Date.now() / 1000, status: 'sending' };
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
    // In a turn of several messages the ones after a skill look like a part of its text: read it as it was typed.
    // Not a failed one: it never got there.
    const parts = new Map(this.forSession(sessionId).filter((e) => e.typed && e.status !== 'failed').map((e) => [e.id, typedPart(e)]));
    for (const e of [...this.forSession(sessionId)]) {
      if (e.status === 'failed') continue;
      const want = norm(e.typed ?? parseUserMessage(e.text).text);

      // 1) In the transcript: taken over. Exact text first (two identical messages claim two rows), else a row
      //    that contains it (Hermes merges consecutive queued prompts, voice turns append a transcript). For a command
      //    that is what it became: the typed words alone can also begin a longer command.
      const open = rows.filter((r) => r.id > e.afterMsgId && r.active !== 0 && !usedRows.has(r.id))
        .map((r) => {
          const { text, held } = readTyped(r.content, [...parts.values()]);
          return { r, got: norm(parseUserMessage(text, { kind: r.display_kind }).text), held };
        });
      const exact = open.find((x) => (want ? x.got === want : true));
      const hit = exact?.r || (want ? open.find((x) => (e.typed ? x.held.has(parts.get(e.id)) : x.got.includes(want)))?.r : null);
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
        || (!e.admissionId && admissions.find((a) => a.seq > (e.afterSeq || 0) && !usedAdm.has(a.seq) && norm(a.text) === norm(e.text)));
      if (adm) {
        usedAdm.add(adm.seq);
        if (!e.admissionId) set(e, { admissionId: adm.admission_id });
        if (adm.status === 'queued' || adm.status === 'started') {
          set(e, { status: adm.status });
          if (e.idleSince) { delete e.idleSince; changed = true; }
          continue;
        }
        if (adm.status === 'terminal' && adm.outcome && adm.outcome !== 'completed') {
          set(e, { status: 'lost', error: adm.outcome, ...(refusal?.admissionId === adm.admission_id ? { reason: refusal.reason } : {}) });
          continue;
        }
      }

      if (e.status === 'sending' || e.status === 'lost') continue; // submit in flight / already marked
      if (running) { if (e.idleSince) { delete e.idleSince; changed = true; } continue; }
      // 3) Nothing running and the message is nowhere: lost after a grace period.
      if (!e.idleSince) { e.idleSince = now; changed = true; continue; }
      if (now - e.idleSince >= LOST_AFTER_MS) set(e, { status: 'lost' });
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

export function queuedRow(row) {
  if (!row?.display_metadata) return false;
  try { return JSON.parse(row.display_metadata)?._queued_prompt === true; } catch { return false; }
}
