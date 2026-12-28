// iOS page sheets put a screen's composer under the keyboard (components/KeyboardAvoider.tsx).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

test('no screen opens as an iOS page sheet', () => {
  const layout = readFileSync(new URL('../src/app/_layout.tsx', import.meta.url), 'utf8')
  const used = [...layout.matchAll(/presentation: '(\w+)'/g)].map((m) => m[1])
  assert.ok(used.length > 0)
  assert.deepEqual(used.filter((p) => p !== 'fullScreenModal'), [])
})
