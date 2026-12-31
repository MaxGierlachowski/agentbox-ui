// The car's QR code (ADR 0057): what counts as one, what the phone sends and how it reads the car's answer.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { carMessage, readCarAnswer, readCarLink } from '../../shared/car-link.ts'
import { parsePairingLink } from '../../shared/pairing.ts'

const ID = 'ab'.repeat(32)
const SECRET = '0123456789abcdef'.repeat(2)
const RELAY = 'https://euc1-1.relay.n0.iroh.link./'
const PAGE = 'https://maxgierlachowski.github.io/agentbox-ui/car/'
const fragment = (extra: Record<string, string> = {}) => new URLSearchParams({ car: ID, relay: RELAY, name: 'Polestar 4', s: SECRET, ...extra }).toString()

test('the page link, the app link and the bare fragment all read the same', () => {
  const want = { endpointId: ID, relayUrl: RELAY, name: 'Polestar 4', secret: SECRET }
  assert.deepEqual(readCarLink(`${PAGE}#${fragment()}`), want)
  assert.deepEqual(readCarLink(`hermesui://car?${fragment()}`), want)
  assert.deepEqual(readCarLink(`hermesui://car#${fragment()}`), want)
  assert.deepEqual(readCarLink(`  #${fragment()}\n`), want)
  // Upper case hex is the same code.
  assert.equal(readCarLink(`#${fragment({ car: ID.toUpperCase(), s: SECRET.toUpperCase() })}`)?.endpointId, ID)
})

test('no id, a short secret or no parameters at all: not a car', () => {
  assert.equal(readCarLink(''), null)
  assert.equal(readCarLink(PAGE), null)
  assert.equal(readCarLink(ID), null)
  assert.equal(readCarLink(`#${fragment({ car: 'demo' })}`), null)
  assert.equal(readCarLink(`#${fragment({ s: 'abc' })}`), null)
  assert.equal(readCarLink(`#${fragment({ s: 'z'.repeat(32) })}`), null)
  assert.equal(readCarLink(`#car=${ID}`), null)
})

test('a pairing link of a box is no car code, and a car code no pairing link', () => {
  const pairing = `https://agentbox.example/#iroh=${ID}&relay=${encodeURIComponent(RELAY)}&pair=ABCD1234&base=/hermes`
  assert.equal(readCarLink(pairing), null)
  assert.equal(parsePairingLink(`${PAGE}#${fragment()}`), null)
})

test('the name is only a hint: control and direction characters out, cut at 40', () => {
  assert.equal(readCarLink(`#${fragment({ name: 'Pole\u202estar\n\t 4' })}`)?.name, 'Polestar 4')
  assert.equal(readCarLink(`#${fragment({ name: 'x'.repeat(100) })}`)?.name.length, 40)
  assert.equal(readCarLink(`#${fragment({ name: '' })}`)?.name, '')
})

test('a relay that is no https address is left out (the phone then finds the car without the hint)', () => {
  assert.equal(readCarLink(`#${fragment({ relay: 'javascript:alert(1)' })}`)?.relayUrl, undefined)
  assert.equal(readCarLink(`#${fragment({ relay: '' })}`)?.relayUrl, undefined)
})

test('the message carries the secret, the link and the box name; nothing else of the code', () => {
  const car = readCarLink(`#${fragment()}`)!
  const sent = JSON.parse(carMessage(car, 'https://x/#iroh=1&pair=2', 'Box 1'))
  assert.deepEqual(sent, { v: 1, secret: SECRET, link: 'https://x/#iroh=1&pair=2', box: 'Box 1' })
})

test('the car answers ok, a known error, or something unreadable', () => {
  assert.deepEqual(readCarAnswer('{"ok":true}'), { ok: true })
  assert.deepEqual(readCarAnswer('{"ok":false,"error":"secret"}'), { ok: false, error: 'secret' })
  assert.deepEqual(readCarAnswer('{"ok":false,"error":"pair","detail":"HTTP 401"}'), { ok: false, error: 'pair', detail: 'HTTP 401' })
  assert.deepEqual(readCarAnswer('{"ok":false,"error":"rm -rf"}'), { ok: false, error: 'unknown' })
  assert.deepEqual(readCarAnswer('{"ok":"yes"}'), { ok: false, error: 'unknown' })
  assert.deepEqual(readCarAnswer('not json'), { ok: false, error: 'unknown' })
  assert.equal((readCarAnswer(JSON.stringify({ ok: false, error: 'pair', detail: 'x'.repeat(500) })) as { detail: string }).detail.length, 200)
})
