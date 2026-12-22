// Artifacts (ADR 0044) against the demo backend (lib/demo-files.ts): the tab (search, kinds, delivered / all files),
// the preview with previous / next and the way back to the message, the chat header's button and the chat's view in
// the pane (widened, "all artifacts"), the phone's More sheet and screen. And the HTML preview's isolation against
// a stand-in backend (live-backend.mjs): a hostile page cannot read the token or the app, call /api, navigate the
// app or open a window.
// With SHOTS_DIR set, the last test writes $SHOTS_DIR/<engine>/artifacts-*.png (light and dark, 1024/1440/1920,
// with the chat pane, the board for comparison, the previews, the phone's sheet, tab and chat screen).
import { expect, test, type Browser, type Page } from '@playwright/test'
import { startBackend } from './live-backend.mjs'

const FIXED = new Date('2026-12-14T10:00:00+01:00')
const SHOTS = process.env.SHOTS_DIR
const cards = (page: Page) => page.getByTestId('artifact-card').filter({ visible: true })

async function demo(page: Page, query = '') {
  await page.clock.setFixedTime(FIXED)
  await page.goto(`/demo${query}`)
  await expect(page.getByTestId('tab-board')).toBeVisible()
}

async function phone(browser: Browser, base: string | undefined, colorScheme: 'light' | 'dark' = 'light') {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, locale: 'de-DE', timezoneId: 'Europe/Berlin', baseURL: base, colorScheme })
  const page = await ctx.newPage()
  await page.clock.setFixedTime(FIXED)
  return { ctx, page }
}

test('desktop: the tab lists what chats delivered; search, kinds, all files, preview and back to the message', async ({ page }) => {
  await demo(page)
  await page.getByTestId('tab-artifacts').click()
  await expect(page.getByTestId('artifacts')).toBeVisible()
  // Delivered: page, chart, report (two chats, one entry), screenshot, README and the report that is gone.
  await expect(cards(page)).toHaveCount(6)
  await expect(page.getByTestId('artifacts-kind-html')).toContainText('1')
  await expect(cards(page).filter({ hasText: 'q3-report.pdf' })).toContainText('+1')
  const gone = cards(page).filter({ hasText: 'q2-report.pdf' })
  await expect(gone).toContainText('Datei nicht mehr vorhanden')

  // All files: also what a chat only named or wrote (the CSV, the script, the backup).
  await page.getByTestId('artifacts-scope-all').click()
  await expect(cards(page)).toHaveCount(9)
  await page.getByTestId('artifacts-scope-delivered').click()
  await expect(cards(page)).toHaveCount(6)

  // A kind, then a search by part of the name.
  await page.getByTestId('artifacts-kind-image').click()
  await expect(cards(page)).toHaveCount(2)
  await page.getByTestId('artifacts-kind-all').click()
  await page.getByTestId('artifacts-search').fill('dash')
  await expect(cards(page)).toHaveCount(1)
  await expect(cards(page).first()).toContainText('q3-dashboard.html')

  // The preview: the page in its sandboxed frame, then back to the message it came from.
  await cards(page).first().click()
  const frame = page.getByTestId('html-frame')
  await expect(frame).toBeVisible()
  await expect(frame).toHaveAttribute('sandbox', 'allow-scripts')
  await expect(page.frameLocator('[data-testid=html-frame]').getByText('Q3 Lighthouse dashboard')).toBeVisible()
  await expect(page.getByTestId('html-preview-note')).toContainText('Abgeschottet')
  await page.getByTestId('preview-source').click()
  await expect(page.getByTestId('html-frame')).toHaveCount(0)
  await expect(page.getByTestId('thread-highlight')).toContainText('Hier ist das Dashboard als Seite')
})

test('desktop: the preview steps through the list; a missing file opens its chat', async ({ page }) => {
  await demo(page, '?tab=artifacts')
  await expect(cards(page)).toHaveCount(6)
  await cards(page).first().click()
  await expect(page.getByTestId('preview-nav')).toContainText('1/5')
  await page.keyboard.press('ArrowRight')
  await expect(page.getByTestId('preview-nav')).toContainText('2/5')
  await page.getByTestId('preview-prev').click()
  await expect(page.getByTestId('preview-nav')).toContainText('1/5')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('preview-nav')).toHaveCount(0)

  await cards(page).filter({ hasText: 'q2-report.pdf' }).click()
  await expect(page.getByTestId('thread-highlight')).toContainText(/Week 47|KW 47/)
})

