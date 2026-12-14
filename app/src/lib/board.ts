// Cards per column, the same order everywhere: waiting-for-you first, then most recently active (a card back
// from a snooze counts from its return, so it shows on top, like Gmail). Snoozed cards (ADR 0026) only with the
// board's filter on.
import { COLUMNS, type Column, type Session } from '@shared/types'

const recent = (s: Session) => Math.max(s.updatedAt, s.returnedAt || 0)
export const sortCards = (a: Session, b: Session) => (b.pending?.length || 0) - (a.pending?.length || 0) || recent(b) - recent(a)

export function groupSessions(sessions: Record<string, Session>, showSnoozed = false) {
  const lists = { new: [], doing: [], waiting: [], done: [] } as Record<Column, Session[]>
  const pending = { new: false, doing: false, waiting: false, done: false } as Record<Column, boolean>
  let snoozed = 0
  for (const s of Object.values(sessions)) {
    if (s.snoozedUntil) { snoozed++; if (!showSnoozed) continue }
    lists[s.column].push(s)
    if (s.pending?.length) pending[s.column] = true
  }
  for (const c of COLUMNS) lists[c.id].sort(sortCards)
  const counts = Object.fromEntries(COLUMNS.map((c) => [c.id, lists[c.id].length])) as Record<Column, number>
  return { lists, counts, pending, snoozed }
}

export const snoozedCount = (sessions: Record<string, Session>) => { let n = 0; for (const id in sessions) if (sessions[id].snoozedUntil) n++; return n }
