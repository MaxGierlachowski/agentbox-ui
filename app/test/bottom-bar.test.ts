// node --test (Node strips the types): the phone's bottom bar, four home tabs plus one Plugins tab (src/lib/bottom-bar.ts).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pluginTabHints, splitBottomBar } from '../src/lib/bottom-bar.ts'

const HOME = [
  { id: 'board', label: 'Board' },
  { id: 'chat', label: 'Chat' },
  { id: 'inbox', label: 'Inbox' },
  { id: 'library', label: 'Skills & MCPs' },
]
const plugin = (plugin: string, tab: string, label: string) => ({ id: tab === plugin ? `plugin:${plugin}` : `plugin:${plugin}.${tab}`, label, plugin })
/** The bar as it renders: the home tabs, then "Plugins" once there is a plugin tab. */
const bar = (tabs: { id: string; label: string; plugin?: string }[]) => {
  const { main, plugins } = splitBottomBar(tabs)
  return [...main.map((x) => x.id), ...(plugins.length ? ['plugins'] : [])]
}

test('no plugins: the four home tabs, no Plugins tab', () => {
  assert.deepEqual(bar(HOME), ['board', 'chat', 'inbox', 'library'])
  assert.deepEqual(splitBottomBar(HOME).plugins, [])
})

test('one plugin tab: still five tabs, the plugin sits in the sheet', () => {
  const tabs = [...HOME, plugin('mails', 'mails', 'Mails')]
  assert.deepEqual(bar(tabs), ['board', 'chat', 'inbox', 'library', 'plugins'])
  assert.deepEqual(splitBottomBar(tabs).plugins.map((x) => x.id), ['plugin:mails'])
})

test('n plugin tabs: five tabs; the sheet keeps the catalog order', () => {
  const extra = [plugin('mails', 'mails', 'Mails'), plugin('example', 'example', 'Example'), plugin('tools', 'tools', 'Tools'), plugin('tools', 'second', 'Second'), plugin('plane', 'plane', 'Plane')]
  const tabs = [...HOME, ...extra]
  assert.equal(bar(tabs).length, 5)
  assert.deepEqual(splitBottomBar(tabs).main, HOME)
  assert.deepEqual(splitBottomBar(tabs).plugins.map((x) => x.id), extra.map((x) => x.id))
})

test('the plugin name is a row hint only where one plugin has several tabs', () => {
  const tabs = [plugin('mails', 'mails', 'Mails'), plugin('tools', 'tools', 'Tools'), plugin('tools', 'second', 'Second')]
  assert.deepEqual(pluginTabHints(tabs, { mails: 'Mails', tools: 'Toolbox' }), { 'plugin:mails': undefined, 'plugin:tools': 'Toolbox', 'plugin:tools.second': 'Toolbox' })
  // Unknown name (catalog not loaded): the plugin id.
  assert.equal(pluginTabHints(tabs, {})['plugin:tools'], 'tools')
})
