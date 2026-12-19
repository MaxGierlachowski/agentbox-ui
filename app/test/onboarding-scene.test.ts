// The phone app's copy of the onboarding stage (scene-doc.ts) is compiled from scene.ts: it must not fall behind.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { build, OUT } from '../scripts/onboarding-scene.mjs'

test('scene-doc.ts is up to date with scene.ts (npm run onboarding:scene)', () => {
  assert.equal(fs.readFileSync(OUT, 'utf8'), build())
})
