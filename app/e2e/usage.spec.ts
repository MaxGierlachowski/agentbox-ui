// Settings → Usage: this month's cost and the amount at which the owner gets a notice.
import { expect, test } from '@playwright/test'
import { startBackend } from './live-backend.mjs'

test('the owner sets the monthly amount for a notice', async ({ page }) => {
  await page.goto('/demo?settings=usage')
  const month = page.getByTestId('usage-month')
  await expect(month).toContainText('$14.60')
  const limit = page.getByTestId('usage-limit')
  await expect(limit).toHaveValue('25')
  await limit.fill('0')
  await limit.press('Enter')
  await expect(month).toContainText('Bitte einen Betrag über 0 eingeben.')
  await limit.fill('12,50')
  const saved = page.waitForFunction(() => !document.body.textContent?.includes('Bitte einen Betrag'))
  await limit.press('Enter')
  await saved
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/usage-limit.png` })
})

test('what a plan covers says so with its worth, and the figures say where the prices are from', async ({ page }) => {
  await page.goto('/demo?settings=usage')
  const usage = page.getByTestId('settings-section-usage')
  await expect(usage).toContainText('Im Abo enthalten')
  await expect(usage).toContainText('wäre etwa $6.20')
  await expect(usage).toContainText(/Nach den Listenpreisen von models\.dev, Stand \d+\. \S+ 20\d\d/)
})

test('opened by a link, it waits for the backend', async ({ page }, info) => {
  const usage = { days: 30, ace: null, total: { tokens: 0, costUsd: 0, included: 0 }, groups: [], top: [] }
  const server = {
    bootId: 'boot-1', build: null, heartbeatMs: 15000, title: 'x', streams: 0, sessionLoads: 0,
    route: (p: string, _q: URLSearchParams, json: (body: unknown) => void) => { if (p !== '/api/usage') return false; json(usage); return true },
  }
  const backend = await startBackend(server, info.project.testDir)
  await page.addInitScript(() => localStorage.setItem('hermes-ui.target', JSON.stringify({ kind: 'http', baseUrl: location.origin, token: 'test-token' })))
  await page.goto(`${backend.origin}/settings?section=usage`)
  await expect(page.getByTestId('usage-empty')).toBeVisible()
  await backend.close()
})
