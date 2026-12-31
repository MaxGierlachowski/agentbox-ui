// A car's QR code on the phone (ADR 0057), in the demo: the screen names the car and the box, warns before the one tap,
// mints a code only on "Koppeln", and every failure has plain words and a way out. The demo's car is made up and the
// hand-over never leaves the app (lib/car-pairing.ts). With SHOTS_DIR set, phone screenshots go to
// $SHOTS_DIR/car-<state>-<scheme>.png (390×844).
import { expect, test, type Browser, type Page } from '@playwright/test'
import APP from '../version.json' with { type: 'json' }

declare const process: { env: Record<string, string | undefined> }

async function phone(browser: Browser, baseURL: string | undefined, colorScheme: 'light' | 'dark' = 'light') {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, locale: 'de-DE', timezoneId: 'Europe/Berlin', baseURL, colorScheme, reducedMotion: 'reduce', serviceWorkers: 'block' })
  return { ctx, page: await ctx.newPage() }
}

const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/car-${name}.png` })
}

test('the code opens the car screen naming car and box; "Koppeln" pairs it', async ({ browser, baseURL }) => {
  const { ctx, page } = await phone(browser, baseURL)
  await page.goto('/demo?car=1')
  const screen = page.getByTestId('car-screen')
  await expect(screen).toBeVisible()
  await expect(screen).toContainText('Polestar 4')
  await expect(page.getByTestId('car-box-demo')).toContainText('Demo-Agentbox')
  await expect(page.getByTestId('car-warning')).toContainText('Nur dein eigenes Auto')
  await expect(page.getByTestId('car-warning')).toContainText('in deinem Namen schreiben')
  await shot(page, 'choose-light')
  await page.getByTestId('car-pair').click()
  await expect(page.getByTestId('car-pair')).toContainText('Verbinde mit dem Auto')
  await shot(page, 'busy-light')
  const done = page.getByTestId('car-done')
  await expect(done).toBeVisible()
  await expect(done).toContainText('„Polestar 4“ ist jetzt mit Demo-Agentbox verbunden')
  await shot(page, 'done-light')
  // The code is spent: the screen does not offer the car again.
  await page.getByTestId('car-finish').click()
  await page.goto('/car')
  await expect(page.getByTestId('car-none')).toBeVisible()
  await ctx.close()
})

test('cancel drops the code: no pairing, back to the app', async ({ browser, baseURL }) => {
  const { ctx, page } = await phone(browser, baseURL)
  await page.goto('/demo?car=1')
  await page.getByTestId('car-cancel').click()
  await expect(page.getByTestId('car-screen')).toHaveCount(0)
  await page.goto('/car')
  await expect(page.getByTestId('car-none')).toBeVisible()
  await ctx.close()
})

test('a car that does not answer: plain words, try again or scan a new code', async ({ browser, baseURL }) => {
  const { ctx, page } = await phone(browser, baseURL)
  await page.goto('/demo?car=unreachable')
  await page.getByTestId('car-pair').click()
  await expect(page.getByTestId('car-screen')).toContainText('Das Auto antwortet nicht')
  await expect(page.getByTestId('car-pair')).toContainText('Noch einmal versuchen')
  await expect(page.getByTestId('car-rescan')).toBeVisible()
  await shot(page, 'unreachable-light')
  await ctx.close()
})

test('a car the box does not let in: only a new code helps', async ({ browser, baseURL }) => {
  const { ctx, page } = await phone(browser, baseURL, 'dark')
  await page.goto('/demo?car=refused')
  await page.getByTestId('car-pair').click()
  await expect(page.getByTestId('car-screen')).toContainText('Das Auto konnte sich bei Demo-Agentbox nicht anmelden')
  await expect(page.getByTestId('car-pair')).toHaveCount(0)
  await expect(page.getByTestId('car-rescan')).toBeVisible()
  await shot(page, 'refused-dark')
  await page.getByTestId('car-rescan').click()
  await expect(page).toHaveURL(/\/scan/)
  await ctx.close()
})

test('boxes that cannot mint a code here say why', async ({ browser, baseURL }) => {
  const { ctx, page } = await phone(browser, baseURL)
  await page.goto('/demo?car=1&devices=host')
  await page.getByTestId('car-pair').click()
  await expect(page.getByTestId('car-screen')).toContainText('nur an dem Rechner, auf dem sie läuft')
  await page.goto('/demo?car=1&devices=old')
  await page.getByTestId('car-pair').click()
  await expect(page.getByTestId('car-screen')).toContainText('zu alt, um ein Auto so zu koppeln')
  await ctx.close()
})

test('an agentbox (proxy mode) mints the code itself', async ({ browser, baseURL }) => {
  const { ctx, page } = await phone(browser, baseURL)
  await page.goto(`/demo?car=1&devices=proxy&backend=${APP.version}`)
  await page.getByTestId('car-pair').click()
  await expect(page.getByTestId('car-done')).toBeVisible()
  await ctx.close()
})
