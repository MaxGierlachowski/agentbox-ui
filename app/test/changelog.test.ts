// The changelog in Settings → About (lib/changelog.ts) covers every release of CHANGELOG.md, up to the current version.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { RELEASES } from '../src/lib/changelog.ts'

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')

test('the same versions and dates as CHANGELOG.md, in the same order', () => {
  const headings = [...read('CHANGELOG.md').matchAll(/^## (\d+\.\d+\.\d+) – (\d{4}-\d\d-\d\d)$/gm)]
  assert.deepEqual(RELEASES.map((r) => `${r.version} ${r.date}`), headings.map(([, version, date]) => `${version} ${date}`))
})

test('the current version has its entry', () => {
  const version: string = JSON.parse(read('package.json')).version
  assert.equal(RELEASES[0].version, version.replace(/-rc\.\d+$/, ''))
})

test('every release says something, in German and English', () => {
  for (const r of RELEASES) {
    const lines = [...(r.added ?? []), ...(r.settings ?? []), ...(r.fixed ?? [])]
    assert.ok(lines.length > 0, r.version)
    for (const [de, en] of lines) assert.ok(de.trim() && en.trim(), r.version)
  }
})
