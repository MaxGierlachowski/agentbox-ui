// Snooze on the board and archive in the Chat tab (ADR 0026), against the demo backend (/demo?snooze=1: two
// snoozed cards, one back from a snooze, one archived Chat-tab entry). The clock is fixed to Monday 10:20, so the
// quick picks are known. With SHOTS_DIR set, the last tests write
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
/** A card on the board (desktop: the columns; phone: the visible column), not the open thread's title. */
const card = (page: Page, title: string) => page.getByTestId('board-columns').or(page.getByTestId('board-pager')).getByText(title, { exact: true }).filter({ visible: true })
const filter = (page: Page) => page.getByTestId('board-snoozed-filter').filter({ visible: true })
const OFFER = 'Hosting-Angebot nachfassen'
const TAXES = 'Belege für die Steuererklärung sammeln'
const WEEKLY = 'Wochenbericht für das Team zusammenfassen'
const LOGS = 'Logs vom Staging-Deploy prüfen'

/** A long press (the phone's card and feed actions). */
async function longPress(page: Page, l: Locator) {
  await expect(l).toBeVisible()
  await page.waitForTimeout(400) // the pager may still be settling after a tab tap
  const b = (await l.boundingBox())!
  await page.mouse.move(b.x + 12, b.y + b.height / 2)
  await page.mouse.down()
  await page.waitForTimeout(900)
  await page.mouse.up()
}

test('board: snoozed cards are hidden by default; the filter shows them with their time and is remembered', async ({ page }) => {
  await open(page)
  await expect(card(page, LOGS)).toBeVisible()
  await expect(card(page, OFFER)).toHaveCount(0)
  await expect(card(page, TAXES)).toHaveCount(0)
  await expect(filter(page)).toHaveText(/Geplant\s*2/)
  await expect(filter(page)).toHaveAttribute('aria-checked', 'false')
  await filter(page).click()
  await expect(card(page, OFFER)).toBeVisible()
  await expect(page.getByTestId('card-snoozed').filter({ hasText: 'bis morgen 09:00' })).toBeVisible()
  await expect(page.getByTestId('card-snoozed').filter({ hasText: /bis Mo\.?,? 09:00/ })).toBeVisible()
  // Per device: still on when the app starts again (the demo replaced the URL, so it is opened anew).
  await page.goto('/demo?snooze=1')
  await expect(card(page, OFFER)).toBeVisible({ timeout: 15_000 })
  await expect(filter(page)).toHaveAttribute('aria-checked', 'true')
  await filter(page).click()
  await expect(card(page, OFFER)).toHaveCount(0)
})

test('board: right click → Morgen snoozes the card; the toast undoes it', async ({ page }) => {
  await open(page)
  await card(page, LOGS).click({ button: 'right' })
  const menu = page.getByRole('menu')
  await expect(menu.getByText('Snoozen bis …')).toBeVisible()
  await expect(menu.getByRole('menuitem', { name: /Später heute\s*18:00/ })).toBeVisible()
  await expect(menu.getByRole('menuitem', { name: /Später diese Woche\s*Mi\.?,? 09:00/ })).toBeVisible()
  await expect(menu.getByRole('menuitem', { name: /Nächste Woche\s*Mo\.?,? 09:00/ })).toBeVisible()
  await menu.getByRole('menuitem', { name: /^Morgen/ }).click()
  await expect(card(page, LOGS)).toHaveCount(0)
  await expect(filter(page)).toHaveText(/Geplant\s*3/)
  await expect(page.getByText('Gesnoozt bis morgen 09:00')).toBeVisible()
  await page.getByRole('button', { name: 'Rückgängig' }).click()
  await expect(card(page, LOGS)).toBeVisible()
  await expect(filter(page)).toHaveText(/Geplant\s*2/)
})

