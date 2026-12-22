// node --test: the line diff of the SOUL editor (Settings → Agents, ADR 0042).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { lineDiff } from '../src/lib/line-diff.ts'

test('added, removed and kept lines; long unchanged runs folded', () => {
  const a = ['# Soul', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'end'].join('\n')
  const b = ['# Soul', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'changed end', 'new'].join('\n')
  const d = lineDiff(a, b)
  assert.deepEqual(d.filter((l) => l.op === '-'), [{ op: '-', text: 'end' }])
  assert.deepEqual(d.filter((l) => l.op === '+').map((l) => 'text' in l && l.text), ['changed end', 'new'])
  assert.deepEqual(d[0], { op: '…', skipped: 6 })
  assert.deepEqual(lineDiff('same', 'same'), [{ op: ' ', text: 'same' }])
  assert.deepEqual(lineDiff('', 'x'), [{ op: '+', text: 'x' }, { op: '-', text: '' }])
  assert.equal(lineDiff('a\nb', 'a\nb').every((l) => l.op === ' ' || l.op === '…'), true)
})
