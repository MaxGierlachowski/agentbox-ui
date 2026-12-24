// node --test: when the phone app offers an update (lib/app-update-core.ts).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { AppUpdater, appStoreOffer, compareVersions, lookupUrl, playOffer, snoozed, sourceOf, testFlightOffer, withLater, type Installed, type UpdaterDeps } from '../src/lib/app-update-core.ts'

const HOUR = 3600_000
const NOW = Date.parse('2026-12-24T12:00:00Z')
const me = (p: Partial<Installed> = {}): Installed => ({ source: 'testflight', id: 'com.example.app', version: '0.20.0', build: '190', country: 'DE', osVersion: '26.1', ...p })
const feed = (p: object = {}) => ({ bundleId: 'com.example.app', appId: '123', version: '0.21.0', build: 191, minOs: '16.4', expires: '2027-03-01T00:00:00Z', ...p })
const store = (p: object = {}) => ({ resultCount: 1, results: [{ bundleId: 'com.example.app', trackId: 123, version: '0.21.0', minimumOsVersion: '16.4', ...p }] })

test('versions compare by number, not by text; anything else is not comparable', () => {
  assert.ok(compareVersions('0.10.0', '0.9.9') > 0)
  assert.ok(compareVersions('190', '1000') < 0)
  assert.equal(compareVersions('1.2', '1.2.0'), 0)
  assert.ok(Number.isNaN(compareVersions('1.2-rc.1', '1.2')))
  assert.ok(Number.isNaN(compareVersions('', '1')))
})

test('the source: only installs by the stores themselves count', () => {
  assert.equal(sourceOf('android', 'com.android.vending'), 'play')
  for (const other of ['', 'com.google.android.packageinstaller', 'com.android.chrome', 'org.fdroid.fdroid']) assert.equal(sourceOf('android', other), 'other')
  assert.equal(sourceOf('ios', 'sandboxReceipt'), 'testflight')
  assert.equal(sourceOf('ios', 'receipt'), 'appstore')
  for (const other of ['', 'provisioned', 'simulator']) assert.equal(sourceOf('ios', other), 'other')
  assert.equal(sourceOf('web', 'receipt'), 'other')
})

test('TestFlight: a higher build of this very app that runs here and has not expired', () => {
  assert.equal(testFlightOffer(feed(), me(), NOW)?.key, 'testflight:191')
  assert.match(testFlightOffer(feed(), me(), NOW)!.urls[0], /^itms-beta:.*\/123$/)
  assert.equal(testFlightOffer(feed({ build: 190 }), me(), NOW), null)
  assert.equal(testFlightOffer(feed({ build: 99 }), me(), NOW), null)
  assert.equal(testFlightOffer(feed({ bundleId: 'com.example.fork' }), me(), NOW), null)
  assert.equal(testFlightOffer(feed({ minOs: '27.0' }), me(), NOW), null)
  assert.equal(testFlightOffer(feed({ expires: '2026-12-01T00:00:00Z' }), me(), NOW), null)
  assert.equal(testFlightOffer(feed({ appId: '1/../evil' }), me(), NOW), null)
  for (const broken of [null, 'x', [], {}]) assert.equal(testFlightOffer(broken, me(), NOW), null)
})

test('App Store: the storefront\'s version; not published = no offer', () => {
  const i = me({ source: 'appstore' })
  assert.equal(lookupUrl(i), 'https://itunes.apple.com/lookup?bundleId=com.example.app&country=de')
  assert.equal(lookupUrl({ ...i, country: '' }), 'https://itunes.apple.com/lookup?bundleId=com.example.app')
  assert.equal(appStoreOffer({ resultCount: 0, results: [] }, i), null)
  assert.equal(appStoreOffer(store(), i)?.key, 'appstore:0.21.0')
  assert.equal(appStoreOffer(store({ version: '0.20.0' }), i), null)
  assert.equal(appStoreOffer(store({ version: '0.9.0' }), i), null)
  assert.equal(appStoreOffer(store({ minimumOsVersion: '27.0' }), i), null)
  assert.equal(appStoreOffer(store({ bundleId: 'com.example.other' }), i), null)
  for (const broken of [null, 'x', {}, { results: [null] }]) assert.equal(appStoreOffer(broken, i), null)
})

