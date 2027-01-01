// Snooze on the board and archive in the Chat tab (ADR 0026), snooze in the Chat tab (ADR 0027), against the
// demo backend (/demo?snooze=1: two snoozed cards, one back from a snooze; in the feed one archived entry, one
// snoozed until tomorrow 09:00 and one from Friday back from its snooze). The clock is fixed to Monday 10:20, so the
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
  await l.scrollIntoViewIfNeeded() // with the phone's larger type an entry can sit below the screen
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
  await expect(page.getByRole('button', { name: 'Rückgängig' })).toBeVisible()
  await page.getByTestId('thread-archive').click()
  await expect(page.getByTestId('quick-demo-q-branch')).toBeVisible()
})

test('phone: long press on a card → Snoozen bis … opens the snooze sheet; Morgen snoozes; the header filter shows it', async ({ browser }, info) => {
  const { ctx, page } = await context(browser, info.project.use.baseURL, 'light', 'phone')
  await open(page)
  await page.getByRole('tab', { name: /Doing/ }).tap()
  await longPress(page, card(page, LOGS))
  await page.getByTestId('card-action-snooze').tap()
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

// ---------- snooze in the Chat tab (ADR 0027) ----------
const qfilter = (page: Page) => page.getByTestId('quick-snoozed-filter').filter({ visible: true })

test('Chat tab: snoozed entries hidden; the filter "Geplant" shows them with their time and Aufwecken; remembered', async ({ page }) => {
  await open(page, '&tab=chat')
  await expect(page.getByTestId('quick-demo-q-regex')).toBeVisible()
  await expect(page.getByTestId('quick-demo-q-trip')).toHaveCount(0)
  await expect(qfilter(page)).toHaveText(/Geplant\s*1/)
  await expect(qfilter(page)).toHaveAttribute('aria-checked', 'false')
  await qfilter(page).click()
  const trip = page.getByTestId('quick-demo-q-trip')
  await expect(trip).toBeVisible()
  await expect(page.getByTestId('snoozed-demo-q-trip')).toHaveText('bis morgen 09:00')
  await expect(trip).toHaveCSS('opacity', '0.6')
  // Per device: still on after a restart of the app.
  await page.goto('/demo?snooze=1&tab=chat')
  await expect(page.getByTestId('quick-demo-q-trip')).toBeVisible({ timeout: 15_000 })
  await expect(qfilter(page)).toHaveAttribute('aria-checked', 'true')
  // Aufwecken (always shown on a snoozed row): back in the feed, no time any more.
  await page.getByTestId('unsnooze-demo-q-trip').click()
  await expect(page.getByText('Wieder im Chat')).toBeVisible()
  await expect(page.getByTestId('snoozed-demo-q-trip')).toHaveCount(0)
  await expect(qfilter(page)).toHaveText(/Geplant\s*0/)
  await qfilter(page).click()
  await expect(page.getByTestId('quick-demo-q-trip')).toBeVisible()
})

test('Chat tab: hover → Snoozen → Morgen (the board\'s picks) hides the entry; the toast undoes it', async ({ page }) => {
  await open(page, '&tab=chat')
  const regex = page.getByTestId('quick-demo-q-regex')
  await regex.hover()
  await page.getByTestId('snooze-demo-q-regex').click()
  const menu = page.getByRole('menu')
  await expect(menu.getByText('Snoozen bis …')).toBeVisible()
  await expect(menu.getByRole('menuitem', { name: /Später heute\s*18:00/ })).toBeVisible()
  await expect(menu.getByRole('menuitem', { name: /Später diese Woche\s*Mi\.?,? 09:00/ })).toBeVisible()
  await expect(menu.getByRole('menuitem', { name: /Nächste Woche\s*Mo\.?,? 09:00/ })).toBeVisible()
  await expect(menu.getByRole('menuitem', { name: 'Datum & Uhrzeit wählen …' })).toBeVisible()
  await menu.getByRole('menuitem', { name: /^Morgen/ }).click()
  await expect(regex).toHaveCount(0)
  await expect(qfilter(page)).toHaveText(/Geplant\s*2/)
  await expect(page.getByText('Gesnoozt bis morgen 09:00')).toBeVisible()
  await page.getByRole('button', { name: 'Rückgängig' }).click()
  await expect(regex).toBeVisible()
  await expect(qfilter(page)).toHaveText(/Geplant\s*1/)
})

test('Chat tab: snoozing an archived entry restores it; archiving a snoozed one ends the snooze', async ({ page }) => {
  await open(page, '&tab=chat')
  const archived = page.getByTestId('quick-archived-filter')
  await archived.click()
  await page.getByTestId('quick-demo-q-tokio').hover()
  await page.getByTestId('snooze-demo-q-tokio').click()
  await page.getByRole('menu').getByRole('menuitem', { name: /^Morgen/ }).click()
  await expect(archived).toHaveText(/Archiviert\s*0/)
  await expect(qfilter(page)).toHaveText(/Geplant\s*2/)
  await archived.click()
  await qfilter(page).click()
  await expect(page.getByTestId('snoozed-demo-q-tokio')).toBeVisible()
  await expect(page.getByTestId('archived-demo-q-tokio')).toHaveCount(0)
  await page.getByTestId('quick-demo-q-trip').hover()
  await page.getByTestId('archive-demo-q-trip').click()
  await expect(qfilter(page)).toHaveText(/Geplant\s*1/)
  await expect(archived).toHaveText(/Archiviert\s*1/)
  await expect(page.getByTestId('quick-demo-q-trip')).toHaveCount(0)
})

test('Chat tab: an entry back from a snooze sits at the newest end, marked "Wieder da" until opened', async ({ page }) => {
  await open(page, '&tab=chat')
  const gift = page.getByTestId('quick-demo-q-gift')
  await expect(page.getByTestId('returned-demo-q-gift')).toHaveText('Wieder da')
  await expect(gift).toContainText('Freitag, 11. Dezember, 16:20') // its own day, under today's divider
  // Below this morning's entries (the feed's newest end, right above the composer).
  const y = async (l: Locator) => (await l.boundingBox())!.y
  expect(await y(gift)).toBeGreaterThan(await y(page.getByTestId('quick-demo-q-branch')))
  await gift.click()
  await expect(page.getByTestId('returned-demo-q-gift')).toHaveCount(0)
})

test('Chat tab: the clock in the open thread\'s header snoozes the entry', async ({ page }) => {
  await open(page, '&tab=chat')
  await page.getByTestId('quick-demo-q-branch').click()
  await page.getByTestId('thread-snooze').click()
  await page.getByRole('menuitem', { name: /^Nächste Woche/ }).click()
  await expect(page.getByTestId('quick-demo-q-branch')).toHaveCount(0)
  await expect(page.getByText(/Gesnoozt bis Mo\.?,? 09:00/)).toBeVisible()
  await page.getByTestId('thread-snooze').click()
  await page.getByRole('menuitem', { name: 'Snooze beenden' }).click()
  await expect(page.getByTestId('quick-demo-q-branch')).toBeVisible()
})

test('Chat tab: own date and time in the dialog says it comes back in the chat', async ({ page }) => {
  await open(page, '&tab=chat')
  await page.getByTestId('quick-demo-q-regex').hover()
  await page.getByTestId('snooze-demo-q-regex').click()
  await page.getByRole('menuitem', { name: 'Datum & Uhrzeit wählen …' }).click()
  const dialog = page.getByTestId('snooze-dialog')
  await expect(dialog.getByText('Die Nachricht verschwindet bis dahin aus dem Chat.')).toBeVisible()
  await dialog.getByTestId('snooze-day-18').click()
  await expect(dialog.getByTestId('snooze-custom-when')).toContainText(/Zurück im Chat: Fr\.?,? 09:00/)
  await dialog.getByTestId('snooze-confirm').click()
  await expect(page.getByTestId('quick-demo-q-regex')).toHaveCount(0)
})

test('phone: long press on a feed entry → Snoozen bis … opens the snooze sheet; Morgen snoozes it', async ({ browser }, info) => {
  const { ctx, page } = await context(browser, info.project.use.baseURL, 'light', 'phone')
  await open(page, '&tab=chat')
  await longPress(page, page.getByTestId('quick-demo-q-regex'))
  await page.getByTestId('quick-action-snooze').tap()
  await expect(page.getByTestId('snooze-pick-tomorrow')).toBeVisible()
  await page.getByTestId('snooze-pick-tomorrow').tap()
  await expect(page.getByTestId('quick-demo-q-regex')).toHaveCount(0)
  await expect(qfilter(page)).toHaveText(/2/)
  await qfilter(page).tap()
  await expect(page.getByTestId('snoozed-demo-q-regex')).toHaveText('bis morgen 09:00')
  await page.getByTestId('unsnooze-demo-q-regex').tap()
  await expect(page.getByTestId('snoozed-demo-q-regex')).toHaveCount(0)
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
        await page.getByTestId('card-action-snooze').tap()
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

    test(`${scheme} ${form}: screenshots of the Chat tab's snooze action, the filter "Geplant" on, an entry back`, async ({ browser }, info) => {
      test.skip(!process.env.SHOTS_DIR, 'only with SHOTS_DIR')
      test.setTimeout(120_000)
      const dir = `${process.env.SHOTS_DIR}/${info.project.name}`
      const { ctx, page } = await context(browser, info.project.use.baseURL, scheme, form)
      const shot = async (name: string) => {
        await page.waitForTimeout(400)
        await page.screenshot({ path: `${dir}/${scheme}-${form}-${name}.png` })
      }
      await open(page, '&tab=chat')
      await expect(page.getByTestId('quick-demo-q-gift')).toBeVisible({ timeout: 20_000 })
      if (form === 'desktop') {
        await page.mouse.move(0, 0)
        await shot('chat-returned')
        await page.getByTestId('quick-demo-q-regex').hover()
        await page.getByTestId('snooze-demo-q-regex').click()
        await expect(page.getByRole('menu')).toBeVisible()
        await shot('chat-snooze-action')
        await page.keyboard.press('Escape')
        await qfilter(page).click()
        await page.mouse.move(0, 0)
        await shot('chat-snoozed-filter-on')
      } else {
        await shot('chat-returned')
        await longPress(page, page.getByTestId('quick-demo-q-regex'))
        await expect(page.getByTestId('quick-action-snooze')).toBeVisible()
        await shot('chat-snooze-action')
        await page.getByTestId('quick-action-snooze').tap()
        await expect(page.getByTestId('snooze-pick-tomorrow')).toBeVisible()
        await shot('chat-snooze-sheet')
        await page.mouse.click(195, 60)
        await expect(page.getByTestId('snooze-pick-tomorrow')).toHaveCount(0)
        await qfilter(page).tap()
        // The snoozed entry (this morning) in view, not only the feed's newest end.
        await page.getByTestId('quick-demo-q-trip').evaluate((el) => el.scrollIntoView({ block: 'center' }))
        await shot('chat-snoozed-filter-on')
      }
      await ctx.close()
    })
  }
}

for (const [tab, x] of [['New', 0], ['Doing', 1]] as const) {
  test(`phone: a tap on ${tab} while the board is still loading (slow device) is kept`, async ({ browser }, info) => {
    test.skip(info.project.name !== 'chromium', 'slows the CPU down through the Chrome DevTools protocol')
    const { ctx, page } = await context(browser, info.project.use.baseURL, 'light', 'phone')
    await (await ctx.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: 6 })
    await open(page)
    await page.getByRole('tab', { name: new RegExp(`^${tab}`) }).tap()
    await page.waitForTimeout(1500) // the board's own first jump would come now
    // The board knows about it too: the column is stored as the choice.
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('hk_prefs') || '{}').column)).toBe(tab.toLowerCase())
    const pager = await page.getByTestId('board-pager').evaluate((el) => {
      const s = [...el.querySelectorAll('*')].find((n) => n.scrollWidth > n.clientWidth * 3 && getComputedStyle(n).scrollSnapType !== 'none')!
      return s.scrollLeft / s.clientWidth
    })
    expect(pager).toBeCloseTo(x, 2)
    await ctx.close()
  })
}
