// Ace's suggestions of the first two weeks (ADR 0050) against the demo backend (/demo?bot=suggest). With SHOTS_DIR set
// the last test writes $SHOTS_DIR/<scheme>-<form>-<view>.png (desktop and phone, light and dark).
import { expect, test, type Page } from '@playwright/test'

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
  await offer.getByTestId('suggestion-setup').click()
  await expect(page).not.toHaveURL(/thread/)
})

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
