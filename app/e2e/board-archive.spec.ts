// Archive on the board (ADR 0028), against the demo backend (/demo?snooze=1: in Done "Rechnungen vom letzten
// Monat exportieren" and "Tägliche Zusammenfassung", one card archived ("Domain verlängern") with an inbox entry).
// One card by hover (desktop), right click, the thread's header and a long press (phone); "Archive all" in Done's
// header with Undo in the toast; the filter "Archiviert" with Restore; a new reply bringing a card back; the
// inbox opening an archived card. With SHOTS_DIR set, the last tests write
// $SHOTS_DIR/<project>/<scheme>-<form>-<view>.png (desktop 1440×900, phone 390×844, light and dark).
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test'

const MONDAY = new Date('2026-12-14T10:20:00+01:00')
const SCHEMES = ['light', 'dark'] as const
const FORMS = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
} as const

async function open(page: Page, query = '') {
  await page.clock.setFixedTime(MONDAY)
  await page.goto(`/demo?snooze=1${query}`)
}
const board = (page: Page) => page.getByTestId('board-columns').or(page.getByTestId('board-pager'))
/** A card on the board (desktop: the columns; phone: the visible column), not the open thread's title. */
const card = (page: Page, title: string) => board(page).getByText(title, { exact: true }).filter({ visible: true })
/** The card's own box (CardShell), for its opacity. */
const shell = (page: Page, title: string) => board(page).getByRole('button', { name: new RegExp(`^${title}`) }).filter({ visible: true })
const filter = (page: Page) => page.getByTestId('board-archived-filter').filter({ visible: true })
const archiveAll = (page: Page) => page.getByTestId('archive-done').filter({ visible: true })
const INVOICES = 'Rechnungen vom letzten Monat exportieren'
const DAILY = 'Tägliche Zusammenfassung'
const DOMAIN = 'Domain verlängern'
const LOGS = 'Logs vom Staging-Deploy prüfen'

/** Long press, again until the card's or post's action menu is open (the pager can swallow a press after a tab tap). */
async function longPress(page: Page, l: Locator) {
  const menu = page.locator('[data-testid^="card-action-"], [data-testid^="quick-action-"]').filter({ visible: true }).first()
  await expect(async () => {
    await expect(l).toBeVisible()
    await page.waitForTimeout(400) // the pager may still be settling after a tab tap
    const b = (await l.boundingBox())!
    await page.mouse.move(b.x + 12, b.y + b.height / 2)
    await page.mouse.down()
    await page.waitForTimeout(900)
    await page.mouse.up()
    await expect(menu).toBeVisible({ timeout: 1500 })
  }).toPass({ timeout: 15_000 })
}

async function context(browser: Browser, baseURL: string | undefined, scheme: (typeof SCHEMES)[number], form: keyof typeof FORMS) {
  const ctx = await browser.newContext({ ...FORMS[form], colorScheme: scheme, baseURL, locale: 'de-DE', timezoneId: 'Europe/Berlin', reducedMotion: 'reduce' })
  return { ctx, page: await ctx.newPage() }
}

test('desktop: "Archivieren" on hover takes the card off the board; the toast undoes it', async ({ page }) => {
  await open(page)
  await expect(card(page, INVOICES)).toBeVisible()
  await expect(card(page, DOMAIN)).toHaveCount(0)
  await expect(filter(page)).toHaveText(/Archiviert\s*1/)
  const action = page.getByTestId('archive-demo-invoices')
  // The action's box fades in on hover (CSS in PlatformShell.web.tsx).
  const box = page.locator('[data-hk-row-action]').filter({ has: action })
  await expect(box).toHaveCSS('opacity', '0')
  await card(page, INVOICES).hover()
  await expect(box).toHaveCSS('opacity', '1')
  await action.click()
  await expect(card(page, INVOICES)).toHaveCount(0)
  await expect(filter(page)).toHaveText(/Archiviert\s*2/)
  await expect(page.getByText('Archiviert', { exact: true }).filter({ visible: true }).last()).toBeVisible()
  await page.getByRole('button', { name: 'Rückgängig' }).click()
  await expect(card(page, INVOICES)).toBeVisible()
  await expect(filter(page)).toHaveText(/Archiviert\s*1/)
})

