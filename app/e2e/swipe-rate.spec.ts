// Rating a post of Ace's with a swipe (demo backend /demo?bot=1): right = 👍 useful, left = 👎 not useful, in the
// Chat tab and in "Heute"; the rating never opens the thread or answers the post, and a notice offers undo.
// The tap fallback: two large buttons (at least 44 × 44 px) under each post. Phone (touch) and desktop (mouse drag)
// in both engines (WebKit: iOS/Safari, Chromium: Android/Chrome).
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test'

const FIXED = new Date('2026-12-14T10:20:00+01:00')
const REPORT = 'sysbot:demo-1'
const ASK = 'sysbot:demo-2'
const FORMS = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
} as const

async function open(browser: Browser, baseURL: string | undefined, form: keyof typeof FORMS, query = 'tab=chat') {
  const ctx = await browser.newContext({ ...FORMS[form], locale: 'de-DE', timezoneId: 'Europe/Berlin', baseURL, reducedMotion: 'reduce', serviceWorkers: 'block' })
  const page = await ctx.newPage()
  await page.clock.setFixedTime(FIXED)
  await page.goto(`/demo?bot=1&${query}`)
  return { ctx, page }
}

/**
 * A horizontal swipe across `target`. Phone: a finger. Chromium gets a real one (CDP touch input: the browser itself
 * fires the pointer and touch events). WebKit has no touch input in Playwright: the same pointer events of type
 * touch are dispatched in the page (synthetic pointers cannot be captured, so only that NotFoundError is ignored).
 * Desktop: the mouse held down and dragged.
 */
async function swipe(page: Page, target: Locator, dx: number, touch: boolean) {
  const browserName = page.context().browser()!.browserType().name()
  // The Chat feed sticks to its bottom while it lays out: scroll until the row is on screen and has stopped moving.
  let box = (await target.boundingBox())!
  const height = page.viewportSize()!.height
  for (let i = 0; i < 30; i++) {
    if (box.y < 0 || box.y + 30 > height) await target.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await page.waitForTimeout(100)
    const next = (await target.boundingBox())!
    const still = next.y === box.y && next.x === box.x
    box = next
    if (still && box.y >= 0 && box.y + 30 <= height) break
  }
  const x0 = box.x + box.width / 2
  const y = box.y + Math.min(24, box.height / 2)
  const steps = 12
  const at = (i: number) => Math.round(x0 + (dx * i) / steps)
  if (!touch) {
    await page.mouse.move(x0, y)
    await page.mouse.down()
    for (let i = 1; i <= steps; i++) await page.mouse.move(at(i), y)
    await page.mouse.up()
    return
  }
  if (browserName === 'chromium') {
    const cdp = await page.context().newCDPSession(page)
    const point = (x: number) => [{ x, y: Math.round(y), id: 1 }]
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point(Math.round(x0)) })
    for (let i = 1; i <= steps; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: point(at(i)) })
      await page.waitForTimeout(16)
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await cdp.detach()
    return
  }
  await page.evaluate(async ({ x0, y, xs }) => {
    for (const name of ['setPointerCapture', 'releasePointerCapture'] as const) {
      const real = Element.prototype[name]
      Element.prototype[name] = function (this: Element, id: number) {
        try { real.call(this, id) } catch (err) { if ((err as DOMException).name !== 'NotFoundError') throw err }
      }
    }
    const el = document.elementFromPoint(x0, y)!
    const fire = (type: string, x: number) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, composed: true, pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1 }))
    fire('pointerdown', x0)
    for (const x of xs) { fire('pointermove', x); await new Promise((r) => setTimeout(r, 16)) }
    fire('pointerup', xs[xs.length - 1])
  }, { x0, y, xs: Array.from({ length: steps }, (_, i) => at(i + 1)) })
}

const row = (page: Page, id: string) => page.getByTestId(`quick-${id}`).filter({ visible: true })