test('"Later" holds for a day and for that version only', () => {
  const later = withLater({ 'testflight:189': NOW - 30 * HOUR }, 'testflight:191', NOW)
  assert.deepEqual(later, { 'testflight:191': NOW })
  assert.ok(snoozed(later, 'testflight:191', NOW + 23 * HOUR))
  assert.ok(!snoozed(later, 'testflight:191', NOW + 24 * HOUR))
  assert.ok(!snoozed(later, 'testflight:192', NOW))
  assert.ok(!snoozed(later, 'testflight:191', NOW - HOUR), 'the clock was set back: not muted for good')
})

function rig(over: Partial<UpdaterDeps> = {}, source: Installed['source'] = 'testflight') {
  const s = { now: NOW, saved: null as string | null, opened: [] as string[], calls: [] as string[] }
  const deps: UpdaterDeps = {
    installed: async () => me({ source }), feedUrl: 'https://example.com/testflight.json',
    getJson: async (url) => { s.calls.push(url); return url.includes('itunes') ? store() : feed() },
    checkPlay: async () => { s.calls.push('checkPlay'); return { state: 'available', build: 35 } },
    startPlay: async () => { s.calls.push('startPlay'); return 'accepted' },
    completePlay: async () => { s.calls.push('completePlay') },
    open: async (url) => { s.opened.push(url) },
    load: async () => s.saved, save: async (v) => { s.saved = v }, now: () => s.now, ...over,
  }
  const make = () => new AppUpdater(deps, () => {})
  return { s, make, u: make() }
}

test('TestFlight: found, asked, "Later" survives a restart of the app, asked again a day later', async () => {
  const { s, u, make } = rig()
  await u.check()
  assert.equal(u.sheet, null, 'never by itself: the screen decides when')
  await u.present()
  assert.equal(u.sheet?.build, '191')
  await u.dismiss()
  assert.equal(u.sheet, null)

  const next = make()
  await next.check()
  assert.equal(next.offer, null)
  s.now += 24 * HOUR
  await next.check()
  assert.equal(next.offer?.build, '191')
  await next.present()
  await next.accept()
  assert.deepEqual(s.opened, ['itms-beta://beta.itunes.apple.com/v1/app/123'])
  assert.equal(next.sheet, null)
})

test('coming back to the app does not look again at once; a failed look does not count', async () => {
  let online = false
  const { s, u } = rig({ getJson: async () => { s.calls.push('get'); if (!online) throw new Error('offline'); return feed() } })
  await u.check()
  assert.equal(u.offer, null)
  online = true
  await u.check()
  await u.check()
  assert.equal(s.calls.length, 2)
  s.now += 15 * 60_000
  await u.check()
  assert.equal(s.calls.length, 3)
})

test('without the TestFlight app the web address opens', async () => {
  const opened: string[] = []
  const { u } = rig({ open: async (url) => { if (!url.startsWith('https:')) throw new Error('no app'); opened.push(url) } })
  await u.check(); await u.present(); await u.accept()
  assert.deepEqual(opened, ['https://beta.itunes.apple.com/v1/app/123'])
})

test('Google Play: Google\'s dialog instead of our sheet, once a day, then the restart', async () => {
  const { s, u } = rig({}, 'play')
  await u.check()
  assert.equal(u.offer?.kind, 'play')
  await u.present()
  assert.equal(u.sheet, null)
  assert.deepEqual(s.calls, ['checkPlay', 'startPlay'])
  s.now += HOUR
  await u.check()
  assert.equal(u.offer, null, 'Google\'s dialog was answered an hour ago')

  await u.downloaded(35)
  assert.equal(u.offer?.kind, 'restart')
  await u.present()
  assert.equal(u.sheet?.kind, 'restart')
  await u.accept()
  assert.equal(s.calls.at(-1), 'completePlay')
  await u.downloaded(35)
  assert.equal(u.offer, null)
})

test('Google Play fails or has nothing: silent', async () => {
  const failing = rig({ checkPlay: async () => { throw new Error('ERROR_APP_NOT_OWNED') } }, 'play')
  await failing.u.check()
  assert.equal(failing.u.offer, null)
  const start = rig({ startPlay: async () => { throw new Error('no activity') } }, 'play')
  await start.u.check(); await start.u.present()
  assert.equal(start.u.sheet, null)
  assert.equal(playOffer({ state: 'none', build: 35 }), null)
})

test('an APK from GitHub, a debug build and a build without a feed ask nobody and contact nobody', async () => {
  for (const r of [rig({}, 'other'), rig({ feedUrl: '' })]) {
    await r.u.check()
    assert.equal(r.u.offer, null)
    assert.deepEqual(r.s.calls, [])
  }
})