test('thread header: own date and time in the dialog (no native input), then unsnooze from the menu', async ({ page }) => {
  await open(page)
  await card(page, LOGS).click()
  await page.getByTestId('thread-snooze').click()
  await page.getByRole('menuitem', { name: 'Datum & Uhrzeit wählen …' }).click()
  const dialog = page.getByTestId('snooze-dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog.locator('input[type="date"], input[type="datetime-local"], input[type="time"]')).toHaveCount(0)
  await expect(dialog.getByTestId('snooze-month')).toHaveText('Dezember 2026')
  await expect(dialog.getByTestId('snooze-day-13')).toBeDisabled()
  await dialog.getByTestId('snooze-day-20').click()
  await dialog.getByTestId('snooze-time').fill('14:30')
  await expect(dialog.getByTestId('snooze-custom-when')).toContainText(/So\.?,? 14:30/)
  await dialog.getByTestId('snooze-confirm').click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText(/Gesnoozt bis So\.?,? 14:30/)).toBeVisible()
  await expect(card(page, LOGS)).toHaveCount(0) // off the board; its thread stays open
  await page.getByTestId('thread-snooze').click()
  await expect(page.getByRole('menu').getByText(/Gesnoozt bis So\.?,? 14:30/)).toBeVisible()
  await page.getByRole('menuitem', { name: 'Snooze beenden' }).click()
  await expect(card(page, LOGS)).toBeVisible()
})

test('a card back from a snooze is marked until it is opened', async ({ page }) => {
  await open(page)
  const back = page.getByTestId('card-returned')
  await expect(back).toHaveText('Wieder da')
  await card(page, WEEKLY).click()
  await expect(back).toHaveCount(0)
})

test('Chat tab: archived entries hidden; archive by hover with undo; the filter shows them dimmed with Restore', async ({ page }) => {
  await open(page, '&tab=chat')
  const f = page.getByTestId('quick-archived-filter')
  await expect(f).toHaveText(/Archiviert\s*1/)
  await expect(page.getByTestId('quick-demo-q-tokio')).toHaveCount(0)
  const regex = page.getByTestId('quick-demo-q-regex')
  await regex.hover()
  await page.getByTestId('archive-demo-q-regex').click()
  await expect(regex).toHaveCount(0)
  await expect(f).toHaveText(/Archiviert\s*2/)
  await page.getByRole('button', { name: 'Rückgängig' }).click()
  await expect(regex).toBeVisible()
  await f.click()
  await expect(f).toHaveAttribute('aria-checked', 'true')
  const tokio = page.getByTestId('quick-demo-q-tokio')
  await expect(tokio).toBeVisible()
  await expect(page.getByTestId('archived-demo-q-tokio')).toBeVisible()
  await expect(tokio).toHaveCSS('opacity', '0.6')
  await page.getByTestId('restore-demo-q-tokio').click()
  await expect(page.getByTestId('archived-demo-q-tokio')).toHaveCount(0)
  await expect(f).toHaveText(/Archiviert\s*0/)
})

test('Chat tab: archive from the open thread; the thread header restores it', async ({ page }) => {
  await open(page, '&tab=chat')
  await page.getByTestId('quick-demo-q-branch').click()
  await page.getByTestId('thread-archive').click()
  await expect(page.getByTestId('quick-demo-q-branch')).toHaveCount(0)
  await expect(page.getByTestId('thread-archive')).toHaveAccessibleName('Wiederherstellen')
  await page.getByTestId('thread-archive').click()
  await expect(page.getByTestId('quick-demo-q-branch')).toBeVisible()
})

test('phone: long press on a card opens the sheet; Morgen snoozes; the header filter shows it', async ({ browser }, info) => {
  const { ctx, page } = await context(browser, info.project.use.baseURL, 'light', 'phone')
  await open(page)
  await page.getByRole('tab', { name: /Doing/ }).tap()
  await longPress(page, card(page, LOGS))
  await expect(page.getByTestId('snooze-pick-tomorrow')).toBeVisible()
  await expect(page.getByTestId('snooze-pick-later')).toContainText('18:00')
  await page.getByTestId('snooze-pick-tomorrow').tap()
  await expect(card(page, LOGS)).toHaveCount(0)
  await expect(filter(page)).toHaveText(/3/)
  await filter(page).tap()
  await expect(card(page, LOGS)).toBeVisible()
  await expect(page.getByRole('button', { name: new RegExp(LOGS) }).getByTestId('card-snoozed')).toHaveText('bis morgen 09:00')
  await ctx.close()
})

