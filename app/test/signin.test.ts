// node --test: signing in (src/lib/signin.ts): which text is a server, how refusals read, and what leaves the device.
import { afterEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { challengeOf, finishInBrowser, lookUp, serverHost, serverUrl, signIn, SignInError } from '../src/lib/signin.ts'
import { parsePairingLink } from '../../shared/pairing.ts'

const real = globalThis.fetch
afterEach(() => { globalThis.fetch = real })
function answer(status: number, body: unknown, headers = {}) {
  const calls: { url: string; init?: RequestInit }[] = []
  globalThis.fetch = (async (url: string, init?: RequestInit) => { calls.push({ url, init }); return new Response(JSON.stringify(body), { status, headers }) }) as typeof fetch
  return calls
}
const device = { irohId: 'd'.repeat(64), name: 'Mac', kind: 'laptop' as const }

test('a server is a host over https; http only on this machine', () => {
  assert.equal(serverHost(' https://Box.Example.org/hermes?x#y '), 'box.example.org')
  assert.equal(serverHost('box.example.org:8443'), 'box.example.org:8443')
  assert.equal(serverHost('http://localhost:7777'), 'localhost:7777')
  for (const bad of ['http://box.example.org', 'box', '', 'ada@example.com', 'box.example.org evil.com', 'https://a@b.com', 'javascript:alert(1)', 'http://localhost.evil.com']) assert.equal(serverHost(bad), null, bad)
  assert.equal(serverUrl('box.example.org'), 'https://box.example.org')
  assert.equal(serverUrl('localhost:7777'), 'http://localhost:7777')
})

test('the password goes in the body to exactly this server, without cookies and never along a redirect', async () => {
  const calls = answer(200, { person: { name: 'Ada' }, boxes: [] })
  await signIn('app.example.org', ' ada ', 'secret', device)
  assert.equal(calls[0].url, 'https://app.example.org/api/signin')
  assert.equal(calls[0].init?.redirect, 'error')
  assert.equal(calls[0].init?.credentials, 'omit')
  assert.deepEqual(JSON.parse(String(calls[0].init?.body)), { login: 'ada', password: 'secret', device })
})

test('refusals carry their reason; a foreign page is no Agentbox', async () => {
  const reason = (r: string, retryAfter = 0) => (e: unknown) => e instanceof SignInError && e.reason === r && e.retryAfter === retryAfter
  answer(429, { error: 'x', reason: 'wait' }, { 'retry-after': '90' })
  await assert.rejects(signIn('a.org', 'a', 'b', device), reason('wait', 90))
  answer(400, { error: 'x', reason: 'something new' })
  await assert.rejects(signIn('a.org', 'a', 'b', device), reason('failed'))
  answer(502, {})
  await assert.rejects(signIn('a.org', 'a', 'b', device), reason('unreachable'))
  for (const [status, body] of [[404, {}], [200, { v: 2, kind: 'cloud' }], [200, { hello: 1 }]] as const) {
    answer(status, body)
    await assert.rejects(lookUp('a.org'), reason('other'))
  }
  globalThis.fetch = (async () => { throw new TypeError('no network') }) as typeof fetch
  await assert.rejects(lookUp('a.org'), reason('unreachable'))
})

test('the browser way: the known S256 pair, and null while nobody has confirmed', async () => {
  assert.equal(challengeOf('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'), 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM')
  answer(202, { pending: true })
  assert.equal(await finishInBrowser('a.org', 'r1', 'v'), null)
})

test('a link is an invitation only with a code and a whole key', () => {
  const link = `https://app.example.org/#iroh=${'a'.repeat(64)}&base=/hermes&invite=abc&key=`
  assert.deepEqual(parsePairingLink(link + 'E'.repeat(64))?.invite, { code: 'abc', key: 'e'.repeat(64) })
  assert.equal(parsePairingLink(`${link}123`)?.invite, undefined)
  assert.equal(parsePairingLink(`${link}123`)?.unknown, true)
  assert.equal(parsePairingLink(`#iroh=${'a'.repeat(64)}&later=1`)?.unknown, true)
  assert.equal(parsePairingLink(`#iroh=${'a'.repeat(64)}&relay=https://r.example`)?.unknown, undefined)
})
