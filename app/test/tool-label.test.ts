// node --test: the label of a tool row in a chat (lib/tool-label.ts).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { activityText, toolLabel } from '../src/lib/tool-label.ts'
import { EN } from '../../shared/i18n-en.ts'

test('known tools have a label with an English translation', () => {
  assert.equal(EN[toolLabel('terminal')], 'Run a command')
  assert.equal(EN[toolLabel('tool_describe')], 'Look up a tool')
  assert.equal(EN[toolLabel('mcp__paseo__paseo_create_agent')], 'Start a coding agent')
  assert.equal(toolLabel('paseo_create_agent'), toolLabel('mcp__paseo__paseo_create_agent'))
})

test('every label is translated and free of dashes', () => {
  const source = fs.readFileSync(new URL('../src/lib/tool-label.ts', import.meta.url), 'utf8')
  const names = [...source.matchAll(/^ {2}(\w+): '/gm)].map((m) => m[1])
  assert.ok(names.length > 30)
  for (const name of names) {
    const en = EN[toolLabel(name)]
    assert.ok(en, `no English text for ${name}`)
    assert.doesNotMatch(en, /[–—]| - /)
  }
})

test('unknown MCP tools: server and action, the server not repeated', () => {
  assert.equal(toolLabel('mcp__billing__list_invoices'), 'Billing: list invoices')
  assert.equal(toolLabel('mcp__paseo__paseo_list_models'), 'Paseo: list models')
  assert.equal(toolLabel('mcp__Carrot_Tracker__carrot_tracker-get_overview'), 'Carrot Tracker: get overview')
  assert.equal(toolLabel('mcp__github__github'), 'Github: github')
  assert.equal(toolLabel('mcp__agentbox_ui__board_list'), 'Agentbox: board list')
  // A server's own tool is not taken for the built-in one of the same name.
  assert.equal(toolLabel('mcp__notes__memory'), 'Notes: memory')
})

test('other unknown tools: plain words', () => {
  assert.equal(toolLabel('browser_click'), 'Browser click')
  assert.equal(toolLabel('NotebookEdit'), 'Notebook edit')
  assert.equal(toolLabel('constructor'), 'Constructor')
  assert.equal(toolLabel(''), 'Tool')
  assert.equal(toolLabel(undefined), 'Tool')
})

test('the assistant is called Ace', () => {
  assert.equal(toolLabel('mcp__agentbox_ui__hermes_cron_list'), 'Agentbox: Ace cron list')
  assert.equal(toolLabel('mcp__hermes__status'), 'Ace: status')
  assert.equal(toolLabel('HERMES_status'), 'Ace status')
})

test('the live line of a card', () => {
  const say = (s: string) => activityText(s, (key) => key)
  assert.equal(say('🔧 terminal: npm test'), '🔧 Befehl ausführen: npm test')
  assert.equal(say('✓ mcp__billing__list_invoices'), '✓ Billing: list invoices')
  assert.equal(say('⚠️ terminal: failed'), '⚠️ terminal: failed')
  assert.equal(say('Liest 12 Seiten …'), 'Liest 12 Seiten …')
})
