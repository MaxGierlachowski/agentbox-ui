// Update prompts of the native phone / tablet app (docs/app-updates.md), without platform imports: where this copy
// came from, whether a newer version is out there, and when to ask. Unit-tested with node --test
// (app/test/app-update.test.ts); lib/app-update.ts wires it to the native module, the network and storage.

export type Source = 'play' | 'testflight' | 'appstore' | 'other'

/** Only an installation by the store itself is asked: an APK from GitHub, a debug or an ad hoc build is 'other'. */
export function sourceOf(os: string, origin: string): Source {
  if (os === 'android') return origin === 'com.android.vending' ? 'play' : 'other'
  if (os === 'ios') return origin === 'sandboxReceipt' ? 'testflight' : origin === 'receipt' ? 'appstore' : 'other'
  return 'other'
}

/** Dotted numbers ("0.20.0", "26.1"): negative when a < b. NaN when one of them is something else. */
export function compareVersions(a: string, b: string): number {
  const parse = (v: string) => (/^\d+(\.\d+)*$/.test(v) ? v.split('.').map(Number) : null)
  const x = parse(a)
  const y = parse(b)
  if (!x || !y) return NaN
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0)
    if (d) return d
  }
  return 0
}

export type Installed = { source: Source; id: string; version: string; build: string; country: string; osVersion: string }

/** kind restart: Google Play has the update downloaded, the app only has to start again. */
export type Offer = { kind: 'play' | 'restart' | 'testflight' | 'appstore'; key: string; version: string; build: string; urls: string[] }

type Json = Record<string, unknown>
const text = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '')
const runsOn = (min: string, os: string) => !min || !(compareVersions(os, min) < 0)

export const lookupUrl = (i: Installed) =>
  `https://itunes.apple.com/lookup?bundleId=${encodeURIComponent(i.id)}${i.country ? `&country=${i.country.toLowerCase()}` : ''}`

/** Apple's lookup: { resultCount, results: [{ bundleId, version, trackId, minimumOsVersion }] }; empty while not published. */
export function appStoreOffer(answer: unknown, i: Installed): Offer | null {
  const results = (answer as Json | null)?.results
  const app = Array.isArray(results) ? (results as Json[]).find((r) => r?.bundleId === i.id) : null
  if (!app) return null
  const version = text(app.version)
  const id = text(app.trackId)
  if (!/^\d+$/.test(id) || !(compareVersions(version, i.version) > 0) || !runsOn(text(app.minimumOsVersion), i.osVersion)) return null
  return { kind: 'appstore', key: `appstore:${version}`, version, build: '', urls: [`itms-apps://apps.apple.com/app/id${id}`, `https://apps.apple.com/app/id${id}`] }
}

/** The feed .github/scripts/testflight-feed.mjs writes: { bundleId, appId, version, build, minOs, expires }. */
export function testFlightOffer(feed: unknown, i: Installed, now: number): Offer | null {
  const f = feed as Json | null
  if (!f || f.bundleId !== i.id) return null
  const build = text(f.build)
  const id = text(f.appId)
  if (!/^\d+$/.test(id) || !(compareVersions(build, i.build) > 0) || !runsOn(text(f.minOs), i.osVersion)) return null
  if (Date.parse(text(f.expires)) <= now) return null
  return { kind: 'testflight', key: `testflight:${build}`, version: text(f.version), build, urls: [`itms-beta://beta.itunes.apple.com/v1/app/${id}`, `https://beta.itunes.apple.com/v1/app/${id}`] }
}

export function playOffer(p: { state: string; build: number }): Offer | null {
  const kind = p.state === 'downloaded' ? 'restart' : p.state === 'available' ? 'play' : null
  return kind && { kind, key: `${kind}:${p.build}`, version: '', build: String(p.build), urls: [] }
}

const DAY_MS = 24 * 60 * 60_000
/** Coming back to the app looks again after this long at the earliest. */
const CHECK_EVERY_MS = 15 * 60_000

/** "Later" per version: offer key → when. */
type Later = Record<string, number>
const fresh = (at: unknown, now: number) => typeof at === 'number' && at <= now && now - at < DAY_MS
export const snoozed = (later: Later, key: string, now: number) => fresh(later[key], now)
/** Older answers are dropped, so the record stays small. */
export const withLater = (later: Later, key: string, now: number): Later =>
  ({ ...Object.fromEntries(Object.entries(later).filter(([, at]) => fresh(at, now))), [key]: now })

