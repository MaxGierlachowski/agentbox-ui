// The phone app's copy of the onboarding stage (scene-doc.ts) is compiled from shared/ace: it must not fall behind.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { build, OUT, picture, PICTURE } from '../scripts/onboarding-scene.mjs'
import { EN } from '../../shared/i18n-en.ts'
import { SCENE_EN } from '../../shared/ace/scene-en.ts'
import { sceneText } from '../../shared/ace/scene-text.ts'
import { SPHERE_COLORS, spherePaths } from '../../shared/ace/sphere.ts'

test('scene-doc.ts is up to date with shared/ace (npm run onboarding:scene)', () => {
  assert.equal(fs.readFileSync(OUT, 'utf8'), build())
  assert.equal(fs.readFileSync(PICTURE, 'utf8'), picture())
})

test('scene-en.ts has the words of the app in English', () => {
  const t = (key: string, vars: Record<string, string | number> = {}) => (EN[key] ?? key).replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''))
  assert.deepEqual(SCENE_EN, sceneText('Ace', t))
})

test('the sphere has all three colour groups in one ball, at every size', () => {
  for (const size of [28, 64, 120, 160]) {
    const paths = spherePaths(size, 'dark')
    for (const color of SPHERE_COLORS.dark) {
      const xs = paths.filter((p) => p.color === color).flatMap((p) => [...p.d.matchAll(/M([\d.-]+) /g)].map((m) => Number(m[1])))
      assert.ok(xs.length >= size, `${size}: ${xs.length} points of ${color}`)
      assert.ok(Math.min(...xs) >= -1 && Math.max(...xs) <= size, `${size}: inside its box`)
      const middle = xs.reduce((a, b) => a + b, 0) / xs.length
      assert.ok(Math.abs(middle - size / 2) < size * 0.06, `${size}: ${color} is centred, not a ball of its own`)
    }
  }
})
