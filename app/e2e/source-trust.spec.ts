// Settings → Ace → Datenquellen: Hermes' trust tier per granted source (ADR 0035 addendum), against the demo
// backend (/demo?bot=1). "Automatisch" is `full`. "tickets" is a grant from before that is still `untrusted`
// (no choice): the row says Ace's calls are refused, no choice is selected, and "Automatisch" plus the
// confirmation makes it `full`. "Mit Rückfrage" needs no confirmation; switching back to full asks again.
// Granting again ("Freigeben") and "Empfohlen" say that the read tools then run without asking.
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

test('trust: an old untrusted grant says its calls are refused; "Automatisch" with the confirmation makes it full', async ({ page }) => {
  await open(page)
  const rowT = page.getByTestId('bot-source-tickets')
  await expect(page.getByTestId('bot-source-refused-tickets')).toBeVisible()
  await expect(rowT).toContainText('Aces Aufrufe werden abgelehnt')
  // Not granted: no tier, no badge.
  await expect(page.getByTestId('bot-source-refused-database')).toHaveCount(0)

  await page.getByTestId('bot-source-open-tickets').click()
  const trust = page.getByTestId('bot-source-trust-tickets')
  await expect(trust).toContainText('Automatisch (Ohne Rückfrage)')
  await expect(page.getByTestId('bot-source-trust-now-tickets')).toContainText('aus einer älteren Freigabe')
  await expect(page.getByTestId('bot-source-trust-now-tickets')).toContainText('Aufrufe werden abgelehnt')
  // Nothing selected: "Automatisch" would claim a tier the source does not have.
  for (const id of ['auto', 'full', 'untrusted']) await expect(page.getByTestId(`bot-source-trust-${id}-tickets`)).not.toHaveClass(SELECTED)

  // "Automatisch": the confirmation says what it means. Cancel keeps everything.
  const said: string[] = []
  let answer = false
  page.on('dialog', (d) => { said.push(d.message()); void (answer ? d.accept() : d.dismiss()) })
  await page.getByTestId('bot-source-trust-auto-tickets').click()
  await expect.poll(() => said.join('\n')).toContain('tickets ohne Rückfrage nutzen lassen?')
  expect(said.join('\n')).toContain('der 3 freigegebenen Lese-Tools')
  expect(said.join('\n')).toContain('Schreibende, zerstörerische und Tools mit Geheimnissen bleiben aus')
  await expect(page.getByTestId('bot-source-refused-tickets')).toBeVisible()
  await expect(page.getByTestId('bot-source-trust-auto-tickets')).not.toHaveClass(SELECTED)

  answer = true
  await page.getByTestId('bot-source-trust-auto-tickets').click()
  await expect(page.getByTestId('bot-source-trust-auto-tickets')).toHaveClass(SELECTED)
  await expect(page.getByTestId('bot-source-refused-tickets')).toHaveCount(0)
  await expect(rowT).toContainText('Nur lesen: 3 Tools · ohne Rückfrage')
  await expect(page.getByTestId('bot-source-trust-now-tickets')).toContainText('Agentbox führt die freigegebenen Lese-Tools aus')
  // The tool list stays open and unchanged.
  await expect(page.getByTestId('bot-source-group-granted-tickets')).toContainText('search_issues')

  // "Mit Rückfrage": no confirmation; refused again. "Automatisch" after it asks again and gives full.
  let asked = said.length
  await page.getByTestId('bot-source-trust-untrusted-tickets').click()
  await expect(page.getByTestId('bot-source-trust-untrusted-tickets')).toHaveClass(SELECTED)
  await expect(page.getByTestId('bot-source-refused-tickets')).toBeVisible()
  expect(said.length).toBe(asked)
  await page.getByTestId('bot-source-trust-auto-tickets').click()
  await expect(page.getByTestId('bot-source-trust-auto-tickets')).toHaveClass(SELECTED)
  await expect(page.getByTestId('bot-source-refused-tickets')).toHaveCount(0)
  expect(said.length).toBe(asked + 1)
  // Full to full ("Ohne Rückfrage" while automatic is already full): no confirmation.
  asked = said.length
  await page.getByTestId('bot-source-trust-full-tickets').click()
  await expect(page.getByTestId('bot-source-trust-full-tickets')).toHaveClass(SELECTED)
  expect(said.length).toBe(asked)

  // The list can still be closed and opened again.
  await page.getByTestId('bot-source-toggle-tickets').click()
  await expect(trust).toHaveCount(0)
  await page.getByTestId('bot-source-toggle-tickets').click()
  await expect(trust).toBeVisible()
})

test('trust: granting again says the tools run without asking and makes an old grant full; a chosen "Mit Rückfrage" holds', async ({ page }) => {
  await open(page)
  page.on('dialog', (d) => void d.accept())
  // Off and on again: the grant confirmation says what the tier will be.
  await page.getByTestId('bot-source-off-tickets').click()
  await expect(page.getByTestId('bot-source-tickets')).not.toContainText('Rückfrage')
  await page.getByTestId('bot-source-open-tickets').click()
  await expect(page.getByTestId('bot-source-tools-tickets')).toBeVisible()
  await expect(page.getByTestId('bot-source-trust-tickets')).toHaveCount(0)
  await page.getByTestId('bot-source-read-tickets').click()
  await expect(page.getByTestId('bot-source-confirm-trust-tickets')).toContainText('Die freigegebenen Lese-Tools laufen dann ohne Rückfrage.')
  await page.getByTestId('bot-source-confirm-tickets').click()
  await expect(page.getByTestId('bot-source-review-tickets')).toHaveCount(0)
  await expect(page.getByTestId('bot-source-tickets')).toContainText('Nur lesen: 3 Tools · ohne Rückfrage')
  await expect(page.getByTestId('bot-source-refused-tickets')).toHaveCount(0)
  // The user's "Mit Rückfrage" outlives off → on, and the confirmation says so.
  await page.getByTestId('bot-source-open-tickets').click()
  await page.getByTestId('bot-source-trust-untrusted-tickets').click()
  await expect(page.getByTestId('bot-source-refused-tickets')).toBeVisible()
  await page.getByTestId('bot-source-off-tickets').click()
  await page.getByTestId('bot-source-read-tickets').click()
  await expect(page.getByTestId('bot-source-confirm-trust-tickets')).toContainText('Du hast „Mit Rückfrage“ gewählt')
  await page.getByTestId('bot-source-confirm-tickets').click()
  await expect(page.getByTestId('bot-source-refused-tickets')).toBeVisible()
})

test('trust: "Empfohlen" says the read tools then run without asking, and makes the old grant full', async ({ page }) => {
  await open(page)
  const said: string[] = []
  page.on('dialog', (d) => { said.push(d.message()); void d.accept() })
  await expect(page.getByTestId('bot-source-refused-tickets')).toBeVisible()
  await page.getByTestId('bot-sources-recommended-apply').click()
  await expect.poll(() => said.join('\n')).toContain('Die freigegebenen Lese-Tools laufen dann ohne Rückfrage.')
  await expect(page.getByTestId('bot-source-refused-tickets')).toHaveCount(0)
  await expect(page.getByTestId('bot-source-tickets')).toContainText('Nur lesen: 3 Tools · ohne Rückfrage')
  await expect(page.getByTestId('bot-source-database')).toContainText('Nur lesen: 2 Tools · ohne Rückfrage')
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
