// node --test: what the app keeps of connected boxes (ADR 0055), from the pages it loads and the live events.
import { beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import type { BoxMessage, BoxQuestion, ConnectedBox } from '../../shared/boxes.ts'
import { applyBoxes, chatOf, dropQuestion, getBoxes, noticeOf, ofCard, putBoxes, putInbox, putPage, putQuestions, resetBoxes, showBox } from '../src/lib/box-questions.ts'

const question = (id: string, at: number, more: Partial<BoxQuestion> = {}): BoxQuestion => ({
  id, box: 'b1', direction: 'out', kind: 'question', state: 'open', text: `Frage ${id}`, from: { kind: 'ace', name: 'Ace' }, card: null, at, updatedAt: at,
  expiresAt: null, waitsFor: 'there', forMe: false, messages: [], may: { write: true, answer: false, cancel: true }, ...more,
})
const reply = (text: string, at = 90): BoxMessage => ({ id: `m${at}`, at, side: 'there', from: { kind: 'person', name: 'Anna' }, type: 'answer', text })
const ids = (list: BoxQuestion[]) => list.map((q) => q.id)
const chat = () => ids(chatOf(getBoxes().questions, 'b1', getBoxes().pages.b1))
beforeEach(resetBoxes)

test('pages: older ones go on top, a gap stays hidden, a reconnect keeps what is loaded', () => {
  putPage('b1', [question('q9', 9), question('q8', 8)], true)
  // One from the inbox, older than what is loaded: it would stand there without its neighbours.
  putInbox({ open: [question('q2', 2, { direction: 'in', forMe: true, waitsFor: 'here' })], recent: [] })
  assert.deepEqual(chat(), ['q8', 'q9'])
  putPage('b1', [question('q7', 7), question('q2', 2)], false, 8)
  assert.deepEqual(chat(), ['q2', 'q7', 'q8', 'q9'])
  putPage('b1', [question('q10', 10), question('q9', 9)], true)
  assert.deepEqual(chat(), ['q2', 'q7', 'q8', 'q9', 'q10'])
  assert.equal(getBoxes().pages.b1.more, false)
})

test('after a long gap the chat starts again from the newest page', () => {
  putPage('b1', [question('q2', 2), question('q1', 1)], false)
  putPage('b1', [question('q99', 99), question('q98', 98)], true)
  assert.deepEqual(chat(), ['q98', 'q99'])
})

test('a late answer does not overwrite a newer state', () => {
  putQuestions([question('q1', 1, { updatedAt: 5, state: 'answered' })])
  putQuestions([question('q1', 1, { updatedAt: 3 })])
  assert.equal(getBoxes().questions.q1.state, 'answered')
})

test('inbox: a question leaves "needs you" for the history once it is answered', () => {
  const open = question('q1', 1, { direction: 'in', forMe: true, waitsFor: 'here' })
  applyBoxes({ question: open })
  assert.deepEqual(ids(getBoxes().inbox.open), ['q1'])
  applyBoxes({ question: { ...open, forMe: false, waitsFor: null, state: 'answered', updatedAt: 2 } })
  assert.deepEqual([ids(getBoxes().inbox.open), ids(getBoxes().inbox.recent)], [[], ['q1']])
})

test('inbox: a page of old questions does not fill the history', () => {
  putPage('b1', [question('q1', 1, { state: 'answered', waitsFor: null, messages: [reply('Ja')] })], false)
  assert.deepEqual(getBoxes().inbox.recent, [])
})

test('the questions of a card, oldest first', () => {
  const card = { id: 's1', title: '' }
  putQuestions([question('q2', 2, { card }), question('q1', 1, { card }), question('q3', 3)])
  assert.deepEqual(ids(ofCard(getBoxes().questions, 's1')), ['q1', 'q2'])
  dropQuestion('q1')
  assert.deepEqual(ids(ofCard(getBoxes().questions, 's1')), ['q2'])
})

test('a box that is gone closes its chat', () => {
  putBoxes([{ id: 'b1' } as ConnectedBox])
  showBox('b1')
  putBoxes([])
  assert.equal(getBoxes().shown, null)
})

test('notices: asked, asked back, answered; nothing for what waits elsewhere or for others', () => {
  const asked = question('q1', 1, { direction: 'in', forMe: true, waitsFor: 'here' })
  assert.deepEqual(noticeOf(asked, undefined), { kind: 'asks', text: 'Frage q1' })
  assert.equal(noticeOf(asked, asked), null)
  assert.equal(noticeOf({ ...asked, forMe: false }, undefined), null)
  const mine = question('q2', 2)
  assert.deepEqual(noticeOf({ ...mine, forMe: true, messages: [reply('Welcher Anbieter?')] }, mine), { kind: 'back', text: 'Welcher Anbieter?' })
  const answered = { ...mine, state: 'answered' as const, waitsFor: null, messages: [reply('Ja')], may: { write: false, answer: false, cancel: false } }
  assert.deepEqual(noticeOf(answered, mine), { kind: 'answered', text: 'Ja' })
  assert.equal(noticeOf(answered, { ...mine, may: { write: false, answer: false, cancel: false } }), null)
  assert.equal(noticeOf(answered, answered), null)
})