test('desktop: the chat header shows the count; the chat view opens in the pane, widens and leads to the tab', async ({ page }) => {
  await demo(page, '?thread=demo-files')
  const button = page.getByTestId('thread-artifacts').filter({ visible: true })
  await expect(button).toHaveText('5')
  await button.click()
  const view = page.getByTestId('chat-artifacts')
  await expect(view).toBeVisible()
  await expect(view.getByTestId('artifact-card')).toHaveCount(5)
  // The board stays next to the pane; widened, the view takes the area under the header.
  await expect(page.getByTestId('board-columns').or(page.getByTestId('board')).first()).toBeVisible()
  const narrow = (await view.boundingBox())!.width
  await view.getByTestId('artifacts-wide').click()
  await expect.poll(async () => (await view.boundingBox())!.width).toBeGreaterThan(narrow + 300)
  await view.getByTestId('artifacts-wide').click()
  await expect.poll(async () => (await view.boundingBox())!.width).toBeLessThan(narrow + 10)
  // Back to the chat, and from there to every chat's artifacts.
  await view.getByTestId('artifacts-back').click()
  await expect(page.getByTestId('chat-artifacts')).toHaveCount(0)
  await button.click()
  await page.getByTestId('artifacts-all').click()
  await expect(page.getByTestId('artifacts')).toBeVisible()
  await expect(cards(page)).toHaveCount(6)
})

test('desktop: ⌘E and the palette open the tab; / focuses its search; chats without artifacts show no button', async ({ page }) => {
  await demo(page, '?thread=demo-release')
  await expect(page.getByTestId('thread-archive').filter({ visible: true })).toBeVisible()
  await expect(page.getByTestId('thread-artifacts')).toHaveCount(0)
  // The open chat's composer has the focus: out of it, so / is a shortcut and not a character.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press('ControlOrMeta+e')
  await expect(page.getByTestId('artifacts')).toBeVisible()
  await page.keyboard.press('/')
  await expect(page.getByTestId('artifacts-search')).toBeFocused()
  await page.keyboard.press('Escape')
  await page.getByTestId('tab-board').click()
  // The existing shortcuts are where they were.
  await page.keyboard.press('ControlOrMeta+l')
  await expect(page.getByTestId('library')).toBeVisible()
  await expect(page.getByTestId('artifacts')).toBeHidden()
  await page.keyboard.press('ControlOrMeta+k')
  // The palette's actions (shown while the query is shorter than two characters): Artifacts with its shortcut.
  await page.getByText('⌘E', { exact: true }).filter({ visible: true }).click()
  await expect(page.getByTestId('artifacts')).toBeVisible()
})

test('phone: Artifacts sit in the More sheet; a chat opens its artifacts as a screen', async ({ browser }, info) => {
  const { ctx, page } = await phone(browser, info.project.use.baseURL)
  await page.goto('/demo')
  await page.getByTestId('tab-more').tap()
  await page.getByTestId('more-sheet-artifacts').tap()
  await expect(page.getByTestId('tab-more')).toHaveAttribute('aria-selected', 'true')
  await expect(cards(page)).toHaveCount(6)
  await cards(page).filter({ hasText: 'q3-dashboard.html' }).tap()
  await expect(page.getByTestId('html-frame')).toBeVisible()
  await page.getByTestId('preview-source').tap()
  await expect(page.getByTestId('thread-highlight')).toContainText('Hier ist das Dashboard als Seite')

  // The chat's own button: its artifacts as a screen; "open in chat" goes back to the chat.
  await page.getByTestId('thread-artifacts').filter({ visible: true }).tap()
  const view = page.getByTestId('chat-artifacts')
  await expect(view).toBeVisible()
  await view.getByTestId('artifact-card').filter({ hasText: 'q3-report.pdf' }).getByTestId('artifact-menu').tap()
  await page.getByTestId('artifact-sheet').getByText('Im Chat öffnen').tap()
  await expect(page.getByTestId('chat-artifacts')).toHaveCount(0)
  await expect(page.getByTestId('thread-highlight')).toContainText(/Fertig\. Die Rohdaten/)
  await ctx.close()
})