for (const form of ['phone', 'desktop'] as const) {
  const touch = form === 'phone'

  test(`${form}: swipe right on a post rates it useful, swipe left not useful; the post stays open and unanswered`, async ({ browser, baseURL }) => {
    const { ctx, page } = await open(browser, baseURL, form)
    const report = row(page, REPORT)
    await expect(report).toBeVisible({ timeout: 20_000 })
    await swipe(page, report, 160, touch)
    await expect(page.getByTestId(`bot-up-${REPORT}`)).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByText('Als nützlich bewertet')).toBeVisible()
    // A rating is not an answer and never opens the thread.
    await expect(page.getByTestId(`bot-state-${REPORT}`)).toHaveCount(0)
    await expect(page.getByTestId(`bot-undo-${REPORT}`)).toBeVisible()
    await expect(page.getByTestId('thread-archive')).toHaveCount(0)

    const ask = row(page, ASK)
    await swipe(page, ask, -160, touch)
    await expect(page.getByTestId(`bot-down-${ASK}`)).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByText('Als nicht nützlich bewertet')).toBeVisible()
    await expect(page.getByTestId(`bot-state-${ASK}`)).toHaveCount(0)
    await expect(page.getByTestId('thread-archive')).toHaveCount(0)
    await ctx.close()
  })

  test(`${form}: a short drag is no rating`, async ({ browser, baseURL }) => {
    const { ctx, page } = await open(browser, baseURL, form)
    const report = row(page, REPORT)
    await expect(report).toBeVisible({ timeout: 20_000 })
    await swipe(page, report, 30, touch)
    await page.waitForTimeout(300)
    await expect(page.getByTestId(`bot-up-${REPORT}`)).toHaveAttribute('aria-selected', 'false')
    await expect(page.getByText('Als nützlich bewertet')).toHaveCount(0)
    await ctx.close()
  })

  test(`${form}: a vertical drag that starts on a post still scrolls the feed (the swipe leaves vertical panning to the browser)`, async ({ browser, baseURL }) => {
    const { ctx, page } = await open(browser, baseURL, form)
    const report = row(page, REPORT)
    await expect(report).toBeVisible({ timeout: 20_000 })
    const touchAction = await report.evaluate((el) => {
      for (let node: HTMLElement | null = el as HTMLElement; node; node = node.parentElement) if (node.style.touchAction) return node.style.touchAction
      return null
    })
    expect(touchAction).toBe('pan-y')
    await ctx.close()
  })

  test(`${form}: the notice after a rating undoes it`, async ({ browser, baseURL }) => {
    const { ctx, page } = await open(browser, baseURL, form)
    const report = row(page, REPORT)
    await expect(report).toBeVisible({ timeout: 20_000 })
    await swipe(page, report, 160, touch)
    await expect(page.getByTestId(`bot-up-${REPORT}`)).toHaveAttribute('aria-selected', 'true')
    await page.getByTestId('toast-action').filter({ hasText: 'Rückgängig' }).click()
    await expect(page.getByTestId(`bot-up-${REPORT}`)).toHaveAttribute('aria-selected', 'false')
    await ctx.close()
  })

  test(`${form}: the tap fallback is two large buttons (44 px or more) that rate like the swipe`, async ({ browser, baseURL }) => {
    const { ctx, page } = await open(browser, baseURL, form)
    await expect(row(page, REPORT)).toBeVisible({ timeout: 20_000 })
    for (const v of ['up', 'down']) {
      const box = (await page.getByTestId(`bot-${v}-${REPORT}`).boundingBox())!
      expect(box.width).toBeGreaterThanOrEqual(44)
      expect(box.height).toBeGreaterThanOrEqual(44)
    }
    await page.getByTestId(`bot-down-${REPORT}`).click()
    await expect(page.getByTestId(`bot-down-${REPORT}`)).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByText('Als nicht nützlich bewertet')).toBeVisible()
    await ctx.close()
  })

  test(`${form}: Heute: swipe a reported post to rate it; large tap targets there too`, async ({ browser, baseURL }) => {
    const { ctx, page } = await open(browser, baseURL, form, 'tab=inbox')
    await page.getByRole('tab', { name: 'Heute' }).click()
    const routine = page.getByTestId(`heute-routine-${REPORT}`)
    await expect(routine).toBeVisible({ timeout: 20_000 })
    for (const v of ['up', 'down']) {
      const box = (await page.getByTestId(`heute-vote-${v}-${REPORT}`).boundingBox())!
      expect(box.width).toBeGreaterThanOrEqual(44)
      expect(box.height).toBeGreaterThanOrEqual(44)
    }
    await swipe(page, routine, -160, touch)
    await expect(page.getByTestId(`heute-vote-down-${REPORT}`)).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByText('Als nicht nützlich bewertet')).toBeVisible()
    await ctx.close()
  })
}