test('desktop: right click → Archivieren; the thread header archives and restores the open card', async ({ page }) => {
  await open(page)
  await card(page, INVOICES).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Archivieren' }).click()
  await expect(card(page, INVOICES)).toHaveCount(0)
  await card(page, LOGS).click()
  await page.getByTestId('thread-archive').click()
  await expect(card(page, LOGS)).toHaveCount(0)
  await expect(filter(page)).toHaveText(/Archiviert\s*3/)
  // The thread stays open and says how to get it back.
  // Clicked right away: an answer from before (the thread's refresh) must not undo the move.
  await expect(page.getByTestId('thread-archive')).toHaveAccessibleName('Wiederherstellen')
  await page.getByTestId('thread-archive').click()
  await expect(card(page, LOGS)).toBeVisible()
  await expect(filter(page)).toHaveText(/Archiviert\s*2/)
})

test('desktop: "Alle archivieren" in Done\'s header archives every card there in one call; Undo brings them all back', async ({ page }) => {
  await open(page)
  await expect(card(page, DAILY)).toBeVisible()
  await expect(archiveAll(page)).toHaveText(/Alle archivieren\s*2/)
  const before = await page.evaluate(() => (globalThis as { __hkDemo?: { requests: string[] } }).__hkDemo!.requests.length)
  await archiveAll(page).click()
  await expect(card(page, INVOICES)).toHaveCount(0)
  await expect(card(page, DAILY)).toHaveCount(0)
  await expect(archiveAll(page)).toHaveCount(0)
  await expect(filter(page)).toHaveText(/Archiviert\s*3/)
  await expect(page.getByText('2 archiviert')).toBeVisible()
  const calls = await page.evaluate((n) => (globalThis as { __hkDemo?: { requests: string[] } }).__hkDemo!.requests.slice(n).filter((r) => r.includes('archive')), before)
  expect(calls).toEqual(['POST /api/board/archive'])
  await page.getByRole('button', { name: 'Rückgängig' }).click()
  await expect(card(page, INVOICES)).toBeVisible()
  await expect(card(page, DAILY)).toBeVisible()
  await expect(filter(page)).toHaveText(/Archiviert\s*1/)
})

test('the filter shows archived cards dimmed in their column with Wiederherstellen; per device, off by default', async ({ page }) => {
  await open(page)
  await expect(filter(page)).toHaveAttribute('aria-checked', 'false')
  await filter(page).click()
  await expect(card(page, DOMAIN)).toBeVisible()
  await expect(shell(page, DOMAIN)).toHaveCSS('opacity', '0.6')
  await expect(page.getByTestId('card-archived').filter({ visible: true })).toHaveCount(1)
  // Done's count and "Archive all" leave the archived card out.
  await expect(archiveAll(page)).toHaveText(/Alle archivieren\s*2/)
  // Remembered when the app starts again.
  await page.goto('/demo?snooze=1')
  await expect(card(page, DOMAIN)).toBeVisible({ timeout: 15_000 })
  await expect(filter(page)).toHaveAttribute('aria-checked', 'true')
  // Restore: always shown on an archived card.
  await expect(page.locator('[data-hk-row-action]').filter({ has: page.getByTestId('restore-demo-arch-domain') })).toHaveCSS('opacity', '1')
  await page.getByTestId('restore-demo-arch-domain').click()
  await expect(page.getByTestId('card-archived')).toHaveCount(0)
  await expect(shell(page, DOMAIN)).toHaveCSS('opacity', '1')
  await expect(filter(page)).toHaveText(/Archiviert\s*0/)
  await filter(page).click()
  await expect(card(page, DOMAIN)).toBeVisible()
})

test('the inbox opens an archived card\'s chat; a new reply brings the card back to the board', async ({ page }) => {
  await open(page)
  await expect(card(page, DOMAIN)).toHaveCount(0)
  await page.getByTestId('tab-inbox').click()
  await page.getByTestId('inbox').getByText(DOMAIN).filter({ visible: true }).first().click()
  await expect(page.getByTestId('thread-archive')).toHaveAccessibleName('Wiederherstellen')
  const reply = page.getByPlaceholder('Antworten …').filter({ visible: true }).last()
  await reply.fill('Bitte noch die Rechnung ablegen.')
  await reply.press('Enter')
  // Hermes answers; once the turn is over, the card is back (Waiting), not archived any more.
  await expect(page.getByTestId('thread-archive')).toHaveAccessibleName('Archivieren', { timeout: 15_000 })
  await page.getByTestId('tab-board').click()
  await expect(card(page, DOMAIN)).toBeVisible()
  await expect(filter(page)).toHaveText(/Archiviert\s*0/)
})

