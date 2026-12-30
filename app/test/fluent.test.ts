// node --test: dictated words flow into the field (lib/fluent.ts).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fluent } from '../src/lib/fluent.ts'

const setup = (t: { mock: { timers: { enable(o: object): void } } }) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const seen: string[] = []
  return { seen, text: fluent((s) => { seen.push(s) }) }
}

test('a burst appears word by word, the first word at once', (t) => {
  const { seen, text } = setup(t)
  text.push('Bitte fass den Bericht')
  assert.deepEqual(seen, ['Bitte'])
  for (let i = 0; i < 4; i++) t.mock.timers.tick(60)
  assert.deepEqual(seen, ['Bitte', 'Bitte fass', 'Bitte fass den', 'Bitte fass den Bericht'])
})

test('many reports within one step are one update, the newest', (t) => {
  const { seen, text } = setup(t)
  text.push('Hallo')
  for (const s of ['Hallo W', 'Hallo We', 'Hallo Welt']) text.push(s)
  assert.deepEqual(seen, ['Hallo'])
  t.mock.timers.tick(60)
  assert.deepEqual(seen, ['Hallo', 'Hallo Welt'])
})

test('a correction replaces the words on screen, and nothing is reported twice', (t) => {
  const { seen, text } = setup(t)
  text.push('der Bär')
  t.mock.timers.tick(600)
  text.push('der Bericht')
  t.mock.timers.tick(600)
  text.push('der Bericht')
  t.mock.timers.tick(600)
  assert.deepEqual(seen, ['der', 'der Bär', 'der Bericht'])
})

test('the end shows everything at once; after a cancel nothing comes', (t) => {
  const { seen, text } = setup(t)
  text.push('eins zwei drei vier')
  text.flush()
  assert.equal(seen.at(-1), 'eins zwei drei vier')
  text.push('eins zwei drei vier fünf sechs')
  text.drop()
  const count = seen.length
  t.mock.timers.tick(1000)
  assert.equal(seen.length, count)
})
