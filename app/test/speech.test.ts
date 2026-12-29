import { test } from 'node:test'
import assert from 'node:assert/strict'
import { speechChunks, speechLanguage } from '../../shared/speech.ts'

test('speech keeps prose and link labels and skips code, destinations and shell commands', () => {
  const answer = ['**Ready**. Open [the report](https://example.com).', '```sh', 'npm test', '```', 'git status', 'https://example.com', 'All done.'].join('\n')
  assert.deepEqual(speechChunks(answer), ['Ready.', 'Open the report.', 'All done.'])
  assert.deepEqual(speechChunks('~~~\ntool output'), [])
})

test('long answers play to the last word in bounded chunks', () => {
  const text = 'One more sentence. '.repeat(100) + 'Word '.repeat(100) + 'Done.'
  const chunks = speechChunks(text)
  assert.ok(chunks.every((part) => part.length <= 220))
  assert.equal(chunks.join(' '), text)
  assert.equal(speechLanguage('Die Änderung ist fertig.', 'en'), 'de')
  assert.equal(speechLanguage('The report is ready.', 'de'), 'en')
})

test('speech preserves file names and nested list prose', () => {
  assert.deepEqual(speechChunks('Open `README.md`.\n- Details\n    - The report is ready.'), ['Open README.md.', 'Details The report is ready.'])
})
