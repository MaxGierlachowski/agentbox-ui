#!/usr/bin/env node
// Tab-switch timings of the web export (docs/performance.md). Needs `npm run web:export` first.
//
//   node scripts/measure-tabs.mjs [--engine chromium|webkit] [--layout phone|desktop] [--cycles 8] [--cpu 4] [--renders] [--json out.json]
//
// Opens /demo?perf=1 (200 chats, 300 inbox entries, 100 Chat-tab entries; src/lib/demo.ts addPerf), then runs
// `cycles` rounds of Board → Chat → Inbox → Skills & MCPs → (phone: Plugins sheet →) a plugin tab → Board.
// Per switch: tap → new tab painted (src/lib/perf.ts: pointerup timestamp to the first frame after the
// commit). The first round is the first visit of each tab (mount), the others warm switches (median, p90).
// --cpu N: Chromium CPU throttling (4 ≈ a mid-range phone). --renders: also counts the React components that
// rendered per switch (a minimal DevTools hook, adds its own overhead: timings of that run are not comparable).
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { chromium, webkit } from '@playwright/test'

const args = process.argv.slice(2)
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i < 0 ? def : args[i + 1] }
const flag = (name) => args.includes(`--${name}`)
const engine = opt('engine', 'chromium')
const layout = opt('layout', 'phone')
const cycles = Number(opt('cycles', 8))
const cpu = Number(opt('cpu', engine === 'chromium' ? 4 : 1))
const renders = flag('renders')
const out = opt('json')
const port = Number(opt('port', 4191))

const app = path.resolve(import.meta.dirname, '..')
if (!fs.existsSync(path.join(app, 'dist-web/index.html'))) { console.error('no dist-web: run `npm run web:export` first'); process.exit(1) }
const server = spawn(process.execPath, [path.join(app, 'e2e/serve.mjs'), String(port)], { stdio: 'ignore' })
await new Promise((r) => setTimeout(r, 400))

// Counts component fibers that rendered in each commit: a fiber object not in the previous commit's tree
// that has PerformedWork set was rendered (mounted or updated) in this one. Unchanged subtrees keep their
// fiber objects and are skipped.
const HOOK = () => {
  const COMPONENT = new Set([0, 1, 11, 14, 15])
  let prev = new WeakSet()
  const log = (window.__hkCommits = [])
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber: true, isDisabled: false, renderers: new Map(),
    inject() { return 1 }, checkDCE() {}, onScheduleFiberRoot() {}, onCommitFiberUnmount() {}, onPostCommitFiberRoot() {}, setStrictMode() {},
    onCommitFiberRoot(_id, root) {
      const next = new WeakSet()
      let rendered = 0
      const stack = [root.current]
      while (stack.length) {
        const f = stack.pop()
        const fresh = !prev.has(f)
        next.add(f)
        if (fresh && COMPONENT.has(f.tag) && f.flags & 1) rendered++
        if (f.sibling) stack.push(f.sibling)
        if (f.child) stack.push(f.child)
      }
      prev = next
      log.push({ t: performance.now(), rendered })
    },
  }
}

const browserType = engine === 'webkit' ? webkit : chromium
const browser = await browserType.launch()
const viewport = layout === 'phone' ? { width: 390, height: 844 } : { width: 1440, height: 900 }
const ctx = await browser.newContext({ viewport, deviceScaleFactor: layout === 'phone' ? 3 : 2, locale: 'de-DE', timezoneId: 'Europe/Berlin', serviceWorkers: 'block' })
if (renders) await ctx.addInitScript(HOOK)
await ctx.addInitScript(() => { window.__hkPerf = [] })
const page = await ctx.newPage()
if (engine === 'chromium' && cpu > 1) {
  const cdp = await ctx.newCDPSession(page)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu })
}
const t0 = Date.now()
await page.goto(`http://127.0.0.1:${port}/demo?perf=1`)
await page.getByTestId('tab-board').waitFor()
await page.waitForFunction(() => /#\d+/.test(document.body.innerText), null, { timeout: 30_000 })
const coldMs = Date.now() - t0
await page.waitForTimeout(1500)

const plugin = async () => {
  if (layout === 'phone') return null
  return page.locator('[data-testid^="tab-plugin:"]').first().getAttribute('data-testid')
}
const desktopPlugin = await plugin()

async function step(name, act) {
  const before = await page.evaluate(() => ({ n: window.__hkPerf.length, c: window.__hkCommits?.length ?? 0 }))
  await act()
  await page.waitForFunction((n) => window.__hkPerf.length > n, before.n, { timeout: 15_000 })
  await page.waitForTimeout(renders ? 900 : 350)
  const r = await page.evaluate(({ n, c }) => ({ entry: window.__hkPerf[n], commits: (window.__hkCommits ?? []).slice(c) }), before)
  return { name, ms: r.entry.ms, commits: r.commits.length, rendered: r.commits.reduce((a, x) => a + x.rendered, 0) }
}

const results = []
for (let i = 0; i < cycles; i++) {
  const round = []
  for (const id of ['chat', 'inbox', 'library']) round.push(await step(`tab:${id}`, () => page.getByTestId(`tab-${id}`).click()))
  if (layout === 'phone') {
    round.push(await step('sheet:plugins', () => page.getByTestId('tab-plugins').click()))
    const pick = page.locator('[data-testid^="plugins-sheet-plugin:"]').first()
    const id = (await pick.getAttribute('data-testid')).replace('plugins-sheet-', '')
    round.push(await step('tab:plugin', () => pick.click()))
    await page.waitForTimeout(300)
    void id
  } else if (desktopPlugin) {
    round.push(await step('tab:plugin', () => page.getByTestId(desktopPlugin).click()))
  }
  round.push(await step('tab:board', () => page.getByTestId('tab-board').click()))
  results.push(round)
}
await browser.close()
server.kill()

const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : NaN }
const p90 = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.ceil(s.length * 0.9) - 1)] : NaN }
const names = results[0].map((x) => x.name)
const rows = names.map((name, k) => {
  const warm = results.slice(1).map((r) => r[k])
  return { name, first: results[0][k].ms, warmMedian: median(warm.map((x) => x.ms)), warmP90: p90(warm.map((x) => x.ms)), ...(renders && { firstRendered: results[0][k].rendered, warmRendered: median(warm.map((x) => x.rendered)), warmCommits: median(warm.map((x) => x.commits)) }) }
})
const summary = { engine, layout, cpu: engine === 'chromium' ? cpu : 1, cycles, coldStartToBoardMs: coldMs, rows }
console.log(`${engine} ${layout} cpu×${summary.cpu} cycles=${cycles} cold start→board ${coldMs} ms`)
console.table(rows)
if (out) fs.writeFileSync(out, JSON.stringify({ ...summary, raw: results }, null, 2))
