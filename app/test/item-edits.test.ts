// node --test: unsent edits of a plugin item's detail survive a new revision; conflicts only on the same field (ADR 0046).
import { beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { forget, merge, recordChanges, recordEdit, resolve, resetEdits } from '../src/lib/item-edits.ts'

const view = (body = 'Hello', subject = 'Re: Lunch') => ({
  draft: { to: 'a@example.com', cc: '', subject, body },
  actions: { items: { a0: { checked: true, feedback: '' }, a1: { checked: true, feedback: '' } }, note: '' },
  comment: '',
})
beforeEach(resetEdits)

test('edits survive a new revision whose fields did not change', () => {
  const v1 = view()
  const mine = { ...v1, draft: { ...v1.draft, body: 'Hello, gladly.' }, actions: { ...v1.actions, items: { ...v1.actions.items, a1: { checked: false, feedback: 'not this' } } } }
  recordChanges('mails:t1', v1, mine, v1)
  // A revision bump (a sync, an analysis of something else): same server values.
  const { inputs, conflicts } = merge('mails:t1', view())
  assert.equal(inputs.draft.body, 'Hello, gladly.')
  assert.deepEqual(inputs.actions.items.a1, { checked: false, feedback: 'not this' })
  assert.equal(inputs.actions.items.a0.checked, true)
  assert.deepEqual(conflicts, [])
  // Another item is not touched, and switching back finds the edits again.
  assert.equal(merge('mails:t2', view()).inputs.draft.body, 'Hello')
  assert.equal(merge('mails:t1', view()).inputs.draft.body, 'Hello, gladly.')
})

test('the server changing another field shows; the same field changed is a conflict, decided by the user', () => {
  recordEdit('k', ['draft', 'body'], 'Mine', 'Hello')
  // Hermes changed the subject only: taken over, the body stays the user's.
  let r = merge('k', view('Hello', 'Re: Lunch on Friday'))
  assert.equal(r.inputs.draft.subject, 'Re: Lunch on Friday')
  assert.equal(r.inputs.draft.body, 'Mine')
  assert.deepEqual(r.conflicts, [])
  // Hermes changed the body as well: the user's text stays on screen, listed as a conflict.
  r = merge('k', view('Hermes version'))
  assert.equal(r.inputs.draft.body, 'Mine')
  assert.deepEqual(r.conflicts, [{ path: ['draft', 'body'], mine: 'Mine', theirs: 'Hermes version' }])
  // "Keep mine": no conflict any more against that version.
  resolve('k', ['draft', 'body'], 'mine', 'Hermes version')
  r = merge('k', view('Hermes version'))
  assert.equal(r.inputs.draft.body, 'Mine')
  assert.deepEqual(r.conflicts, [])
  // "Take theirs" on the next change.
  r = merge('k', view('Hermes again'))
  assert.equal(r.conflicts.length, 1)
  resolve('k', ['draft', 'body'], 'theirs', 'Hermes again')
  assert.equal(merge('k', view('Hermes again')).inputs.draft.body, 'Hermes again')
})

test('an edit the server adopted is settled; back to the base value is no edit; forget drops a sent text', () => {
  recordEdit('k', ['draft', 'body'], 'Sent text', 'Hello')
  assert.equal(merge('k', view('Sent text')).inputs.draft.body, 'Sent text')
  // Settled: a later change by the server shows without a conflict.
  const r = merge('k', view('Changed later'))
  assert.equal(r.inputs.draft.body, 'Changed later')
  assert.deepEqual(r.conflicts, [])
  recordEdit('k', ['draft', 'cc'], 'b@example.com', '')
  recordEdit('k', ['draft', 'cc'], '', '')
  assert.equal(merge('k', view()).inputs.draft.cc, '')
  recordEdit('k', ['comment'], 'typed', '')
  forget('k', ['comment'])
  assert.equal(merge('k', view()).inputs.comment, '')
})
