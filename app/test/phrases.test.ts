// node --test: a dictation cut into parts for a speech to text without streaming (lib/phrases.ts).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Phrases, RATE, wav } from '../src/lib/phrases.ts'

const piece = (level: number) => new Float32Array(RATE / 10).fill(level)
const speak = (p: Phrases, seconds: number, level = 0.2) => { for (let i = 0; i < seconds * 10; i++) p.push(piece(level)) }
const seconds = (part?: Float32Array[]) => (part ?? []).reduce((n, x) => n + x.length, 0) / RATE

test('a short pause does not cut, a pause after 12 seconds does', () => {
  const p = new Phrases()
  speak(p, 0.2, 0.001)
  speak(p, 5)
  speak(p, 1, 0.001)
  assert.equal(p.next(), undefined)
  speak(p, 8)
  speak(p, 0.5, 0.001)
  assert.ok(Math.abs(seconds(p.next()) - 14.7) < 0.01)
  assert.equal(p.current(), undefined)
})

test('without a pause no part reaches the 30 second window, and nothing is lost', () => {
  const p = new Phrases()
  speak(p, 0.2, 0.001)
  speak(p, 70)
  p.close()
  const parts = [p.next(), p.next(), p.next()].map(seconds)
  assert.ok(parts.every((s) => s <= 28))
  assert.ok(Math.abs(parts.reduce((a, b) => a + b) - 70.2) < 0.01)
})

test('silence is never transcribed', () => {
  const p = new Phrases()
  speak(p, 40, 0.001)
  p.close()
  assert.equal(p.next(), undefined)
})

test('the WAV header matches its samples', () => {
  const bytes = wav([piece(1), piece(-1)])
  const view = new DataView(bytes.buffer)
  assert.equal(bytes.length, 44 + 3200 * 2)
  assert.equal(new TextDecoder().decode(bytes.slice(0, 4)), 'RIFF')
  assert.equal(view.getUint32(40, true), 6400)
  assert.equal(view.getInt16(44, true), 32767)
})
