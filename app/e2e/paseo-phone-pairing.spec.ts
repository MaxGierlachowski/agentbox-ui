// Settings → Paseo → the Paseo app on a phone (ADR 0054), in the demo: phone access is off by default and opening
// the page changes nothing; switched on, the code comes only with "Show code" (the QR code, the link to copy or
// open, the hint to install the app), goes again with "Hide code" or when the view is loaded anew, and switching off
// takes the button away. The demo's link is an obvious fake (paseo.example). With SHOTS_DIR set, the last test writes
// $SHOTS_DIR/paseo-pairing-<form>-<lang>-<scheme>-<engine>.png (desktop 1440×900, phone 390×844).
import { expect, test, type Browser, type Page } from '@playwright/test'

const FIXED = new Date('2026-12-01T10:00:00+01:00')
const NAV = 'settings-nav-ext:paseo:paseo'
const FAKE = 'https://paseo.example/#offer=demo-only-not-a-real-code'
const access = (page: Page) => page.getByTestId('section-row-phone-access-switch').locator('visible=true')
const show = (page: Page) => page.getByTestId('section-row-phone-show-button').locator('visible=true')
const code = (page: Page) => page.getByTestId('section-row-phone-code-qr').locator('visible=true')

async function open(page: Page) {
  await page.clock.setFixedTime(FIXED)
  await page.goto('/demo?paseo=on')
  await page.getByTestId('header-settings').click()
  await page.getByTestId(NAV).click()
  await expect(page.getByTestId('plugin-section-group-phone')).toBeVisible()
}

test('off by default: no code, no link, nothing switched by opening the page', async ({ page }) => {
  await open(page)
  await expect(access(page)).toHaveAttribute('aria-checked', 'false')
  const group = page.getByTestId('plugin-section-group-phone')
  await expect(group).toContainText('relay.paseo.sh')
  await expect(group).toContainText('Ende-zu-Ende-verschlüsselt')
  await expect(group).toContainText('vollen Zugriff auf alle Agents, Terminals und Dateien dieser Box')
  await expect(page.getByTestId('section-row-phone-show')).toHaveCount(0)
  expect(await page.content()).not.toContain('offer=')
})

test('on: the code only on demand, with its link; hidden again; gone on a new load; off takes the button away', async ({ page }) => {
  await open(page)
  await access(page).click()
  await expect(access(page)).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByTestId('section-row-phone-access')).toContainText('Ausschalten trennt sofort jedes verbundene Handy')
  await expect(show(page)).toBeVisible()
  expect(await page.content()).not.toContain('offer=')
  await show(page).click()
  await expect(code(page)).toBeVisible()
  await expect(page.getByTestId('section-row-phone-code-qr-code').locator('visible=true')).toBeVisible()
  await expect(page.getByTestId('section-row-phone-code-qr-link').locator('visible=true')).toHaveText(FAKE)
  await expect(page.getByTestId('section-row-phone-code-qr-copy').locator('visible=true')).toBeVisible()
  await expect(page.getByTestId('section-row-phone-code-qr-open').locator('visible=true')).toBeVisible()
  await expect(page.getByTestId('section-row-phone-code')).toContainText('Installiere die Paseo-App')
  await page.getByTestId('section-row-phone-hide-button').locator('visible=true').click()
  await expect(page.getByTestId('section-row-phone-code')).toHaveCount(0)
  expect(await page.content()).not.toContain('offer=')
  // Shown again, then the section loaded anew (another section and back): the plain view never has it.
  await show(page).click()
  await expect(code(page)).toBeVisible()
  await page.getByTestId('settings-nav-general').click()
  await page.getByTestId(NAV).click()
  await expect(show(page)).toBeVisible()
  await expect(page.getByTestId('section-row-phone-code')).toHaveCount(0)
  await access(page).click()
  await expect(access(page)).toHaveAttribute('aria-checked', 'false')
  await expect(page.getByTestId('section-row-phone-show')).toHaveCount(0)
})

