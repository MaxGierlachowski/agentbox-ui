// Where the answers to approvals and questions (lib/card-history.ts) belong in a chat.
import type { CardHistory, ThreadMessage } from '../../../shared/types.ts'

const ANSWERS: CardHistory['action'][] = ['approved', 'denied', 'answered']

/** The answers given between two messages of a chat, newest first: after `from` (a message's time), before `to`. */
export const answersBetween = (entries: CardHistory[], from: number, to: number) =>
  entries.filter((e) => ANSWERS.includes(e.action) && e.at >= from && e.at < to).reverse()

/** Messages without a time stand where the one before them does. */
export const timeOf = (messages: ThreadMessage[], i: number): number => { while (i >= 0 && !messages[i].ts) i--; return i < 0 ? 0 : messages[i].ts! }