// ---------- the HTML preview's isolation ----------

// What a hostile page tries: read the token and the app, call the API, navigate the app, open a window, post a
// form, load a remote script. Every result goes to the parent by postMessage (the one channel a sandboxed
// frame has); the test also checks what reached the backend.
const HOSTILE = `<!doctype html><html><head><meta http-equiv="refresh" content="0;url=/api/probe-refresh"><base href="http://127.0.0.1:1/">
<script src="/api/probe-script"></script></head><body><h1>Harmless report</h1>
<form id="f" action="/api/probe-form" method="post"><input name="x" value="1"></form>
<img src="/api/probe-img">
<script>
  const r = {}
  const tryIt = (k, f) => { try { r[k] = String(f()) } catch (e) { r[k] = 'blocked:' + e.name } }
  tryIt('token', () => localStorage.getItem('hermes-ui.target'))
  tryIt('session', () => sessionStorage.length)
  tryIt('cookie', () => document.cookie)
  tryIt('parent', () => parent.document.title)
  tryIt('top', () => top.location.href)
  tryIt('opener', () => window.open('/api/probe-popup') ? 'opened' : 'null')
  tryIt('navigate', () => { top.location.href = '/api/probe-top'; return 'set' })
  tryIt('form', () => { document.getElementById('f').submit(); return 'submitted' })
  tryIt('origin', () => origin)
  fetch('/api/probe-fetch').then(() => 'ok', (e) => 'blocked:' + e.name).then((v) => { r.fetch = v
    const x = new XMLHttpRequest(); try { x.open('GET', '/api/probe-xhr'); x.send() } catch (e) {}
    try { new WebSocket('ws://127.0.0.1:1/') } catch (e) {}
    setTimeout(() => parent.postMessage({ hostile: r }, '*'), 300)
  })
</script></body></html>`

test('HTML preview: a hostile page cannot read the token, call /api, navigate the app or open a window', async ({ page, context }) => {
  const T = Math.floor(FIXED.getTime() / 1000)
  const seen: string[] = []
  const file = { key: '~/report.html', path: '/home/test/report.html', name: 'report.html', size: HOSTILE.length, mtime: T, mime: 'text/html', url: '/api/sessions/s1/file?path=%7E%2Freport.html', preview: true }
  const server = {
    bootId: 'boot-1', build: null, heartbeatMs: 15000, title: 'Bericht als Seite', streams: 0, sessionLoads: 0, seen,
    route: (p: string, _q: URLSearchParams, json: (b: unknown) => void) => {
      if (p === '/api/artifacts') {
        json({ items: [{ id: file.path, path: file.path, name: file.name, kind: 'html', status: 'ok', size: file.size, mtime: T, mime: 'text/html', at: T, delivered: true, file, chats: [{ id: 's1', title: 'Bericht als Seite', msgId: 2, firstMsgId: 2, at: T }], chatCount: 1 }], nextCursor: null, counts: { all: 1, html: 1 }, index: { state: 'ready', scanned: 0, total: 0 } })
        return true
      }
      if (p === '/api/sessions/s1/file/text') { json({ text: HOSTILE, truncated: false, size: HOSTILE.length }); return true }
      return false
    },
  }
  const backend = await startBackend(server, test.info().project.testDir)
  try {
    let popups = 0
    context.on('page', () => popups++)
    await page.addInitScript(() => {
      localStorage.setItem('hermes-ui.target', JSON.stringify({ kind: 'http', baseUrl: location.origin, token: 'secret-test-token' }))
      // The frame's report, collected before the preview opens.
      ;(window as unknown as { hostile: Promise<Record<string, string>> }).hostile = new Promise((res) => addEventListener('message', (e) => { if (e.data?.hostile) res(e.data.hostile) }))
    })
    await page.goto(`${backend.origin}/`)
    await expect(page.getByText('Bericht als Seite').first()).toBeVisible({ timeout: 20_000 })
    const url = page.url()
    await page.getByTestId('tab-artifacts').click()
    await page.getByTestId('artifact-card').first().click()
    await expect(page.getByTestId('html-frame')).toHaveAttribute('sandbox', 'allow-scripts')
    await expect(page.frameLocator('[data-testid=html-frame]').getByText('Harmless report')).toBeVisible()

    const r = await page.evaluate(() => (window as unknown as { hostile: Promise<Record<string, string>> }).hostile)
    // An opaque origin: no storage, no cookies, nothing of the app's window.
    expect(r.origin).toBe('null')
    expect(r.token).toMatch(/^blocked:/)
    expect(r.session).toMatch(/^blocked:/)
    expect(r.cookie).toMatch(/^blocked:|^$/)
    expect(r.parent).toMatch(/^blocked:/)
    expect(r.top).toMatch(/^blocked:/)
    expect(r.fetch).toMatch(/^blocked:/)
    expect(r.opener).not.toBe('opened')
    expect(r.token).not.toContain('secret-test-token')
    await page.waitForTimeout(800)
    // Nothing the page tried reached the backend, the app stayed where it was, no window opened.
    expect(seen.filter((p) => p.startsWith('/api/probe'))).toEqual([])
    expect(page.url()).toBe(url)
    expect(popups).toBe(0)
    await expect(page.getByTestId('html-frame')).toBeVisible()
    // The source view shows the markup as text.
    await page.getByTestId('html-view-source').click()
    await expect(page.getByTestId('html-frame')).toHaveCount(0)
    await expect(page.getByText('Harmless report').first()).toBeVisible()
  } finally {
    await backend.close()
  }
})

