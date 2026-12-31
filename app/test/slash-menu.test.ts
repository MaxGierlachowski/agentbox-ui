// node --test (Node strips the types): the menu behind "/" in a chat (src/lib/slash-menu.ts).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { filterCommands, pickedText, slashQuery } from '../src/lib/slash-menu.ts'
import type { SlashCommand } from '../../shared/types.ts'

const COMMANDS: SlashCommand[] = [
  { name: 'daily-plan', description: 'Sort the day.', kind: 'shortcut' },
  { name: 'plan-trip', description: 'Compare routes.', kind: 'skill' },
  { name: 'release-notes', description: 'Write what changed.', kind: 'skill' },
  { name: 'plan', description: 'Write a plan first.', kind: 'command' },
  { name: 'status', description: 'Model and context of this chat, no plan.', kind: 'command' },
]
const names = (query: string) => filterCommands(COMMANDS, query).map((command) => command.name)

test('open only while the name is typed at the start of the field', () => {
  assert.equal(slashQuery('/'), '')
  assert.equal(slashQuery('/Pla'), 'pla')
  for (const text of ['', 'plan', ' /plan', '/plan ', '/plan the week', '/home/me', 'see /plan', '/plan\n']) assert.equal(slashQuery(text), null, JSON.stringify(text))
})

test('no query: everything in the order of the backend', () => assert.deepEqual(names(''), COMMANDS.map((command) => command.name)))

test('filter: the exact name, then shortcuts, then names, then descriptions', () => {
  assert.deepEqual(names('plan'), ['plan', 'daily-plan', 'plan-trip', 'status'])
  assert.deepEqual(names('pla'), ['daily-plan', 'plan-trip', 'plan', 'status'])
  assert.deepEqual(names('changed'), ['release-notes'])
  assert.deepEqual(names('hat'), [], 'only from the start of a word in a description')
  assert.deepEqual(names('nothing'), [])
})

test('a pick leaves room for further words and closes the menu', () => {
  assert.equal(pickedText(COMMANDS[0]), '/daily-plan ')
  assert.equal(slashQuery(pickedText(COMMANDS[0])), null)
})
