// Settings → Ace → Datenquellen: Hermes' trust tier per granted source (ADR 0035 addendum), against the demo
// backend (/demo?bot=1). "tickets" is granted with only annotated read-only tools, so its computed tier is
// `untrusted`: the row says Ace's calls are refused. "Ohne Rückfrage" asks first and says what it means; cancel
// keeps it, OK sets it; "Mit Rückfrage" and "Automatisch" need no confirmation. The tool list stays openable.
// With SHOTS_DIR set, the last test writes $SHOTS_DIR/<project>-<scheme>-<form>.png (desktop 1440×900, phone
// 390×844, light and dark).
import fs from 'node:fs'
import path from 'node:path'
import { expect, test, type Page } from '@playwright/test'

const FIXED = new Date('2026-12-14T10:20:00+01:00')
const FORMS = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
} as const

// The chosen segment of Segmented (react-native-web renders no aria-selected for it).
const SELECTED = /(^|\s)bg-muted(\s|$)/

async function open(page: Page) {
  await page.clock.setFixedTime(FIXED)
  await page.goto('/demo?bot=1&settings=bot')
  await expect(page.getByTestId('bot-source-tickets')).toContainText('Nur lesen: 3 Tools', { timeout: 20_000 })
}

test('trust: an untrusted source says its calls are refused; full asks first; back to automatic', async ({ page }) => {
  await open(page)
  const rowT = page.getByTestId('bot-source-tickets')
  await expect(page.getByTestId('bot-source-refused-tickets')).toBeVisible()
  await expect(rowT).toContainText('Aces Aufrufe werden abgelehnt')
  // Not granted: no tier, no badge.
  await expect(page.getByTestId('bot-source-refused-database')).toHaveCount(0)

  await page.getByTestId('bot-source-open-tickets').click()
  const trust = page.getByTestId('bot-source-trust-tickets')
  await expect(trust).toContainText('Automatisch (Mit Rückfrage)')
  await expect(page.getByTestId('bot-source-trust-now-tickets')).toContainText('seine Aufrufe werden abgelehnt')
  await expect(page.getByTestId('bot-source-trust-auto-tickets')).toHaveClass(SELECTED)

  // "Ohne Rückfrage": the confirmation says what it means. Cancel keeps everything.
  const said: string[] = []
  let answer = false
  page.on('dialog', (d) => { said.push(d.message()); void (answer ? d.accept() : d.dismiss()) })
  await page.getByTestId('bot-source-trust-full-tickets').click()
  await expect.poll(() => said.join('\n')).toContain('tickets ohne Rückfrage nutzen lassen?')
  expect(said.join('\n')).toContain('der 3 freigegebenen Lese-Tools')
  expect(said.join('\n')).toContain('Schreibende, zerstörerische und Tools mit Geheimnissen bleiben aus')
  await expect(page.getByTestId('bot-source-trust-auto-tickets')).toHaveClass(SELECTED)
  await expect(page.getByTestId('bot-source-refused-tickets')).toBeVisible()

  answer = true
  await page.getByTestId('bot-source-trust-full-tickets').click()
  await expect(page.getByTestId('bot-source-trust-full-tickets')).toHaveClass(SELECTED)
  await expect(page.getByTestId('bot-source-refused-tickets')).toHaveCount(0)
  await expect(rowT).toContainText('ohne Rückfrage')
  await expect(page.getByTestId('bot-source-trust-now-tickets')).toContainText('Hermes führt die freigegebenen Lese-Tools aus')
  // The tool list stays open and unchanged.
  await expect(page.getByTestId('bot-source-group-granted-tickets')).toContainText('search_issues')

  // "Mit Rückfrage" and back to automatic: no confirmation needed.
  const asked = said.length
  await page.getByTestId('bot-source-trust-untrusted-tickets').click()
  await expect(page.getByTestId('bot-source-refused-tickets')).toBeVisible()
  await page.getByTestId('bot-source-trust-auto-tickets').click()
  await expect(page.getByTestId('bot-source-trust-auto-tickets')).toHaveClass(SELECTED)
  expect(said.length).toBe(asked)

  // The list can still be closed and opened again.
  await page.getByTestId('bot-source-toggle-tickets').click()
  await expect(trust).toHaveCount(0)
  await page.getByTestId('bot-source-toggle-tickets').click()
  await expect(trust).toBeVisible()
})

test('trust: a source switched off shows no tier; granted again it shows one', async ({ page }) => {
  await open(page)
  page.on('dialog', (d) => void d.accept())
  await page.getByTestId('bot-source-open-tickets').click()
  await page.getByTestId('bot-source-trust-full-tickets').click()
  await expect(page.getByTestId('bot-source-trust-full-tickets')).toHaveClass(SELECTED)
  await page.getByTestId('bot-source-off-tickets').click()
  await expect(page.getByTestId('bot-source-tickets')).not.toContainText('Rückfrage')
  await page.getByTestId('bot-source-open-tickets').click()
  await expect(page.getByTestId('bot-source-tools-tickets')).toBeVisible()
  await expect(page.getByTestId('bot-source-trust-tickets')).toHaveCount(0)
  await page.getByTestId('bot-source-read-tickets').click()
  await page.getByTestId('bot-source-confirm-tickets').click()
  // The choice outlived off → on.
  await expect(page.getByTestId('bot-source-tickets')).toContainText('ohne Rückfrage')
})

test('trust: screenshots', async ({ browser, baseURL }, info) => {
  const dir = process.env.SHOTS_DIR
  test.skip(!dir, 'SHOTS_DIR not set')
  test.setTimeout(120_000)
  for (const scheme of ['light', 'dark'] as const) {
    for (const form of ['desktop', 'phone'] as const) {
      const ctx = await browser.newContext({ ...FORMS[form], locale: 'de-DE', timezoneId: 'Europe/Berlin', baseURL, colorScheme: scheme, reducedMotion: 'reduce', serviceWorkers: 'block' })
      const page = await ctx.newPage()
      await open(page)
      await page.getByTestId('bot-source-open-tickets').click()
      await page.getByTestId('bot-source-trust-tickets').scrollIntoViewIfNeeded()
      await page.getByTestId('bot-source-tickets').evaluate((el) => el.scrollIntoView({ block: 'start' }))
      await page.waitForTimeout(300)
      fs.mkdirSync(dir!, { recursive: true })
      await page.screenshot({ path: path.join(dir!, `${info.project.name}-${scheme}-${form}.png`) })
      await ctx.close()
    }
  }
})
