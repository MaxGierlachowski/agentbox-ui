// Settings → Agents (ADR 0040) against the demo backend (lib/demo-agents.ts): one row per Hermes profile with its
// kind, a line about it and its default model. The picker lists THAT profile's models (the main one includes
// claude-opus-5-6), has no "Standard" row and ends with "Eigene Modell-ID …"; a pick is written, read back and
// can be undone; Ace's row is the same value as the model in Settings → Ace; the leftover profile (no model list)
// still takes a custom id. With SHOTS_DIR set, the last test writes
// $SHOTS_DIR/agents-<form>-<scheme>-<engine>.png (desktop 1440×900, phone 390×844, light and dark) plus the board.
import { expect, test, type Browser, type Page } from '@playwright/test'

const FIXED = new Date('2026-12-01T10:00:00+01:00')
const row = (page: Page, name: string) => page.getByTestId(`agent-row-${name}`)
const picker = (page: Page, name: string) => page.getByTestId(`agent-model-${name}`).locator('visible=true')

async function openAgents(page: Page) {
  await page.clock.setFixedTime(FIXED)
  await page.goto('/demo?bot=1')
  await page.getByTestId('header-settings').click()
  await page.getByTestId('settings-nav-agents').click()
  await expect(page.getByTestId('settings-section-agents')).toBeVisible()
  await expect(picker(page, 'default')).toHaveText('claude-opus-5-6')
}

test('one row per profile: kind, description, model', async ({ page }) => {
  await openAgents(page)
  const names = await page.locator('[data-testid^="agent-row-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')!.slice(10)))
  expect(names).toEqual(['default', 'default-ace', 'support', 'data', 'infra', 'default-mat'])
  await expect(row(page, 'default')).toContainText('Hauptprofil')
  await expect(row(page, 'default-ace')).toContainText('Ace')
  await expect(row(page, 'support')).toContainText('Beantwortet Tickets')
  await expect(row(page, 'default-mat')).toContainText('ungenutzt')
  await expect(picker(page, 'data')).toHaveText('google/gemini-2.5-pro')
  await expect(picker(page, 'default-mat')).toHaveText('kein Modell gesetzt')
})

test('a pick from the profile\'s own list is written, read back and undone', async ({ page }) => {
  await openAgents(page)
  await picker(page, 'support').click()
  // Four Anthropic and two OpenRouter models, no "Standard", then the custom entry.
  await expect(page.getByRole('menuitem', { name: /^Standard/ })).toHaveCount(0)
  await expect(page.getByRole('menuitem', { name: 'Eigene Modell-ID …' })).toBeVisible()
  await page.getByRole('menuitem', { name: 'claude-opus-5-6' }).click()
  await expect(picker(page, 'support')).toHaveText('claude-opus-5-6')
  await expect(page.getByTestId('agent-change-support')).toContainText('vorher claude-sonnet-5-5 (anthropic)')
  await page.getByTestId('agent-undo-support').click()
  await expect(picker(page, 'support')).toHaveText('claude-sonnet-5-5')
  await expect(page.getByTestId('agent-change-support')).toHaveCount(0)
})

test('a custom model id the list does not show', async ({ page }) => {
  await openAgents(page)
  await picker(page, 'infra').click()
  await page.getByRole('menuitem', { name: 'Eigene Modell-ID …' }).click()
  await page.getByTestId('agent-custom-model').fill('claude-opus-6-preview')
  await expect(page.getByTestId('agent-custom-provider')).toHaveValue('anthropic')
  await page.getByTestId('agent-custom-save').click()
  await expect(picker(page, 'infra')).toHaveText('claude-opus-6-preview')
  // The leftover profile has no model list: its button opens the custom entry right away.
  await expect(row(page, 'default-mat')).toContainText('Keine Modellliste')
  await picker(page, 'default-mat').click()
  await page.getByTestId('agent-custom-model').fill('claude-haiku-5-5')
  await page.getByTestId('agent-custom-provider').fill('anthropic')
  await page.getByTestId('agent-custom-model').press('Enter')
  await expect(picker(page, 'default-mat')).toHaveText('claude-haiku-5-5')
})

