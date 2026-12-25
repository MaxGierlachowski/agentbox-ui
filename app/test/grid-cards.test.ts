// Cards in a wrapping grid must not use `h-full`: the native layout engine (Yoga) takes 100 % of an auto-height cell
// as the height of the whole grid. On an iPad each card was then taller than the screen and the list did not scroll.
// The web lays the same class out as intended, so no browser test shows it.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

for (const file of ['library/Library.tsx', 'artifacts/Artifacts.tsx']) {
  test(`${file}: grid cards grow instead of taking 100 % height`, () => {
    const code = fs.readFileSync(new URL(`../src/components/${file}`, import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '')
    assert.doesNotMatch(code, /\bh-full\b/)
  })
}

// The same for a dialog: `flex-1` has no height in a box that is as high as its content.
test('library/parts.tsx: the body of a dialog shrinks instead of taking flex-1', () => {
  const code = fs.readFileSync(new URL('../src/components/library/parts.tsx', import.meta.url), 'utf8')
  assert.match(code, /<ScrollView className=\{wide && !side \? 'shrink' : 'flex-1'\}/)
})
