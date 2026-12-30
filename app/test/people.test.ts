import assert from 'node:assert/strict'
import { test } from 'node:test'
import { initials } from '../src/lib/initials.ts'
import { patient } from '../src/lib/sync.ts'

test('initials are the first letters of the first and the last name', () => {
  assert.deepEqual(['Mara', 'mara klein', ' Anna Maria von Berg ', 'Élodie', '🦊 Fox', ''].map(initials), ['M', 'MK', 'AB', 'É', '🦊F', ''])
})

test('a box that lets the device in a moment later is waited for', async () => {
  let tries = 0
  const answer = await patient(async () => { if (++tries < 3) throw new Error('not yet'); return 'in' }, () => false, 1000, 1)
  assert.deepEqual([answer, tries], ['in', 3])
})

test('waiting ends with the last error, at once when it is final', async () => {
  await assert.rejects(patient(async () => { throw new Error('gone') }, () => false, 20, 5), /gone/)
  let tries = 0
  await assert.rejects(patient(async () => { tries++; throw new Error('no') }, () => true, 1000, 1), /no/)
  assert.equal(tries, 1)
})
