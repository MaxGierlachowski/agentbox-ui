// node --test (Node strips the types): the rows of the "new chat" model picker and the value it sends.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_MODEL, decodeChoice, encodeChoice, modelName, olderModels, pickerRows, usableOptions, withLiveModels } from '../src/lib/models.ts'

const OPTIONS = {
  current: { model: 'claude-opus-5-5', provider: 'anthropic' },
  providers: [
    { slug: 'anthropic', name: 'Anthropic', models: ['claude-opus-5-5', 'claude-sonnet-5-5'] },
    { slug: 'openrouter', name: 'OpenRouter', models: ['google/gemini-2.5-pro', 'openai/gpt-5', 'x/y'], limited: { 'openai/gpt-5': '2026-12-04T13:00:00Z', 'x/y': null } },
  ],
}

test('default first, then the models grouped by provider; limited ones marked with their time', () => {
  assert.deepEqual(pickerRows(OPTIONS), [
    { kind: 'default', value: DEFAULT_MODEL, current: 'claude-opus-5-5' },
    { kind: 'provider', name: 'Anthropic' },
    { kind: 'model', value: '["anthropic","claude-opus-5-5"]', model: 'claude-opus-5-5', provider: 'anthropic', limited: false, until: null },
    { kind: 'model', value: '["anthropic","claude-sonnet-5-5"]', model: 'claude-sonnet-5-5', provider: 'anthropic', limited: false, until: null },
    { kind: 'provider', name: 'OpenRouter' },
    { kind: 'model', value: '["openrouter","google/gemini-2.5-pro"]', model: 'google/gemini-2.5-pro', provider: 'openrouter', limited: false, until: null },
    { kind: 'model', value: '["openrouter","openai/gpt-5"]', model: 'openai/gpt-5', provider: 'openrouter', limited: true, until: '2026-12-04T13:00:00Z' },
    { kind: 'model', value: '["openrouter","x/y"]', model: 'x/y', provider: 'openrouter', limited: true, until: null },
  ])
})

test('one provider: no heading; no current model: a plain default', () => {
  const rows = pickerRows({ current: null, providers: [OPTIONS.providers[0]] })
  assert.deepEqual(rows.map((r) => r.kind), ['default', 'model', 'model'])
  assert.deepEqual(rows[0], { kind: 'default', value: DEFAULT_MODEL, current: null })
})

test('the value round-trips to the pair; the default and junk send nothing', () => {
  const pair = { provider: 'openrouter', model: 'google/gemini-2.5-pro' }
  assert.deepEqual(decodeChoice(encodeChoice(pair)), pair)
  assert.equal(decodeChoice(DEFAULT_MODEL), undefined)
  assert.equal(decodeChoice('not json'), undefined)
  assert.equal(decodeChoice('["anthropic"]'), undefined)
  assert.equal(decodeChoice('[1,2]'), undefined)
})

test('a picker only for a list with providers', () => {
  assert.equal(usableOptions(null), null)
  assert.equal(usableOptions({ current: null, providers: [] }), null)
  assert.equal(usableOptions(OPTIONS), OPTIONS)
})

test('Settings → Agents: no default row, the models only', () => {
  const rows = pickerRows(OPTIONS, { withDefault: false })
  assert.equal(rows.filter((r) => r.kind === 'default').length, 0)
  assert.equal(rows[0].kind, 'provider')
  assert.equal(rows.filter((r) => r.kind === 'model').length, 5)
})

test('on a box the live list comes first; a model both lists know keeps the id of the gateway', () => {
  const live = { anthropic: ['claude-opus-5-6', 'claude-sonnet-5-5-20260301'], openai: ['gpt-6.2'] }
  const merged = withLiveModels(OPTIONS, live)
  assert.deepEqual(merged.providers[0].models, ['claude-opus-5-6', 'claude-sonnet-5-5', 'claude-opus-5-5'])
  assert.deepEqual(merged.providers[1], OPTIONS.providers[1])
  assert.equal(withLiveModels(OPTIONS, undefined), OPTIONS)
})

test('models a newer version replaces are marked, per family', () => {
  const ids = ['claude-opus-5-6', 'claude-opus-5-10', 'claude-haiku-5-5', 'claude-3-5-haiku-20241022', 'gpt-6.2-sol', 'gpt-5.2-sol', 'gpt-6.2', 'x/y']
  assert.deepEqual([...olderModels(ids)], ['claude-opus-5-6', 'claude-3-5-haiku-20241022', 'gpt-5.2-sol'])
  const rows = pickerRows({ current: null, providers: [{ slug: 'anthropic', name: 'Anthropic', models: ['claude-opus-5-6', 'claude-opus-5-5'] }] })
  assert.deepEqual(rows.map((r) => r.kind === 'model' && !!r.older), [false, false, true])
})

test('names instead of ids', () => {
  assert.equal(modelName('claude-3-5-haiku-20241022'), 'Claude Haiku 3.5')
  assert.equal(modelName('gpt-6.2-sol'), 'GPT 6.2 Sol')
  assert.equal(modelName('~anthropic/claude-sonnet-latest'), 'Claude Sonnet')
  assert.equal(modelName('google/gemini-2.5-pro'), 'google/gemini-2.5-pro')
})
