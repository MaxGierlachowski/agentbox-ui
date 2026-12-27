// Ace's suggestions of the first two weeks (ADR 0050) against the demo backend (/demo?bot=suggest). With SHOTS_DIR set
// the last test writes $SHOTS_DIR/<scheme>-<form>-<view>.png (desktop and phone, light and dark).
import { expect, test, type Page } from '@playwright/test'
import APP from '../version.json' with { type: 'json' }

const FIXED = new Date('2026-12-14T10:20:00+01:00')
const INTRO = 'sysbot:demo-intro'
const OFFER = 'sysbot:demo-suggest'
const row = (page: Page, id: string) => page.getByTestId(`quick-${id}`).filter({ visible: true })
const open = async (page: Page, query = 'tab=chat') => {
  await page.clock.setFixedTime(FIXED)
  await page.goto(`/demo?bot=suggest&${query}`)
}

test('a suggestion: what, why and three answers; no rating', async ({ page }) => {
  await open(page)
  const offer = row(page, OFFER)
  await expect(offer).toContainText('Mit Sentry sehe ich sie von selbst')
  await expect(offer).toContainText('Fehler deiner Apps, mit Ursache und Stelle')
  await expect(offer).toContainText('Aufgefallen bei')
  await expect(page.getByTestId(`bot-up-${OFFER}`)).toHaveCount(0)
  for (const label of ['Einrichten', 'Später', 'Nein']) await expect(offer.getByRole('button', { name: label, exact: true })).toBeVisible()
})

for (const [form, viewport] of Object.entries({ desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } })) {
  test(`${form}: "Einrichten" opens exactly that app; the post is answered once it is connected`, async ({ page }) => {
    await page.setViewportSize(viewport)
    // With the real clock, the demo's install runs by it; its sign in page leads nowhere and is closed again.
    page.context().on('page', (tab) => { tab.close().catch(() => {}) })
    await page.goto(`/demo?bot=suggest&tab=chat&backend=${APP.version}`)
    await row(page, OFFER).getByTestId('suggestion-setup').click()
    const finder = page.getByTestId('finder-mcps')
    await expect(finder).toContainText('Fehler deiner Software finden')
    await finder.getByText('Fehler deiner Software finden').click()
    // Closed without setting it up: the suggestion stays open, and no click in the dialog opened the post's thread.
    await page.getByTestId('panel-close').click()
    await expect(page.getByTestId('bot-note')).toHaveCount(0)
    await row(page, OFFER).getByTestId('suggestion-setup').click()
    await finder.getByTestId('entry-action').click()
    await expect(finder.getByTestId('entry-connected')).toBeVisible({ timeout: 15_000 })
    if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/light-${form}-setup.png` })
    await page.getByTestId('panel-close').click()
    await expect(row(page, OFFER).getByTestId('suggestion-setup')).toHaveCount(0)
    await expect(page.getByTestId('bot-note')).toHaveCount(0)
  })
}

test('later and no', async ({ page }) => {
  await open(page)
  await row(page, OFFER).getByTestId('suggestion-later').click()
  await expect(page.getByText('Kommt in drei Tagen wieder')).toBeVisible()
  await open(page)
  await row(page, OFFER).getByTestId('suggestion-no').click()
  await expect(page.getByText('Abgelehnt, Ace schlägt das nicht noch einmal vor').first()).toBeVisible()
})

test('his thread has the same answers', async ({ page }) => {
  await open(page, `tab=chat&thread=${encodeURIComponent(OFFER)}`)
  await expect(page.getByTestId('bot-note').getByTestId('suggestion-setup')).toBeVisible()
})

test('the first post turns it off, Settings show it and turn it on again', async ({ page }) => {
  await open(page)
  await row(page, INTRO).getByTestId('suggestion-no').click()
  await expect(page.getByText('Vorschläge ausgeschaltet').first()).toBeVisible()
  await row(page, OFFER).getByTestId('suggestion-settings').click()
  const group = page.getByTestId('ace-suggestions')
  await expect(group).toContainText('Aus. Einschalten startet zwei neue Wochen.')
  await group.getByTestId('ace-suggest').click()
  await expect(group).toContainText('Läuft bis 25. Dezember')
  await expect(group.getByTestId('ace-suggested-mcp.sentry')).toContainText('offen')
})

test('older backends show no such group', async ({ page }) => {
  await page.goto('/demo?bot=1&settings=bot')
  await expect(page.getByTestId('bot-settings')).toBeVisible()
  await expect(page.getByTestId('ace-suggestions')).toHaveCount(0)
})

test('pictures', async ({ browser, baseURL }) => {
  test.skip(!process.env.SHOTS_DIR, 'only with SHOTS_DIR')
  test.setTimeout(120_000)
  const forms = { desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 }, phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true } }
  await Promise.all(Object.entries(forms).flatMap(([form, options]) => (['light', 'dark'] as const).map(async (colorScheme) => {
    const context = await browser.newContext({ ...options, colorScheme, locale: 'de-DE', timezoneId: 'Europe/Berlin', baseURL, reducedMotion: 'reduce', serviceWorkers: 'block' })
    const page = await context.newPage()
    const shot = (view: string) => page.screenshot({ path: `${process.env.SHOTS_DIR}/${colorScheme}-${form}-${view}.png` })
    await open(page)
    await row(page, OFFER).waitFor()
    await shot('chat')
    await open(page, `tab=chat&thread=${encodeURIComponent(OFFER)}`)
    await page.getByTestId('bot-note').getByTestId('suggestion-setup').waitFor()
    await shot('thread')
    await open(page, 'settings=bot')
    await page.getByTestId('ace-suggestions').scrollIntoViewIfNeeded()
    await shot('settings')
    await context.close()
  })))
})
