// node --test (Node strips the types): the box's browser in the phone and desktop app (ADR 0059). What a failed load
// of the page shows (src/lib/box-browser-state.ts), how control is held and handed back, and that the Android build
// allows plain http to 127.0.0.1 only (plugins/with-loopback-cleartext.js). The proxy itself: cargo test in
// modules/expo-iroh/rust/box-browser-proxy.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { BACKGROUND_MS, RENEW_MS, renewing, stateForStatus } from '../src/lib/box-browser-state.ts'

const require = createRequire(import.meta.url)

test('a failed load says why: no right, no browser, or no connection', () => {
  assert.equal(stateForStatus(401), 'forbidden')
  assert.equal(stateForStatus(403), 'forbidden')
  assert.equal(stateForStatus(404), 'stopped')
  for (const s of [0, 500, 502, 503, 504]) assert.equal(stateForStatus(s), 'lost')
})

test('control is taken at once, renewed before the box takes it back, and handed back', (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  const calls: boolean[] = []
  const release = renewing((locked) => calls.push(locked))
  assert.deepEqual(calls, [true])
  // The box takes control back after 15 minutes: renewed well before.
  assert.ok(RENEW_MS < 15 * 60_000 / 2)
  t.mock.timers.tick(RENEW_MS * 3)
  assert.deepEqual(calls, [true, true, true, true])
  release()
  t.mock.timers.tick(RENEW_MS * 3)
  assert.deepEqual(calls, [true, true, true, true, false])
})

test('a long stay in the background hands control back well before the box would', () => {
  assert.ok(BACKGROUND_MS > 0 && BACKGROUND_MS <= RENEW_MS)
})

test('Android: plain http to 127.0.0.1 only, everything else https (debug builds keep the dev server)', () => {
  const { networkSecurityConfig } = require('../plugins/with-loopback-cleartext.js')
  const release = networkSecurityConfig('false') as string
  assert.match(release, /<base-config cleartextTrafficPermitted="false" \/>/)
  const domains = [...release.matchAll(/<domain[^>]*>([^<]+)<\/domain>/g)].map((m) => m[1])
  assert.deepEqual(domains, ['127.0.0.1'])
  assert.match(release, /<domain includeSubdomains="false">127\.0\.0\.1<\/domain>/)
  assert.match(networkSecurityConfig('true'), /<base-config cleartextTrafficPermitted="true" \/>/)
})

test('no WebView gets dataDetectorTypes as a string: on Android that crashes the app when the WebView mounts', () => {
  // react-native-webview hands the prop to the New Architecture's parser unchanged on Android, which reads an array.
  const src = new URL('../src/', import.meta.url)
  const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f))
  const bad = files.filter((f) => /dataDetectorTypes=(["']|\{\s*["'`])/.test(readFileSync(new URL(f, src), 'utf8')))
  assert.deepEqual(bad, [])
})
