// Settings → Paseo (ADR 0041): a Settings section the Paseo plugin adds while it is on, rendered from its
// declarative view. In the demo the real section (server/plugins/paseo/config-section.mjs) runs against an
// in-memory daemon: providers on/off, the default model from the catalog or a custom id (with the hand-made
// claude-opus-5-6 entry kept), undo. Plugin off: no section, no trace. With SHOTS_DIR set, the last test writes
// $SHOTS_DIR/paseo-settings-<form>-<scheme>-<engine>.png (desktop 1440×900, phone 390×844, light and dark).
import { expect, test, type Browser, type Page } from '@playwright/test'

const FIXED = new Date('2026-12-01T10:00:00+01:00')
const NAV = 'settings-nav-ext:paseo:paseo'
const select = (page: Page, provider: string) => page.getByTestId(`section-row-default:${provider}-select`).locator('visible=true')

async function open(page: Page, query = 'paseo=on') {
  await page.clock.setFixedTime(FIXED)
  await page.goto(`/demo?${query}`)
  await page.getByTestId('header-settings').click()
}

test('plugin off: no Paseo section', async ({ page }) => {
  await open(page, 'enable=example')
  await expect(page.getByTestId('settings-nav-agents')).toBeVisible()
  await expect(page.getByTestId(NAV)).toHaveCount(0)
})

test('plugin on: its section with providers, default models and the custom entry kept', async ({ page }) => {
  await open(page)
  await page.getByTestId(NAV).click()
  await expect(page.getByTestId('plugin-section-paseo-paseo')).toBeVisible()
  await expect(select(page, 'claude')).toHaveText('Opus 5.6 (claude-opus-5-6)')
  await expect(page.getByTestId('section-row-custom:claude:claude-opus-5-6')).toContainText('Standard')
  // No credentials, only option names.
  await expect(page.getByTestId('section-row-options:claude')).toContainText('thinking')
  const nav = await page.locator('[data-testid^="settings-nav-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')))
  // Under what Ace works with, before the app's own settings.
  expect(nav.indexOf(NAV)).toBe(nav.indexOf('settings-nav-general') - 1)
})

test('a catalog model as default, then undo; a provider switched on', async ({ page }) => {
  await open(page)
  await page.getByTestId(NAV).click()
  await select(page, 'claude').click()
  await page.getByRole('menuitem', { name: 'Sonnet 5.5 (claude-sonnet-5-5)' }).click()
  await expect(select(page, 'claude')).toHaveText('Sonnet 5.5 (claude-sonnet-5-5)')
  await expect(page.getByTestId('plugin-section-notice')).toContainText('claude default model: claude-sonnet-5-5')
  // The hand-made entry stays, without the flag.
  await expect(page.getByTestId('section-row-custom:claude:claude-opus-5-6')).toBeVisible()
  await page.getByTestId('plugin-section-notice-button').click()
  await expect(select(page, 'claude')).toHaveText('Opus 5.6 (claude-opus-5-6)')
  await page.getByTestId('section-row-enabled:claude-team-switch').click()
  await expect(page.getByTestId('section-row-default:claude-team')).toBeVisible()
})

test('a custom model id with a label', async ({ page }) => {
  await open(page)
  await page.getByTestId(NAV).click()
  await select(page, 'claude-work').click()
  await page.getByRole('menuitem', { name: 'Eigene Modell-ID …' }).click()
  await page.getByTestId('section-row-default:claude-work-custom-value').fill('claude-opus-6-preview')
  await page.getByTestId('section-row-default:claude-work-custom-label').fill('Opus 6 Preview')
  await page.getByTestId('section-row-default:claude-work-custom-save').click()
  await expect(select(page, 'claude-work')).toHaveText('Opus 6 Preview (claude-opus-6-preview)')
  await page.getByTestId('section-row-custom:claude-work:claude-opus-6-preview-button').click()
  await expect(page.getByTestId('section-row-custom:claude-work:claude-opus-6-preview')).toHaveCount(0)
})

async function phone(browser: Browser, baseURL: string | undefined, colorScheme: 'light' | 'dark' = 'light') {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, locale: 'de-DE', timezoneId: 'Europe/Berlin', baseURL, colorScheme, reducedMotion: 'reduce' })
  return { ctx, page: await ctx.newPage() }
}

test('phone: the section in the list, the picker in a bottom sheet', async ({ browser }, info) => {
  const { ctx, page } = await phone(browser, info.project.use.baseURL)
  await page.clock.setFixedTime(FIXED)
  await page.goto('/demo?paseo=on')
  await page.getByTestId('header-settings').tap()
  await page.getByTestId(NAV).tap()
  await select(page, 'claude').tap()
  await page.getByRole('menuitem', { name: 'Haiku 5.5 (claude-haiku-5-5)' }).tap()
  await expect(select(page, 'claude')).toHaveText('Haiku 5.5 (claude-haiku-5-5)')
  await ctx.close()
})

test('screenshots: desktop and phone, light and dark', async ({ browser }, info) => {
  test.skip(!process.env.SHOTS_DIR, 'set SHOTS_DIR to write screenshots')
  test.setTimeout(120_000)
  const dir = process.env.SHOTS_DIR
  const p = info.project.name
  for (const scheme of ['light', 'dark'] as const) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, locale: 'de-DE', timezoneId: 'Europe/Berlin', baseURL: info.project.use.baseURL, colorScheme: scheme, reducedMotion: 'reduce' })
    const page = await ctx.newPage()
    await open(page)
    await page.getByTestId(NAV).click()
    await expect(select(page, 'claude')).toBeVisible()
    await page.mouse.move(0, 0)
    await page.waitForTimeout(400)
    await page.screenshot({ path: `${dir}/paseo-settings-desktop-${scheme}-${p}.png` })
    await select(page, 'claude').click()
    await page.waitForTimeout(300)
    await page.screenshot({ path: `${dir}/paseo-settings-picker-desktop-${scheme}-${p}.png` })
    await ctx.close()
    const ph = await phone(browser, info.project.use.baseURL, scheme)
    await ph.page.clock.setFixedTime(FIXED)
    await ph.page.goto('/demo?paseo=on')
    await ph.page.getByTestId('header-settings').tap()
    await ph.page.waitForTimeout(300)
    await ph.page.screenshot({ path: `${dir}/paseo-settings-list-phone-${scheme}-${p}.png` })
    await ph.page.getByTestId(NAV).tap()
    await expect(select(ph.page, 'claude')).toBeVisible()
    await ph.page.waitForTimeout(400)
    await ph.page.screenshot({ path: `${dir}/paseo-settings-phone-${scheme}-${p}.png` })
    await ph.ctx.close()
  }
})