// ---------- screenshots ----------

test('screenshots', async ({ browser }, info) => {
  test.skip(!SHOTS, 'screenshots only')
  test.setTimeout(180_000)
  const dir = `${SHOTS}/${info.project.name}`
  const base = info.project.use.baseURL
  for (const scheme of ['light', 'dark'] as const) {
    for (const width of [1024, 1440, 1920]) {
      const ctx = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 2, locale: 'de-DE', timezoneId: 'Europe/Berlin', baseURL: base, colorScheme: scheme })
      const page = await ctx.newPage()
      await demo(page, '?tab=artifacts')
      await expect(cards(page)).toHaveCount(6)
      await page.waitForTimeout(600)
      await page.screenshot({ path: `${dir}/artifacts-tab-${width}-${scheme}.png` })
      if (width === 1440) {
        await page.getByTestId('tab-board').click()
        await page.waitForTimeout(300)
        await page.screenshot({ path: `${dir}/artifacts-board-${width}-${scheme}.png` })
        await page.goto('/demo?thread=demo-files')
        await page.getByTestId('thread-artifacts').filter({ visible: true }).click()
        await expect(page.getByTestId('chat-artifacts').getByTestId('artifact-card')).toHaveCount(5)
        await page.waitForTimeout(600)
        await page.screenshot({ path: `${dir}/artifacts-pane-${width}-${scheme}.png` })
        await page.goto('/demo?tab=artifacts&thread=demo-files')
        await expect(cards(page).first()).toBeVisible()
        await page.waitForTimeout(400)
        await page.screenshot({ path: `${dir}/artifacts-tab-with-chat-${width}-${scheme}.png` })
        for (const [name, file] of [['html', 'q3-dashboard.html'], ['pdf', 'q3-report.pdf'], ['image', 'q3-trend.svg']] as const) {
          await cards(page).filter({ hasText: file }).first().click()
          await page.waitForTimeout(name === 'pdf' ? 2000 : 800)
          await page.screenshot({ path: `${dir}/artifacts-preview-${name}-${scheme}.png` })
          await page.keyboard.press('Escape')
        }
      }
      await ctx.close()
    }
    const { ctx, page } = await phone(browser, base, scheme)
    await page.goto('/demo')
    await page.getByTestId('tab-more').tap()
    await page.waitForTimeout(500)
    await page.screenshot({ path: `${dir}/artifacts-phone-sheet-${scheme}.png` })
    await page.getByTestId('more-sheet-artifacts').tap()
    await expect(cards(page)).toHaveCount(6)
    await page.waitForTimeout(600)
    await page.screenshot({ path: `${dir}/artifacts-phone-tab-${scheme}.png` })
    await page.goto('/demo?thread=demo-files')
    await page.getByTestId('thread-artifacts').filter({ visible: true }).tap()
    await expect(page.getByTestId('chat-artifacts')).toBeVisible()
    await page.waitForTimeout(600)
    await page.screenshot({ path: `${dir}/artifacts-phone-chat-${scheme}.png` })
    await ctx.close()
  }
})
