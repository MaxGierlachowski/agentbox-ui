// Settings → Usage: the subscription limits at the top (how much of each usage window is spent, when it resets),
// this month's cost and the amount at which the owner gets a notice. With SHOTS_DIR set the limits are also shot
// at desktop and phone width.
import { expect, test } from '@playwright/test'
import { startBackend } from './live-backend.mjs'

// A Tuesday morning in Berlin: the demo's 5-hour window resets at 12:00 today, the week on Friday at 17:00.
const TUESDAY = new Date('2027-01-05T09:30:00+01:00')

test('the subscription limits come first: percent used, reset in words, who uses it, warning near the limit', async ({ page }) => {
  await page.clock.install({ time: TUESDAY })
  await page.goto('/demo?settings=usage')
  const limits = page.getByTestId('usage-limits')
  await expect(limits).toContainText('Abo-Limits')
  // One Claude plan that the chats and the coding agents share, shown once.
  const main = page.getByTestId('usage-limit-anthropic:main')
  await expect(main).toContainText('Claude')
  await expect(main).toContainText('Max 5x')
  await expect(main).toContainText('Genutzt von Chats & Ace, Coding Agents (Paseo)')
  await expect(main).toContainText('5-Stunden-Limit')
  await expect(main).toContainText('50 % genutzt')
  await expect(main).toContainText('Wird heute um 12:00 zurückgesetzt')
  await expect(main).toContainText('Wochenlimit')
  await expect(main).toContainText('10 % genutzt')
  await expect(main).toContainText('Wird am Freitag um 17:00 zurückgesetzt')
  await expect(main).toContainText('Wochenlimit Fable')
  await expect(main.getByRole('progressbar', { name: '5-Stunden-Limit' })).toHaveAttribute('aria-valuenow', '50')
  // Near the limit: the figure is in the warning colour, not the muted one.
  const research = page.getByTestId('usage-limit-anthropic:research')
  await expect(research).toContainText('Claude (Research)')
  await expect(research).toContainText('Genutzt von Coding Agents (Paseo)')
  const near = research.getByText('92 % genutzt')
  await expect(near).toBeVisible()
  const calm = main.getByText('50 % genutzt')
  expect(await near.evaluate((el) => getComputedStyle(el).color)).not.toBe(await calm.evaluate((el) => getComputedStyle(el).color))
  // A reading that could not be renewed keeps its age; a login that cannot be read says why.
  await expect(page.getByTestId('usage-limit-openai-codex:0')).toContainText('Stand vor 25 min. Der Anbieter gibt den Stand gerade nicht heraus')
  await expect(page.getByTestId('usage-limit-anthropic:night')).toContainText('Die Anmeldung gilt nicht mehr')
  // The group stands above the token figures.
  const box = await limits.boundingBox()
  const month = await page.getByTestId('usage-month').boundingBox()
  expect(box!.y).toBeLessThan(month!.y)
  if (process.env.SHOTS_DIR) await limits.screenshot({ path: `${process.env.SHOTS_DIR}/usage-limits-desktop.png` })
})

test('on a phone the limits stack under each other', async ({ browser }, info) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, locale: 'de-DE', timezoneId: 'Europe/Berlin', baseURL: info.project.use.baseURL })
  const page = await ctx.newPage()
  await page.clock.install({ time: TUESDAY })
  await page.goto('/demo?settings=usage')
  const limits = page.getByTestId('usage-limits').filter({ visible: true }).first()
  await expect(limits).toContainText('Wird heute um 12:00 zurückgesetzt')
  const bar = limits.getByRole('progressbar', { name: '5-Stunden-Limit' }).first()
  expect((await bar.boundingBox())!.width).toBeGreaterThan(250)
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/usage-limits-phone.png`, fullPage: true })
  await ctx.close()
})

test('nothing connected, or a backend without the route: no limits group, the rest of the page as before', async ({ page }, info) => {
  const usage = { days: 30, ace: null, total: { tokens: 0, costUsd: 0, included: 0 }, groups: [], top: [] }
  let limits: unknown = { items: [], problems: [] }
  const server = {
    bootId: 'boot-1', build: null, heartbeatMs: 15000, title: 'x', streams: 0, sessionLoads: 0,
    route: (p: string, _q: URLSearchParams, json: (body: unknown) => void) => {
      if (p === '/api/usage') { json(usage); return true }
      if (p === '/api/usage/limits') { json(limits); return true }
      return false
    },
  }
  const backend = await startBackend(server, info.project.testDir)
  await page.addInitScript(() => localStorage.setItem('hermes-ui.target', JSON.stringify({ kind: 'http', baseUrl: location.origin, token: 'test-token' })))
  await page.goto(`${backend.origin}/settings?section=usage`)
  await expect(page.getByTestId('usage-empty')).toBeVisible()
  await expect(page.getByTestId('usage-limits')).toHaveCount(0)
  // A source that could not be read and has nothing older: one short line, not a broken page.
  limits = { items: [], problems: [{ source: 'paseo', label: 'Paseo', reason: 'unknown' }] }
  await page.reload()
  await expect(page.getByTestId('usage-limits')).toContainText('Coding Agents (Paseo)')
  await expect(page.getByTestId('usage-limits')).toContainText('Der Stand lässt sich gerade nicht abrufen')
  await expect(page.getByTestId('usage-empty')).toBeVisible()
  await backend.close()
})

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