export type UpdaterDeps = {
  installed(): Promise<Installed | null>
  getJson(url: string): Promise<unknown>
  /** Where the newest TestFlight build is announced; '' = this build has no feed. */
  feedUrl: string
  checkPlay(): Promise<{ state: string; build: number }>
  startPlay(): Promise<'accepted' | 'declined' | 'failed'>
  completePlay(): Promise<void>
  open(url: string): Promise<unknown>
  load(): Promise<string | null>
  save(v: string): Promise<void>
  now(): number
}

/**
 * One offer at a time: `check` finds it, `present` asks once nothing is in the way (Google's dialog or our sheet).
 * Every answer, also "Update", keeps that version quiet for a day. Errors stay silent; the next check tries again.
 */
export class AppUpdater {
  /** Found and not asked about yet. */
  offer: Offer | null = null
  /** Shown in our sheet. */
  sheet: Offer | null = null
  private deps: UpdaterDeps
  private onChange: () => void
  private later: Later | null = null
  private checkedAt: number | null = null
  private busy = false

  constructor(deps: UpdaterDeps, onChange: () => void) {
    this.deps = deps
    this.onChange = onChange
  }

  private async answers(): Promise<Later> {
    if (this.later) return this.later
    let v: unknown = null
    try { v = JSON.parse((await this.deps.load()) || '{}') } catch { /* unreadable: as if never asked */ }
    return (this.later = v && typeof v === 'object' ? (v as Later) : {})
  }

  private async quiet(key: string) {
    this.later = withLater(await this.answers(), key, this.deps.now())
    await this.deps.save(JSON.stringify(this.later)).catch(() => {})
  }

  private async find(): Promise<Offer | null> {
    const i = await this.deps.installed()
    if (i?.source === 'play') return playOffer(await this.deps.checkPlay())
    if (i?.source === 'appstore') return appStoreOffer(await this.deps.getJson(lookupUrl(i)), i)
    if (i?.source === 'testflight' && this.deps.feedUrl) return testFlightOffer(await this.deps.getJson(this.deps.feedUrl), i, this.deps.now())
    return null
  }

  private set(offer: Offer | null, sheet: Offer | null) {
    this.offer = offer
    this.sheet = sheet
    this.onChange()
  }

  /** On start and on every return to the app. */
  async check(): Promise<void> {
    const now = this.deps.now()
    if (this.busy || this.sheet || (this.checkedAt !== null && now >= this.checkedAt && now - this.checkedAt < CHECK_EVERY_MS)) return
    this.busy = true
    try {
      const offer = await this.find()
      this.checkedAt = now
      this.set(offer && !snoozed(await this.answers(), offer.key, now) ? offer : null, null)
    } catch { /* offline, no Google Play, a broken answer: silent */ } finally { this.busy = false }
  }

  /** Google Play finished the download (in the background, after the user agreed). */
  async downloaded(build: number) {
    const offer = playOffer({ state: 'downloaded', build })!
    if (!snoozed(await this.answers(), offer.key, this.deps.now())) this.set(offer, null)
  }

  /** Nothing is in the way right now: ask. */
  async present() {
    const offer = this.offer
    if (!offer || this.busy || this.sheet) return
    if (offer.kind !== 'play') { this.set(null, offer); return }
    this.busy = true
    this.set(null, null)
    try {
      await this.quiet(offer.key)
      await this.deps.startPlay()
    } catch { /* silent */ } finally { this.busy = false }
  }

  async dismiss() {
    const offer = this.sheet
    if (!offer) return
    this.set(null, null)
    await this.quiet(offer.key)
  }

  /** The sheet's main button: the store page, TestFlight, or the restart. */
  async accept() {
    const offer = this.sheet
    if (!offer) return
    await this.dismiss()
    if (offer.kind === 'restart') { await this.deps.completePlay().catch(() => {}); return }
    for (const url of offer.urls) {
      try { await this.deps.open(url); return } catch { /* TestFlight or the store app is missing: the web address */ }
    }
  }
}
