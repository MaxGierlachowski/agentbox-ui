import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isDefaultName, accountAddress, accountId, accountOf, upsertAccount, withAccount } from '../src/lib/accounts.ts'
import { parseTarget } from '../src/lib/notify-target.ts'

const A = 'a'.repeat(64)
const B = 'b'.repeat(64)

test('an account is its backend: relay and token may change, the path prefix is another one', () => {
  assert.equal(accountId({ endpointId: A }), accountId({ kind: 'iroh', endpointId: A, relayUrl: 'https://relay.example' }))
  assert.notEqual(accountId({ endpointId: A }), accountId({ endpointId: A, base: '/hermes' }))
  assert.notEqual(accountId({ endpointId: A }), accountId({ endpointId: B }))
  assert.equal(accountId({ kind: 'http', baseUrl: 'http://127.0.0.1:8787', token: '1' }), accountId({ kind: 'http', baseUrl: 'http://127.0.0.1:8787', token: '2' }))
})

test('new accounts get a free name; a known one keeps its name and place and is reached the new way', () => {
  let list = upsertAccount([], { endpointId: A })
  list = upsertAccount(list, { endpointId: B })
  assert.deepEqual(list.map((a) => a.name), ['Agentbox', 'Agentbox 2'])
  list = upsertAccount(list, { endpointId: A, relayUrl: 'https://relay.example' })
  assert.deepEqual(list.map((a) => a.name), ['Agentbox', 'Agentbox 2'])
  assert.deepEqual(list[0].target, { endpointId: A, relayUrl: 'https://relay.example' })
  assert.equal(upsertAccount(list, { endpointId: A }, '  Arbeit  ')[0].name, 'Arbeit')
})

test('the address tells accounts apart and never shows a token', () => {
  assert.equal(accountAddress({ endpointId: A }), 'aaaaaaaa…')
  assert.equal(accountAddress({ kind: 'http', baseUrl: 'http://127.0.0.1:8787', token: 'secret' }), '127.0.0.1:8787')
})

test('a notification carries its account, and its route stays the same', () => {
  const url = withAccount('#/board/chat-1', accountId({ endpointId: A }))
  assert.equal(accountOf(url), accountId({ endpointId: A }))
  assert.deepEqual(parseTarget(url), parseTarget('#/board/chat-1'))
  assert.equal(accountOf('#/board/chat-1'), null)
})

test('a name nobody picked gives way to the name of the box', () => {
  for (const name of [undefined, '', 'Agentbox', 'Agentbox 2']) assert.equal(isDefaultName(name), true, name)
  for (const name of ['Arbeit', 'Agentbox Büro']) assert.equal(isDefaultName(name), false, name)
})

test('a long web address, cut to the length of a name, still counts as not picked', (t) => {
  const hostname = 'eager-robin.box.agentbox.staging.example.com'
  Object.defineProperty(globalThis, 'location', { value: { hostname }, configurable: true })
  t.after(() => Reflect.deleteProperty(globalThis, 'location'))
  const [account] = upsertAccount([], { kind: 'origin' }, hostname)
  assert.equal(isDefaultName(account.name), true)
})