test('Ace\'s row is the same value as Settings → Ace', async ({ page }) => {
  await openAgents(page)
  await picker(page, 'default-ace').click()
  await page.getByRole('menuitem', { name: 'claude-opus-5-6' }).click()
  await expect(picker(page, 'default-ace')).toHaveText('claude-opus-5-6')
  await page.getByTestId('settings-nav-bot').click()
  await expect(page.getByTestId('settings-section-bot')).toBeVisible()
  await expect(page.getByRole('combobox', { name: 'Modell' }).first()).toHaveText('claude-opus-5-6')
})

async function phone(browser: Browser, baseURL: string | undefined, colorScheme: 'light' | 'dark' = 'light') {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, locale: 'de-DE', timezoneId: 'Europe/Berlin', baseURL, colorScheme, reducedMotion: 'reduce' })
  return { ctx, page: await ctx.newPage() }
}

async function phoneAgents(page: Page) {
  await page.clock.setFixedTime(FIXED)
  await page.goto('/demo?bot=1')
  await page.getByTestId('header-settings').tap()
  await page.getByTestId('settings-nav-agents').tap()
  await expect(picker(page, 'default')).toHaveText('claude-opus-5-6')
}

test('phone: the same section, the picker in a bottom sheet', async ({ browser }, info) => {
  const { ctx, page } = await phone(browser, info.project.use.baseURL)
  await phoneAgents(page)
  const box = await picker(page, 'support').boundingBox()
  expect(box!.width).toBeGreaterThan(390 - 2 * 16 - 40)
  await picker(page, 'support').tap()
  await expect(page.getByText('Modell wählen', { exact: true })).toBeVisible()
  await page.getByRole('menuitem', { name: 'claude-haiku-5-5' }).tap()
  await expect(picker(page, 'support')).toHaveText('claude-haiku-5-5')
  await ctx.close()
})

// ---------- screenshots (SHOTS_DIR) ----------
test('screenshots: desktop and phone, light and dark, next to the board', async ({ browser }, info) => {
  test.skip(!process.env.SHOTS_DIR, 'set SHOTS_DIR to write screenshots')
  test.setTimeout(120_000)
  const dir = process.env.SHOTS_DIR
  const p = info.project.name
  for (const scheme of ['light', 'dark'] as const) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, locale: 'de-DE', timezoneId: 'Europe/Berlin', baseURL: info.project.use.baseURL, colorScheme: scheme, reducedMotion: 'reduce' })
    const page = await ctx.newPage()
    await page.clock.setFixedTime(FIXED)
    await page.goto('/demo?bot=1')
    await expect(page.getByTestId('tab-board')).toBeVisible()
    await page.mouse.move(0, 0)
    await page.waitForTimeout(400)
    await page.screenshot({ path: `${dir}/board-desktop-${scheme}-${p}.png` })
    await page.getByTestId('header-settings').click()
    await page.getByTestId('settings-nav-agents').click()
    await expect(picker(page, 'default')).toHaveText('claude-opus-5-6')
    await page.mouse.move(0, 0)
    await page.waitForTimeout(400)
    await page.screenshot({ path: `${dir}/agents-desktop-${scheme}-${p}.png` })
    await picker(page, 'support').click()
    await page.waitForTimeout(300)
    await page.screenshot({ path: `${dir}/agents-picker-desktop-${scheme}-${p}.png` })
    await ctx.close()

    const ph = await phone(browser, info.project.use.baseURL, scheme)
    await ph.page.clock.setFixedTime(FIXED)
    await ph.page.goto('/demo?bot=1')
    await expect(ph.page.getByTestId('header-settings')).toBeVisible()
    await ph.page.waitForTimeout(400)
    await ph.page.screenshot({ path: `${dir}/board-phone-${scheme}-${p}.png` })
    await ph.page.getByTestId('header-settings').tap()
    await ph.page.getByTestId('settings-nav-agents').tap()
    await expect(picker(ph.page, 'default')).toHaveText('claude-opus-5-6')
    await ph.page.waitForTimeout(400)
    await ph.page.screenshot({ path: `${dir}/agents-phone-${scheme}-${p}.png` })
    await picker(ph.page, 'support').tap()
    await ph.page.waitForTimeout(400)
    await ph.page.screenshot({ path: `${dir}/agents-picker-phone-${scheme}-${p}.png` })
    await ph.ctx.close()
  }
})