test('phone: long press → Archivieren; Done\'s "Alle archivieren"; the header filter with Wiederherstellen', async ({ browser }, info) => {
  const { ctx, page } = await context(browser, info.project.use.baseURL, 'light', 'phone')
  await open(page)
  await page.getByRole('tab', { name: /Doing/ }).tap()
  await longPress(page, card(page, LOGS))
  await expect(page.getByTestId('card-action-snooze')).toBeVisible()
  await page.getByTestId('card-action-archive').tap()
  await expect(card(page, LOGS)).toHaveCount(0)
  await expect(filter(page)).toHaveText(/2/)
  await page.getByRole('tab', { name: /Done/ }).tap()
  await expect(archiveAll(page)).toHaveText(/Alle archivieren\s*2/)
  await archiveAll(page).tap()
  await expect(card(page, INVOICES)).toHaveCount(0)
  await expect(page.getByText('2 archiviert')).toBeVisible()
  await expect(filter(page)).toHaveText(/4/)
  await filter(page).tap()
  await expect(card(page, INVOICES)).toBeVisible()
  await page.getByTestId('restore-demo-invoices').filter({ visible: true }).tap()
  // That card only (the pager's other pages may count as visible in WebKit).
  await expect(page.getByTestId('restore-demo-invoices')).toHaveCount(0)
  await expect(filter(page)).toHaveText(/3/)
  await ctx.close()
})

for (const scheme of SCHEMES) {
  for (const form of Object.keys(FORMS) as (keyof typeof FORMS)[]) {
    test(`${scheme} ${form}: screenshots of the card's archive action, Done's header, the toast, the filter on`, async ({ browser }, info) => {
      test.skip(!process.env.SHOTS_DIR, 'only with SHOTS_DIR')
      test.setTimeout(120_000)
      const dir = `${process.env.SHOTS_DIR}/${info.project.name}`
      const { ctx, page } = await context(browser, info.project.use.baseURL, scheme, form)
      const shot = async (name: string) => {
        await page.waitForTimeout(400)
        await page.screenshot({ path: `${dir}/${scheme}-${form}-${name}.png` })
      }
      await open(page)
      if (form === 'desktop') {
        await expect(card(page, INVOICES)).toBeVisible({ timeout: 20_000 })
        await card(page, INVOICES).hover()
        await expect(page.locator('[data-hk-row-action]').filter({ has: page.getByTestId('archive-demo-invoices') })).toHaveCSS('opacity', '1')
        await shot('board-archive-action')
        await archiveAll(page).click()
        await expect(page.getByText('2 archiviert')).toBeVisible()
        await page.mouse.move(0, 0)
        await shot('board-archive-toast')
        await page.getByRole('button', { name: 'Rückgängig' }).click()
        await expect(card(page, INVOICES)).toBeVisible()
        await filter(page).click()
        await expect(card(page, DOMAIN)).toBeVisible()
        await page.mouse.move(0, 0)
        await shot('board-archived-filter-on')
      } else {
        await page.getByRole('tab', { name: /Done/ }).tap()
        await expect(archiveAll(page)).toBeVisible({ timeout: 20_000 })
        await shot('board-done-header')
        await longPress(page, card(page, INVOICES))
        await expect(page.getByTestId('card-action-archive')).toBeVisible()
        await shot('board-archive-action')
        await page.getByTestId('card-action-archive').tap()
        await expect(page.getByText('Archiviert', { exact: true }).last()).toBeVisible()
        await shot('board-archive-toast')
        await page.getByRole('button', { name: 'Rückgängig' }).tap()
        await expect(card(page, INVOICES)).toBeVisible()
        await filter(page).tap()
        await expect(card(page, DOMAIN)).toBeVisible()
        await shot('board-archived-filter-on')
      }
      await ctx.close()
    })
  }
}
