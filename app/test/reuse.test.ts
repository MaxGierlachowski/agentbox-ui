// node --test: structural sharing of refetched data (src/lib/reuse.ts).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { reuse } from '../src/lib/reuse.ts'

test('equal data keeps the previous object, all the way up', () => {
  const prev = { a: { id: 'a', n: 1, tags: ['x'] }, b: { id: 'b', n: 2, tags: [] } }
  const next = JSON.parse(JSON.stringify(prev))
  assert.equal(reuse(prev, next), prev)
})

test('a changed entry is new, its unchanged siblings are kept', () => {
  const prev = { a: { id: 'a', n: 1 }, b: { id: 'b', n: 2 } }
  const out = reuse(prev, { a: { id: 'a', n: 1 }, b: { id: 'b', n: 3 } })
  assert.notEqual(out, prev)
  assert.equal(out.a, prev.a)
  assert.deepEqual(out.b, { id: 'b', n: 3 })
})

test('added and removed keys or items count as a change', () => {
  const prev = { a: 1 } as Record<string, number>
  assert.deepEqual(reuse(prev, { a: 1, b: 2 }), { a: 1, b: 2 })
  assert.deepEqual(reuse({ a: 1, b: undefined }, { a: 1, c: undefined }), { a: 1, c: undefined })
  const list = [{ id: 1 }, { id: 2 }]
  const shorter = reuse(list, [{ id: 1 }])
  assert.notEqual(shorter, list)
  assert.equal(shorter[0], list[0])
})

test('different types are taken from next', () => {
  assert.deepEqual(reuse([1], { 0: 1 }), { 0: 1 })
  assert.equal(reuse(null, 0), 0)
})
