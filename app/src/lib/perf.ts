// Measurement hooks for docs/performance.md: how long a tab switch takes from the tap to the new tab on
// screen. Off unless switched on (/demo?perf=1, or `globalThis.__hkPerf = []` before the app starts), so a
// normal session pays one boolean check per tap. Results: `globalThis.__hkPerf` (Playwright,
// app/scripts/measure-tabs.mjs) and one console line each (`[perf] tab:inbox 41.3`, Android logcat).
import { Platform } from 'react-native'

type Entry = { name: string; ms: number }
type PerfGlobal = { __hkPerf?: Entry[] }
const g = globalThis as PerfGlobal
const now = () => globalThis.performance?.now?.() ?? Date.now()

let pending: { name: string; t0: number } | null = null
// Web: the tap's own timestamp (pointerup, same clock as performance.now()), so a busy main thread before
// the press handler runs counts too. Native: the press handler's time.
let lastPointer = 0
if (Platform.OS === 'web' && typeof window !== 'undefined') {
  window.addEventListener('pointerup', (e) => { lastPointer = e.timeStamp }, { capture: true, passive: true })
}

export const perfOn = () => !!g.__hkPerf
export function enablePerf() { g.__hkPerf ??= [] }

/** A tap that starts something to measure (`tab:<id>`, `sheet:plugins`). */
export function perfStart(name: string) {
  if (!g.__hkPerf) return
  const t = now()
  pending = { name, t0: Platform.OS === 'web' && lastPointer && t - lastPointer < 1000 ? lastPointer : t }
}

/** Called once the thing `name` names is committed: records the time to the next painted frame. */
export function perfShown(name: string) {
  if (!g.__hkPerf || pending?.name !== name) return
  const { t0 } = pending
  pending = null
  // Web: a frame callback runs before the paint, a task queued from it after. Native: the next frame.
  requestAnimationFrame(() => {
    const done = () => {
      const ms = Math.round((now() - t0) * 10) / 10
      g.__hkPerf?.push({ name, ms })
      console.log(`[perf] ${name} ${ms}`)
    }
    if (Platform.OS === 'web') setTimeout(done, 0)
    else done()
  })
}

const firsts = new Set<string>()
/** Logs once per name when it is first on screen (`[perf] first:tab:board`): cold start, from logcat's timestamps. */
export function perfFirst(name: string) {
  if (!g.__hkPerf || firsts.has(name)) return
  firsts.add(name)
  requestAnimationFrame(() => console.log(`[perf] first:${name}`))
}
