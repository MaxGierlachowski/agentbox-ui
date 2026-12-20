// node --test (Node strips the types): which label an outbox entry shows (lib/outbox-label.ts).
// A steered message (mode 'steered', joined the running turn via session.steer) shows the steered-in-progress
// label only while it is actually in flight. Once Hermes marks it lost or failed, the lost/retry status wins:
// MessageView must not keep claiming "wird im laufenden Schritt gelesen" for a message that never arrived.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { outboxLabel, STEERED_LABEL, OUTBOX_LABEL } from '../src/lib/outbox-label.ts'

test('steered + still in flight: the steered label', () => {
  assert.equal(outboxLabel({ mode: 'steered', status: 'waiting' }), STEERED_LABEL)
  assert.equal(outboxLabel({ mode: 'steered', status: 'started' }), STEERED_LABEL)
})

test('steered but lost or failed: the lost/retry label, not the steered label', () => {
  assert.equal(outboxLabel({ mode: 'steered', status: 'lost' }), OUTBOX_LABEL.lost)
  assert.equal(outboxLabel({ mode: 'steered', status: 'failed' }), OUTBOX_LABEL.failed)
})

test('queued (FIFO, not steered): the plain outbox-status label', () => {
  assert.equal(outboxLabel({ mode: 'queued', status: 'waiting' }), OUTBOX_LABEL.waiting)
  assert.equal(outboxLabel({ mode: null, status: 'started' }), OUTBOX_LABEL.started)
})

test('an unknown non-steered status falls back to the raw status string', () => {
  assert.equal(outboxLabel({ mode: null, status: 'weird' }), 'weird')
})

test('a steer that timed out server-side (status "unknown"): a neutral label, not the steered or lost one', () => {
  assert.equal(outboxLabel({ mode: null, status: 'unknown' }), OUTBOX_LABEL.unknown)
  assert.notEqual(outboxLabel({ mode: null, status: 'unknown' }), STEERED_LABEL)
})