test('English texts', async ({ browser }, info) => {
  const ctx = await browser.newContext({ locale: 'en-US', timezoneId: 'Europe/Berlin', baseURL: info.project.use.baseURL, viewport: { width: 1440, height: 900 } })
  const page = await ctx.newPage()
  await open(page)
  const group = page.getByTestId('plugin-section-group-phone')
  await expect(group).toContainText('Paseo app on your phone')
  await expect(group).toContainText('end-to-end encrypted')
  await expect(group).toContainText('full access to all agents, terminals and files on this box')
  await access(page).click()
  await show(page).click()
  await expect(page.getByTestId('section-row-phone-code')).toContainText('Install the Paseo app')
  await expect(page.getByTestId('section-row-phone-code-qr-copy').locator('visible=true')).toHaveText('Copy link')
  await expect(page.getByTestId('section-row-phone-code-qr-open').locator('visible=true')).toHaveText('Open link')
  await ctx.close()
})

async function phone(browser: Browser, baseURL: string | undefined, colorScheme: 'light' | 'dark' = 'light', locale = 'de-DE') {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, locale, timezoneId: 'Europe/Berlin', baseURL, colorScheme, reducedMotion: 'reduce' })
  return { ctx, page: await ctx.newPage() }
}

async function openPhone(page: Page) {
  await page.clock.setFixedTime(FIXED)
  await page.goto('/demo?paseo=on')
  await page.getByTestId('header-settings').tap()
  await page.getByTestId(NAV).tap()
  await expect(page.getByTestId('plugin-section-group-phone')).toBeVisible()
}

test('phone: switch on, show the code, the QR code fits the screen', async ({ browser }, info) => {
  const { ctx, page } = await phone(browser, info.project.use.baseURL)
  await openPhone(page)
  await access(page).tap()
  await show(page).tap()
  const box = await page.getByTestId('section-row-phone-code-qr-code').locator('visible=true').boundingBox()
  expect(box && box.x >= 0 && box.x + box.width <= 390).toBeTruthy()
  await expect(page.getByTestId('section-row-phone-code-qr-link').locator('visible=true')).toHaveText(FAKE)
  await ctx.close()
})

test('screenshots: desktop and phone, German and English, light and dark', async ({ browser }, info) => {
  test.skip(!process.env.SHOTS_DIR, 'set SHOTS_DIR to write screenshots')
  test.setTimeout(240_000)
  const dir = process.env.SHOTS_DIR
  const p = info.project.name
  for (const [lang, locale] of [['de', 'de-DE'], ['en', 'en-US']] as const) {
    for (const scheme of ['light', 'dark'] as const) {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, locale, timezoneId: 'Europe/Berlin', baseURL: info.project.use.baseURL, colorScheme: scheme, reducedMotion: 'reduce' })
      const page = await ctx.newPage()
      await open(page)
      const group = page.getByTestId('plugin-section-group-phone').locator('visible=true')
      await group.scrollIntoViewIfNeeded()
      await page.mouse.move(0, 0)
      await page.waitForTimeout(300)
      await page.screenshot({ path: `${dir}/paseo-pairing-desktop-off-${lang}-${scheme}-${p}.png` })
      await access(page).click()
      await show(page).click()
      await expect(code(page)).toBeVisible()
      await code(page).scrollIntoViewIfNeeded()
      await page.mouse.move(0, 0)
      await page.waitForTimeout(300)
      await page.screenshot({ path: `${dir}/paseo-pairing-desktop-code-${lang}-${scheme}-${p}.png` })
      await ctx.close()
      const ph = await phone(browser, info.project.use.baseURL, scheme, locale)
      await openPhone(ph.page)
      await ph.page.getByTestId('plugin-section-group-phone').locator('visible=true').scrollIntoViewIfNeeded()
      await ph.page.waitForTimeout(300)
      await ph.page.screenshot({ path: `${dir}/paseo-pairing-phone-off-${lang}-${scheme}-${p}.png` })
      await access(ph.page).tap()
      await show(ph.page).tap()
      await expect(code(ph.page)).toBeVisible()
      await code(ph.page).scrollIntoViewIfNeeded()
      await ph.page.waitForTimeout(300)
      await ph.page.screenshot({ path: `${dir}/paseo-pairing-phone-code-${lang}-${scheme}-${p}.png` })
      await ph.ctx.close()
    }
  }
})
