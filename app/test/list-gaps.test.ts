// node --test: gaps between the rows of a native FlashList are part of each row, never FlashList's
// ItemSeparatorComponent. In FlashList 2 the separator sits in the cell of the row before it and exists only while
// data[index + 1] does, so it is missing from that row's first measured height when the row was the last one (a
// thread from the cache before an older page came in); the next row then covers it and a message touches the card
// above it (seen on Android in 0.41.0). docs/design.md "Layout".
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const SRC = join(import.meta.dirname, '..', 'src')
const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f)
  return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(f) && !/\.web\.tsx?$/.test(f) ? [p] : []
})

test('no native FlashList takes its row gap from ItemSeparatorComponent', () => {
  const offenders = files(SRC).filter((p) => {
    const s = readFileSync(p, 'utf8')
    return s.includes('@shopify/flash-list') && /ItemSeparatorComponent=\{/.test(s)
  }).map((p) => p.slice(SRC.length + 1))
  assert.deepEqual(offenders, [])
})

test('the chat list: each row carries half the gap above and below, the ends stay at 16', () => {
  const s = readFileSync(join(SRC, 'components/thread/ThreadList.tsx'), 'utf8')
  assert.match(s, /const HALF_GAP = SPACE\.chatGap \/ 2/)
  assert.match(s, /const END = Math\.max\(0, 16 - HALF_GAP\)/)
  assert.match(s, /renderItem=\{\(\{ item \}\) => <View style=\{ROW\}>\{renderRow\(item\)\}<\/View>\}/)
})

test('the board row carries its gap outside the car selection frame', () => {
  const source = readFileSync(join(SRC, 'app/index.tsx'), 'utf8')
  const row = source.slice(source.indexOf('const renderCard ='), source.indexOf('function DoneHeader'))
  assert.match(row, /=>\s*\(?\s*<View className="pb-2\.5">/)
  const card = source.slice(source.indexOf('const ColumnCard ='), source.indexOf('const renderCard ='))
  assert.doesNotMatch(card, /pb-2\.5/)
})
