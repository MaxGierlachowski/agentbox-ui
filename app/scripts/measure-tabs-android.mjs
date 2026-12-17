#!/usr/bin/env node
// Tab-switch timings on an Android device or emulator (docs/performance.md): a RELEASE build, never a dev build.
//
//   node scripts/measure-tabs-android.mjs --package <applicationId> [--scheme hermesui] [--cycles 8] [--json out.json]
//
// Starts the app cold with <scheme>://demo?perf=1 (the heavy demo account), then taps through
// Board → Chat → Inbox → Skills & MCPs → Plugins sheet → a plugin tab → Board `cycles` times with `adb shell input tap`.
// Per switch: the press handler → next frame (src/lib/perf.ts, read from logcat). Also: cold start (process
// start → board on screen, logcat timestamps) and the frame stats of the whole run (dumpsys gfxinfo).
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'

const args = process.argv.slice(2)
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i < 0 ? def : args[i + 1] }
const pkg = opt('package')
if (!pkg) { console.error('--package <applicationId> is required'); process.exit(1) }
const scheme = opt('scheme', 'hermesui')
const cycles = Number(opt('cycles', 8))
const out = opt('json')
const adb = (...a) => execFileSync('adb', a, { encoding: 'utf8', maxBuffer: 64 << 20 })
const sh = (cmd) => adb('shell', cmd)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// Where the tabs are: uiautomator's dump (testID = resource-id). It fails while anything animates ("could not
// get idle state"); then the bar's five equal slots at --bar-y and the sheet's first row at --sheet-y (pixels).
function geometry() {
  const [W] = sh('wm size').match(/(\d+)x(\d+)/).slice(1).map(Number)
  const y = Number(opt('bar-y', 2690))
  const ids = ['board', 'chat', 'inbox', 'library', 'plugins']
  const map = Object.fromEntries(ids.map((id, i) => [`tab-${id}`, { x: Math.round((i + 0.5) * W / 5), y }]))
  map['plugins-sheet-plugin:first'] = { x: Math.round(W / 4), y: Number(opt('sheet-y', 2410)) }
  return map
}
function bounds() {
  try { sh('uiautomator dump /sdcard/hk-ui.xml >/dev/null 2>&1') } catch { /* below */ }
  let xml = ''
  try { xml = sh('cat /sdcard/hk-ui.xml') } catch { return geometry() }
  const map = {}
  for (const m of xml.matchAll(/resource-id="([^"]+)"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/g)) {
    map[m[1]] = { x: Math.round((+m[2] + +m[4]) / 2), y: Math.round((+m[3] + +m[5]) / 2) }
  }
  return map['tab-board'] ? map : geometry()
}
const tap = ({ x, y }) => sh(`input tap ${x} ${y}`)
const perfLines = () => adb('logcat', '-d', '-v', 'epoch', '-s', 'ReactNativeJS:*').split('\n').filter((l) => l.includes('[perf]'))

// Cold start.
sh(`am force-stop ${pkg}`)
sh(`pm clear ${pkg} >/dev/null`)
adb('logcat', '-c')
const startEpoch = Date.now() / 1000
sh(`am start -W -a android.intent.action.VIEW -d '${scheme}://demo?perf=1' ${pkg}`)
let first
for (let i = 0; i < 60 && !first; i++) { await sleep(500); first = perfLines().find((l) => l.includes('first:tab:board')) }
const deviceEpoch = (l) => Number(l.trim().split(/\s+/)[0])
const proc = adb('logcat', '-d', '-v', 'epoch', '-b', 'all').split('\n').find((l) => l.includes('Start proc') && l.includes(pkg))
const coldMs = first && proc ? Math.round((deviceEpoch(first) - deviceEpoch(proc)) * 1000) : null
await sleep(3000)

const ui = bounds()
const need = ['tab-board', 'tab-chat', 'tab-inbox', 'tab-library', 'tab-plugins']
for (const id of need) if (!ui[id]) { console.error(`no ${id} on screen`, Object.keys(ui)); process.exit(1) }

sh(`dumpsys gfxinfo ${pkg} reset >/dev/null`)
const results = []
const seen = () => perfLines().filter((l) => !l.includes('first:')).length
async function step(name, act) {
  const n = seen()
  act()
  for (let i = 0; i < 40 && seen() === n; i++) await sleep(100)
  await sleep(700)
  const line = perfLines().filter((l) => !l.includes('first:'))[n]
  const m = line?.match(/\[perf\] (\S+) ([\d.]+)/)
  return { name, ms: m ? Number(m[2]) : NaN }
}
for (let c = 0; c < cycles; c++) {
  const round = []
  for (const id of ['chat', 'inbox', 'library']) round.push(await step(`tab:${id}`, () => tap(ui[`tab-${id}`])))
  round.push(await step('sheet:plugins', () => tap(ui['tab-plugins'])))
  await sleep(300)
  const sheet = bounds()
  const pick = Object.keys(sheet).find((k) => k.startsWith('plugins-sheet-plugin:'))
  round.push(await step('tab:plugin', () => tap(sheet[pick])))
  round.push(await step('tab:board', () => tap(ui['tab-board'])))
  results.push(round)
  console.log(round.map((x) => `${x.name} ${x.ms}`).join(' · '))
}
const gfx = sh(`dumpsys gfxinfo ${pkg}`)
const grab = (re) => gfx.match(re)?.[1]
const frames = { total: grab(/Total frames rendered: (\d+)/), janky: grab(/Janky frames: (\d+ \([\d.]+%\))/), p50: grab(/50th percentile: (\d+ms)/), p90: grab(/90th percentile: (\d+ms)/), p95: grab(/95th percentile: (\d+ms)/), p99: grab(/99th percentile: (\d+ms)/) }

const median = (xs) => { const s = xs.filter((x) => !Number.isNaN(x)).sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : NaN }
const p90 = (xs) => { const s = xs.filter((x) => !Number.isNaN(x)).sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.ceil(s.length * 0.9) - 1)] : NaN }
const rows = results[0].map(({ name }, k) => {
  const warm = results.slice(1).map((r) => r[k].ms)
  return { name, first: results[0][k].ms, warmMedian: median(warm), warmP90: p90(warm) }
})
console.log(`android ${pkg} cycles=${cycles} cold start (process → board on screen) ${coldMs} ms`)
console.table(rows)
console.log('frames', frames)
if (out) fs.writeFileSync(out, JSON.stringify({ pkg, cycles, coldStartToBoardMs: coldMs, frames, rows, raw: results }, null, 2))
void startEpoch
