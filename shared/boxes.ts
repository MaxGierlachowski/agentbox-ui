// Connected boxes (docs/decisions/0055-connected-boxes.md): what the backend tells the app about them, `/api/boxes*` and
// the live event `boxes`. Connecting itself is agentbox's (`/api/box/boxes/*`, app/src/lib/boxes.ts), what two boxes say
// to each other is in peer.ts. Times are unix seconds, as everywhere in this API.
import type { BoxState, PeerMessageType, QuestionState } from './peer.ts'

export type BoxPerson = { id: string; name: string }

/** GET /api/boxes → `{ boxes: ConnectedBox[] }`, for everybody who sees the board; invitations are not in it. */
export type ConnectedBox = {
  id: string
  name: string
  state: Extract<BoxState, 'active' | 'ended'>
  online: boolean | null
  /** It is too old: nothing gets through until it is updated. */
  outdated: boolean
  /** Who is in charge over there, by name, and here. */
  person: string | null
  contact: BoxPerson | null
  /** Questions that are not over, and those of them that wait for me. */
  open: number
  forMe: number
  /** New questions that still fit into the last 24 hours, one number for each direction. */
  left: { out: number; in: number }
}

export type BoxMessage = {
  id: string
  at: number
  /** Which box it comes from. */
  side: 'here' | 'there'
  /** `id` only for people of this box. */
  from: { kind: 'ace' | 'person'; name: string; id?: string }
  type: Exclude<PeerMessageType, 'seen' | 'waiting'>
  text?: string
  decision?: 'yes' | 'no'
  /** On an answer of Ace: who sent what he suggested, or who released what it is made of (then with `released`). */
  by?: string
  released?: boolean
  /** Only `here`, only for whoever may release: ids of the released facts this answer is made of. */
  facts?: string[]
  /** Only `here`: `waiting` until the other box has it, `failed` when it did not take it. */
  delivery?: 'waiting' | 'delivered' | 'failed'
}

/** What Ace suggests. Never leaves this box before somebody sends it, and only who may answer gets it. */
export type BoxDraft = {
  /** `none`: he found nothing. */
  state: 'working' | 'ready' | 'none'
  text: string
  /** For the person alone, is never sent. */
  note: string | null
  /** What could be released with the answer, as one sentence; null: nothing. */
  fact: string | null
}

export type BoxQuestion = {
  id: string
  /** The connection. */
  box: string
  /** `out`: this box asked. */
  direction: 'out' | 'in'
  kind: 'question' | 'decision'
  state: QuestionState
  /** Who asked; `id` only for people of this box. */
  from: { kind: 'ace' | 'person'; name: string; id?: string }
  /** Only `out`: `waiting` until the other box has it, `failed` when it did not take it (then `state` is `cancelled`). */
  delivery?: 'waiting' | 'delivered' | 'failed'
  /** The connection ended while it was open: then `state` is `cancelled`. */
  disconnected?: boolean
  /** The question itself. */
  text: string
  /** `out`: the card Ace works on. `in`: only a title, when the other side let it stand. */
  card: { id: string | null; title: string } | null
  at: number
  updatedAt: number
  /** When it runs out; null once it is over. */
  expiresAt: number | null
  /** Who has to do something: this box or the other one; null when it is over. */
  waitsFor: 'here' | 'there' | null
  /** It waits for me. */
  forMe: boolean
  /** Without the question itself, oldest first. */
  messages: BoxMessage[]
  /** Only `in`, only for who may answer it. */
  draft?: BoxDraft
  /** What I may do with it: write into it, answer it, take it back. */
  may: { write: boolean; answer: boolean; cancel: boolean }
}

/** GET /api/boxes/:id/questions?before=<at>&limit=50, newest first. GET /api/boxes/questions/:id → `{ question }`. */
export type BoxQuestions = { questions: BoxQuestion[]; more: boolean }

/** GET /api/boxes/questions?card=<session id> → `{ questions }`: all of that card, newest first, at most 50. */

/** POST /api/boxes/:id/questions → `{ question }`. `card`: its title goes along unless `hideCard`. */
export type AskBox = { text: string; kind?: BoxQuestion['kind']; card?: string; hideCard?: boolean }
/** POST /api/boxes/questions/:id/messages → `{ question }` */
export type WriteToBox = { text: string }
/**
 * POST /api/boxes/questions/:id/answer → `{ question }`. `send`: an answer in words, `yes` and `no`: a decision, `back`:
 * asks back, `decline`: no answer. `release`: Ace may say this sentence himself from now on.
 */
export type AnswerBox =
  | { action: 'send'; text: string; release?: string }
  | { action: 'yes' | 'no'; text?: string }
  | { action: 'back'; text: string }
  | { action: 'decline' }

/** GET /api/boxes/:id/released → `{ facts }`. POST `{ text }` and PATCH …/:fact `{ text }` → `{ fact }`. DELETE → `{ ok }`. */
export type ReleasedFact = {
  id: string
  text: string
  at: number
  by: BoxPerson | null
  /** How often Ace answered with it, and when last. */
  used: { times: number; last: number | null }
}
export const FACT_LIMITS = { text: 500, facts: 200 } as const

/** The field `boxes` of GET /api/inbox and of the live event `inbox`: what waits for me, then what came in lately. */
export type InboxBoxes = { open: BoxQuestion[]; recent: BoxQuestion[] }

/** Live event `boxes`, built for each person. */
export type BoxesEvent = { boxes?: ConnectedBox[]; question?: BoxQuestion }

/** `code` of an error of these routes, next to `error`: 409, only `not_found` is a 404. */
export type BoxErrorCode = 'missing_right' | 'not_found' | 'ended' | 'over' | 'limit' | 'too_long' | 'ace_turns'
