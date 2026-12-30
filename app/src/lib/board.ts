// Cards per column, the same order everywhere: waiting-for-you first, then most recently active (a card back
// from a snooze counts from its return, so it shows on top, like Gmail). Snoozed cards (ADR 0026) only with the
// board's filter on; archived cards (ADR 0028, kept apart in the store) only with the filter "Archived" on, at
// the end of their column, the latest archived first.
import { COLUMNS, type Column, type Session } from '../../../shared/types.ts'
import { isOwnCard } from '../../../shared/rights.ts'

const recent = (s: Session) => Math.max(s.updatedAt, s.returnedAt || 0)
export const sortCards = (a: Session, b: Session) => (b.pending?.length || 0) - (a.pending?.length || 0) || recent(b) - recent(a)

/** What the board shows (ADR 0038): one project's cards, with a label filter only cards with one of those labels (OR), with a person only the cards they created or are in charge of. */
export type BoardFilter = { project?: string; labels?: string[]; person?: string | null }
export const matchesFilter = (s: Session, f: BoardFilter = {}) => (!f.project || !s.project || s.project === f.project) && (!f.labels?.length || (!!s.label && f.labels.includes(s.label))) && (!f.person || isOwnCard(f.person, s))

/**
 * `archived`: the archive's cards to show (filter on), or none. `counts` and `pending` count the board's own cards.
 * `filter`: project and label filter (the archive's cards too).
 */
export function groupSessions(sessions: Record<string, Session>, showSnoozed = false, archived?: Record<string, Session> | null, filter: BoardFilter = {}) {
  const lists = { new: [], doing: [], waiting: [], done: [] } as Record<Column, Session[]>
  const pending = { new: false, doing: false, waiting: false, done: false } as Record<Column, boolean>
  let snoozed = 0
  for (const s of Object.values(sessions)) {
    if (!matchesFilter(s, filter)) continue
    if (s.snoozedUntil) { snoozed++; if (!showSnoozed) continue }
    lists[s.column].push(s)
    if (s.pending?.length) pending[s.column] = true
  }
  for (const c of COLUMNS) lists[c.id].sort(sortCards)
  const counts = Object.fromEntries(COLUMNS.map((c) => [c.id, lists[c.id].length])) as Record<Column, number>
  if (archived) {
    const arch = Object.values(archived).filter((s) => matchesFilter(s, filter)).sort((a, b) => (b.archivedAt || 0) - (a.archivedAt || 0))
    for (const s of arch) lists[s.column].push(s)
  }
  return { lists, counts, pending, snoozed }
}

// Remembered for the last `sessions` object: the header asks on every store update (useStore selector).
let countedFor: Record<string, Session> | null = null
let counted = 0
export const snoozedCount = (sessions: Record<string, Session>) => {
  if (sessions === countedFor) return counted
  let n = 0
  for (const id in sessions) if (sessions[id].snoozedUntil) n++
  countedFor = sessions
  counted = n
  return n
}

/** What "Archive all" in Done's header takes: the cards shown there that are not archived yet. */
export const archivable = (list: Session[]) => list.filter((s) => !s.archivedAt && !s.draft)
