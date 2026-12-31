// Loads and sends for connected boxes: lib/boxes.ts asks the backend, lib/box-questions.ts keeps the answer.
import type { AnswerBox, AskBox, BoxMessage, BoxQuestion, ConnectedBox } from '@shared/boxes'
import { dropQuestion, getBoxes, onBoxNews, putBoxes, putPage, putQuestions, setPageLoading } from './box-questions'
import { boxChats, boxProblem, problemOf } from './boxes'
import { getMe } from './me'
import { toast } from './store'

const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err))
/** Runs it; when that fails, says why and answers false. */
async function attempt(box: string, run: () => Promise<unknown>) {
  try { await run(); return true } catch (err) {
    toast(boxProblem(problemOf(err), box) ?? messageOf(err), 'error')
    return false
  }
}

/** The boxes, and again the chats that are loaded: after connecting and whenever the live connection comes back. */
export async function loadBoxes() {
  const boxes = await boxChats.list().catch(() => null)
  if (!boxes) return
  putBoxes(boxes)
  await Promise.all(Object.keys(getBoxes().pages).map((id) => loadChat(id)))
}
export async function loadChat(box: string) {
  const page = await boxChats.questions(box).catch(() => null)
  if (page) putPage(box, page.questions, page.more)
}
/** `beforePrepend`: runs right before the page lands, for the list's place. */
export async function loadOlder(box: string, beforePrepend: () => void) {
  const page = getBoxes().pages[box]
  if (!page?.more || page.loading) return
  setPageLoading(box, true)
  const older = await boxChats.questions(box, page.from).catch(() => null)
  if (older) { beforePrepend(); putPage(box, older.questions, older.more, page.from) }
  else setPageLoading(box, false)
}
/** One question; false: there is none (any more). */
export async function loadQuestion(id: string) {
  try { putQuestions([await boxChats.question(id)]); return true } catch (err) { return problemOf(err) !== 'not_found' }
}
export const loadCardQuestions = (card: string) => boxChats.ofCard(card).then(putQuestions, () => {})

// A connection that ended closes its questions without an event for each of them.
onBoxNews(({ boxes }) => {
  for (const b of boxes ?? []) if (b.state === 'ended' && Object.values(getBoxes().questions).some((q) => q.box === b.id && q.waitsFor)) loadChat(b.id)
})

let count = 0
const mine = (text: string): BoxMessage => {
  const me = getMe()
  return { id: `local:${++count}`, at: Date.now() / 1000, side: 'here', from: { kind: 'person', name: me?.name ?? '', ...(me ? { id: me.id } : {}) }, type: 'text', text, delivery: 'waiting' }
}
export const isLocal = (id: string) => id.startsWith('local:')

/** Asks the other box; the question is on screen at once. */
export async function askBox(box: ConnectedBox, ask: AskBox) {
  const { id, at, from } = mine(ask.text)
  putQuestions([{
    id, box: box.id, direction: 'out', kind: 'question', state: 'open', text: ask.text, from, card: null, at, updatedAt: at, expiresAt: null,
    waitsFor: 'there', forMe: false, messages: [], delivery: 'waiting', may: { write: false, answer: false, cancel: false },
  }])
  const ok = await attempt(box.name, async () => putQuestions([await boxChats.ask(box.id, ask)]))
  dropQuestion(id)
  return ok
}
/** Writes into a question; the message is on screen at once. */
export async function writeToBox(q: BoxQuestion, box: string, text: string) {
  const message = mine(text)
  putQuestions([{ ...q, messages: [...q.messages, message] }])
  const ok = await attempt(box, async () => putQuestions([await boxChats.write(q.id, text)]))
  const now = getBoxes().questions[q.id]
  if (now?.messages.includes(message)) putQuestions([{ ...now, messages: now.messages.filter((m) => m !== message) }])
  return ok
}
export const answerBox = (q: BoxQuestion, box: string, answer: AnswerBox) => attempt(box, async () => putQuestions([await boxChats.answer(q.id, answer)]))
export const withdrawQuestion = (q: BoxQuestion, box: string) => attempt(box, async () => putQuestions([await boxChats.cancel(q.id)]))
