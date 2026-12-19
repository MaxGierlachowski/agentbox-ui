// The first-start onboarding (app/onboarding.tsx on the stage of components/onboarding/scene.ts) against the demo
// backend (/demo?onboarding=1&bot=1): every step on a phone and on a desktop, Mat's autonomy picked on the stage,
// the first task opens a new chat. With SHOTS_DIR set, each step writes $SHOTS_DIR/onboarding/<form>-<nn>-<step>.png.
import { expect, test, type Browser } from '@playwright/test'

const FORMS = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
} as const
const STEPS = ['welcome', 'how', 'mat', 'labels', 'notifications', 'ready']
const CTA = { welcome: "Los geht's", how: 'Fortfahren', mat: 'Mat einschalten', labels: 'Fortfahren', notifications: 'Fortfahren', ready: 'Aufgabe starten' } as Record<string, string>

async function open(browser: Browser, baseURL: string | undefined, form: keyof typeof FORMS) {
  const ctx = await browser.newContext({ ...FORMS[form], locale: 'de-DE', timezoneId: 'Europe/Berlin', baseURL, colorScheme: 'dark', reducedMotion: 'reduce', serviceWorkers: 'block' })
  const page = await ctx.newPage()
  await page.goto('/demo?onboarding=1&bot=1')
  return { ctx, page }
}

for (const form of ['desktop', 'phone'] as const) {
  test(`${form}: all steps, Mat's autonomy, the first task opens a new chat`, async ({ browser, baseURL }, info) => {
    test.skip(info.project.name !== 'chromium' && !!process.env.SHOTS_DIR, 'screenshots once')
    const { ctx, page } = await open(browser, baseURL, form)
    const shots = process.env.SHOTS_DIR
    for (const [n, step] of STEPS.entries()) {
      await expect(page.getByTestId(`onboarding-${step}`)).toBeVisible({ timeout: 20_000 })
      await expect(page.getByTestId('onb-next')).toHaveText(CTA[step])
      if (step === 'mat') {
        await expect(page.getByText('Erledigt Kleinigkeiten selbst, fragt bei Wichtigem.')).toBeVisible()
        await page.getByTestId('onb-autonomy-full').click()
        await expect(page.getByTestId('onb-autonomy-full')).toHaveAttribute('aria-checked', 'true')
        await expect(page.getByText('Handelt selbst und sagt dir danach Bescheid.')).toBeVisible()
      }
      if (shots) await page.screenshot({ path: `${shots}/onboarding/${form}-${String(n).padStart(2, '0')}-${step}.png` })
      await page.getByTestId('onb-next').click()
    }
    await expect(page.getByText('Plan unser Wochenende in Lissabon').filter({ visible: true }).first()).toBeVisible()
    // Once done, a reload does not show it again; Settings → About can.
    expect(await page.evaluate(() => localStorage.getItem('hk_onboarded'))).toBe('1')
    await ctx.close()
  })
}

test('skip ends it at once and goes to the board', async ({ browser, baseURL }) => {
  const { ctx, page } = await open(browser, baseURL, 'desktop')
  await expect(page.getByTestId('onboarding-welcome')).toBeVisible({ timeout: 20_000 })
  await page.getByTestId('onb-close').click()
  await expect(page.getByTestId('board-columns')).toBeVisible()
  await ctx.close()
})

test('without Mat: on to the labels step', async ({ browser, baseURL }) => {
  const { ctx, page } = await open(browser, baseURL, 'phone')
  for (const step of ['welcome', 'how']) {
    await expect(page.getByTestId(`onboarding-${step}`)).toBeVisible({ timeout: 20_000 })
    await page.getByTestId('onb-next').click()
  }
  await expect(page.getByTestId('onboarding-mat')).toBeVisible()
  await page.getByTestId('onb-skip').click()
  await expect(page.getByTestId('onboarding-labels')).toBeVisible()
  await ctx.close()
})

test('the stage plays its intro, holds, and moves on only on the CTA', async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'de-DE', baseURL, serviceWorkers: 'block' })
  const page = await ctx.newPage()
  await page.goto('/demo?onboarding=1&bot=1')
  await expect(page.getByTestId('onboarding-welcome')).toBeVisible({ timeout: 20_000 })
  await page.waitForTimeout(6500)
  await expect(page.getByTestId('onboarding-welcome')).toBeVisible()
  await expect(page.getByText('Denkt mit.')).toBeVisible()
  await page.getByTestId('onb-next').click()
  await expect(page.getByTestId('onboarding-how')).toBeVisible()
  await expect(page.getByText('was du brauchst.')).toBeVisible({ timeout: 5000 })
  await ctx.close()
})
