import assert from 'node:assert/strict'
import { test } from 'node:test'
import { answersBetween, timeOf } from '../src/lib/answers.ts'
import { groupSessions } from '../src/lib/board.ts'
import type { CardHistory, Session, ThreadMessage } from '../../shared/types.ts'

const entry = (at: number, action: CardHistory['action']): CardHistory => ({ at, action, target: null, by: { kind: 'person', id: 'p', name: 'Mara' } })

test('answers stand between the messages they were given between, the newest first', () => {
  const history = [entry(5, 'approved'), entry(10, 'created'), entry(12, 'denied'), entry(15, 'answered'), entry(20, 'approved')]
  assert.deepEqual(answersBetween(history, 10, 20).map((e) => e.at), [15, 12])
  assert.deepEqual(answersBetween(history, 20, Infinity).map((e) => e.at), [20])
})

test('a message without a time counts as the one before it', () => {
  const messages = [{ ts: 7 }, {}, {}] as ThreadMessage[]
  assert.deepEqual([0, 1, 2].map((i) => timeOf(messages, i)), [7, 7, 7])
  assert.equal(timeOf([{}] as ThreadMessage[], 0), 0)
})

test('the board filter keeps the cards somebody created or is in charge of', () => {
  const card = (id: string, createdBy?: string, assignee?: string) => ({ id, column: 'new', updatedAt: 1, createdBy, assignee }) as Session
  const cards = { a: card('a', 'mara', 'diana'), b: card('b', 'diana', 'mara'), c: card('c', 'diana', 'diana'), d: card('d') }
  const shown = (person: string | null) => groupSessions(cards, false, null, { person }).lists.new.map((s) => s.id).sort().join('')
  assert.deepEqual([shown('mara'), shown('diana'), shown(null)], ['ab', 'abc', 'abcd'])
})
