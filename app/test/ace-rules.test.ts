// node --test: the owner's rules (short sentence and the text behind it) and the hidden marks of the instructions.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { RULE_IDEAS, parseRule, ruleLine } from '../src/lib/ace-rules.ts'
import { hideMarks, restoreMarks } from '../src/lib/soul-marks.ts'
import { EN } from '../../shared/i18n-en.ts'

test('a rule is one line with its short sentence in front', () => {
  for (const idea of RULE_IDEAS) assert.deepEqual(parseRule(ruleLine(idea)), idea)
  assert.deepEqual(parseRule('Sag immer Du'), { title: 'Sag immer Du', detail: '' })
  assert.equal(ruleLine({ title: 'Kurz.', detail: ' eins\n zwei ' }), '**Kurz.** eins zwei')
})

test('every suggested rule fits a box and is translated', () => {
  for (const idea of RULE_IDEAS) {
    assert.ok(ruleLine(idea).length <= 1000)
    for (const text of [idea.title, idea.detail]) assert.ok((EN as Record<string, string>)[text], text)
  }
})

const SOUL = '<!-- agentbox:soul -->\n# Who you are\nYou are Ace.\n\n<!-- agentbox:generated -->\n# Facts\n- one\n<!-- /agentbox:generated -->\n\n# Rules\n- a\n'

test('marks are hidden and come back where they were', () => {
  assert.ok(!hideMarks(SOUL).includes('<!--'))
  assert.equal(restoreMarks(SOUL, hideMarks(SOUL)), SOUL)
  const edited = hideMarks(SOUL).replace('\n- a\n', '\n- a\n- b\n').replace('- one\n', '').replace('You are Ace.', 'You are Ace, of Mara.')
  assert.equal(restoreMarks(SOUL, edited), SOUL.replace('\n- a\n', '\n- a\n- b\n').replace('- one\n', '').replace('You are Ace.', 'You are Ace, of Mara.'))
})

test('a text written from scratch keeps every mark once and in order', () => {
  const marks = restoreMarks(SOUL, 'All new').split('\n').filter((l) => l.startsWith('<!--'))
  assert.deepEqual(marks, ['<!-- agentbox:soul -->', '<!-- agentbox:generated -->', '<!-- /agentbox:generated -->'])
})