test('phone: long press on a feed entry archives it', async ({ browser }, info) => {
  const { ctx, page } = await context(browser, info.project.use.baseURL, 'light', 'phone')
  await open(page, '&tab=chat')
  await longPress(page, page.getByTestId('quick-demo-q-regex'))
  await page.getByTestId('quick-action-archive').tap()
  await expect(page.getByTestId('quick-demo-q-regex')).toHaveCount(0)
  await expect(page.getByTestId('quick-archived-filter')).toHaveText(/Archiviert\s*2/)
  await ctx.close()
})

async function context(browser: Browser, baseURL: string | undefined, scheme: (typeof SCHEMES)[number], form: keyof typeof FORMS) {
  const ctx = await browser.newContext({ ...FORMS[form], colorScheme: scheme, baseURL, locale: 'de-DE', timezoneId: 'Europe/Berlin', reducedMotion: 'reduce' })
  return { ctx, page: await ctx.newPage() }
}

for (const scheme of SCHEMES) {
  for (const form of Object.keys(FORMS) as (keyof typeof FORMS)[]) {
    test(`${scheme} ${form}: screenshots of the snooze menu, the board with the filter off and on, the Chat feed`, async ({ browser }, info) => {
      test.skip(!process.env.SHOTS_DIR, 'only with SHOTS_DIR')
      test.setTimeout(120_000)
      const dir = `${process.env.SHOTS_DIR}/${info.project.name}`
      const { ctx, page } = await context(browser, info.project.use.baseURL, scheme, form)
      const shot = async (name: string) => {
        await page.waitForTimeout(400)
        await page.screenshot({ path: `${dir}/${scheme}-${form}-${name}.png` })
      }
      await open(page)
      await expect(card(page, LOGS).or(card(page, WEEKLY)).first()).toBeVisible({ timeout: 20_000 })
      if (form === 'desktop') {
        await page.mouse.move(0, 0)
        await shot('board-filter-off')
        await card(page, LOGS).click({ button: 'right' })
        await shot('snooze-menu')
        await page.keyboard.press('Escape')
        await card(page, LOGS).click()
        await page.getByTestId('thread-snooze').click()
        await page.getByRole('menuitem', { name: 'Datum & Uhrzeit wählen …' }).click()
        await page.getByTestId('snooze-day-17').click()
        await shot('snooze-picker')
        await page.getByTestId('snooze-dialog').getByLabel('Schließen').click()
        await page.keyboard.press('Escape')
        await filter(page).click()
        await page.mouse.move(0, 0)
        await shot('board-filter-on')
        await page.getByTestId('tab-chat').click()
        await page.getByTestId('quick-demo-q-regex').hover()
        await shot('chat-archive-action')
        await page.getByTestId('quick-archived-filter').click()
        await page.mouse.move(0, 0)
        await shot('chat-filter-on')
      } else {
        await page.getByRole('tab', { name: /Waiting/ }).tap()
        await shot('board-filter-off')
        await longPress(page, card(page, WEEKLY))
        await expect(page.getByTestId('snooze-pick-tomorrow')).toBeVisible()
        await shot('snooze-menu')
        await page.getByTestId('snooze-custom').tap()
        await page.getByTestId('snooze-day-17').tap()
        await shot('snooze-picker')
        await page.getByRole('button', { name: 'Abbrechen' }).tap()
        await expect(page.getByTestId('snooze-pick-tomorrow')).toBeVisible()
        await page.mouse.click(195, 60) // the backdrop
        await expect(page.getByTestId('snooze-pick-tomorrow')).toHaveCount(0)
        await filter(page).tap()
        await shot('board-filter-on')
        await page.getByTestId('tab-chat').tap()
        await longPress(page, page.getByTestId('quick-demo-q-regex'))
        await shot('chat-archive-action')
        await page.mouse.click(195, 60)
        await expect(page.getByTestId('quick-action-archive')).toHaveCount(0)
        await page.getByTestId('quick-archived-filter').tap()
        await shot('chat-filter-on')
      }
      await ctx.close()
    })
  }
}
