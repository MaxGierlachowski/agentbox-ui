// What the app knows of connected boxes (ADR 0055): the boxes, their questions, what the inbox shows of them, and which
// chat the Chat tab shows. The live connection feeds it (lib/store.ts), lib/box-actions.ts loads and sends.
// No runtime imports of the app: node --test runs this file as it is (app/test/box-questions.test.ts).
import { useSyncExternalStore } from 'react'
import type { BoxesEvent, BoxMessage, BoxQuestion, ConnectedBox, InboxBoxes } from '../../../shared/boxes.ts'

/** The loaded part of a box's chat: everything from `from` on; `more`: there are older questions. */
type Page = { from: number; more: boolean; loading: boolean }
type State = {
  boxes: ConnectedBox[]
  questions: Record<string, BoxQuestion>
  pages: Record<string, Page>
  inbox: InboxBoxes
  /** The box whose chat the Chat tab shows; null: Ace's. */
  shown: string | null
}
const EMPTY: State = { boxes: [], questions: {}, pages: {}, inbox: { open: [], recent: [] }, shown: null }

let state = EMPTY
const listeners = new Set<() => void>()
const set = (patch: Partial<State>) => { state = { ...state, ...patch }; listeners.forEach((l) => l()) }
export const getBoxes = () => state
export const subscribeBoxes = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }
/** Like useStore: `select` must return the same object for the same state. */
export const useBoxes = <T>(select: (s: State) => T): T => useSyncExternalStore(subscribeBoxes, () => select(state), () => select(state))
export const useBox = (id: string | null | undefined) => useBoxes((s) => s.boxes.find((b) => b.id === id))

/** Another account opens. */
export const resetBoxes = () => set(EMPTY)
export const showBox = (shown: string | null) => { if (shown !== state.shown) set({ shown }) }

/** The last thing the other box said, an answer or a question back. */
export const lastFromThere = (q: BoxQuestion): BoxMessage | undefined => q.messages.findLast((m) => m.side === 'there')
/** When it came in here: the question itself or what the other box said last. */
export const arrivedAt = (q: BoxQuestion) => lastFromThere(q)?.at ?? q.at
/** Belongs into the inbox's history: something came in, and it does not wait for me. */
const isRecent = (q: BoxQuestion) => !q.forMe && (!!lastFromThere(q) || (q.direction === 'in' && !q.waitsFor))

export function putQuestions(list: BoxQuestion[]) {
  const news = list.filter((q) => !(state.questions[q.id]?.updatedAt > q.updatedAt))
  if (!news.length) return
  const without = (known: BoxQuestion[]) => known.filter((x) => !news.some((q) => q.id === x.id))
  const { open, recent } = state.inbox
  // A page of old questions does not push them into the history: only what the inbox already knows, or what is new to it.
  const known = new Set([...open, ...recent].map((q) => q.id))
  set({
    questions: { ...state.questions, ...Object.fromEntries(news.map((q) => [q.id, q])) },
    inbox: {
      open: [...news.filter((q) => q.forMe), ...without(open)].sort((a, b) => b.updatedAt - a.updatedAt),
      recent: [...news.filter((q) => isRecent(q) && known.has(q.id)), ...without(recent)],
    },
  })
}
export function dropQuestion(id: string) {
  const { [id]: _, ...questions } = state.questions
  set({ questions })
}

/** One page of a chat, newest first; without `before` the newest one. */
export function putPage(box: string, list: BoxQuestion[], more: boolean, before?: number) {
  const old = state.pages[box]
  // The newest page again, after the connection was gone: when it reaches what is loaded, older pages stay.
  const joins = !before && old && list.some((q) => q.at >= old.from && state.questions[q.id])
  putQuestions(list)
  const from = list.at(-1)?.at ?? before ?? 0
  set({ pages: { ...state.pages, [box]: joins ? { ...old, loading: false } : { from, more, loading: false } } })
}
export const setPageLoading = (box: string, loading: boolean) => { const page = state.pages[box]; if (page) set({ pages: { ...state.pages, [box]: { ...page, loading } } }) }
/** The questions of a box's chat that are loaded without a gap, oldest first. */
export const chatOf = (questions: State['questions'], box: string, page: Page | undefined) =>
  Object.values(questions).filter((q) => q.box === box && (!page?.more || q.at >= page.from)).sort((a, b) => a.at - b.at)
export const ofCard = (questions: State['questions'], card: string) =>
  Object.values(questions).filter((q) => q.card?.id === card).sort((a, b) => a.at - b.at)

export const putBoxes = (boxes: ConnectedBox[]) => set({ boxes, ...(boxes.some((b) => b.id === state.shown) ? {} : { shown: null }) })
/** The field `boxes` of the inbox; missing on a backend that cannot be connected. */
export function putInbox(inbox: InboxBoxes = EMPTY.inbox) {
  set({ inbox, questions: { ...state.questions, ...Object.fromEntries([...inbox.recent, ...inbox.open].map((q) => [q.id, q])) } })
}

type News = (event: BoxesEvent, before: BoxQuestion | undefined) => void
const news = new Set<News>()
/** Runs for each live event, with the question as it was. */
export const onBoxNews = (run: News) => { news.add(run); return () => { news.delete(run) } }
/** The live event `boxes`. */
export function applyBoxes(event: BoxesEvent) {
  const q = event.question
  const before = q && state.questions[q.id]
  if (event.boxes) putBoxes(event.boxes)
  if (q) {
    // It came in just now: the inbox lists it as soon as it does not wait for me any more.
    if (isRecent(q) && !state.inbox.recent.some((x) => x.id === q.id)) set({ inbox: { ...state.inbox, recent: [q, ...state.inbox.recent] } })
    putQuestions([q])
  }
  news.forEach((run) => run(event, before))
}

export type Notice = { kind: 'asks' | 'answered' | 'back'; text: string }
/** What a live event means for the person here; null: nothing to say. */
export function noticeOf(q: BoxQuestion, before: BoxQuestion | undefined): Notice | null {
  if (q.forMe && !before?.forMe) return q.direction === 'in' && !lastFromThere(q) ? { kind: 'asks', text: q.text } : { kind: q.direction === 'in' ? 'asks' : 'back', text: lastFromThere(q)?.text ?? q.text }
  // Only who could write into it asked it, or looks after all of them.
  const over = q.state === 'answered' || q.state === 'declined'
  return q.direction === 'out' && over && before?.may.write ? { kind: 'answered', text: lastFromThere(q)?.text ?? '' } : null
}
