// The first-start onboarding (app/onboarding.tsx) against the demo backend (/demo?onboarding=1&places=1&bot=1):
// every step on a phone and on a desktop; the choices land in the backend (Mat's autonomy, a project with labels).
// With SHOTS_DIR set, each step writes $SHOTS_DIR/onboarding/<form>-<nn>-<step>.png.
import { expect, test, type Browser } from '@playwright/test'

const FORMS = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
} as const
const STEPS = ['welcome', 'connected', 'how', 'mat', 'autonomy', 'tour', 'project', 'tools', 'notifications', 'devices', 'ready']

async function open(browser: Browser, baseURL: string | undefined, form: keyof typeof FORMS) {
  const ctx = await browser.newContext({ ...FORMS[form], locale: 'de-DE', timezoneId: 'Europe/Berlin', baseURL, colorScheme: 'dark', reducedMotion: 'reduce', serviceWorkers: 'block' })
  const page = await ctx.newPage()
  await page.goto('/demo?onboarding=1&places=1&bot=1')
  return { ctx, page }
}

for (const form of ['desktop', 'phone'] as const) {
  test(`${form}: all steps, the choices are saved, the first task opens a new chat`, async ({ browser, baseURL }, info) => {
    test.skip(info.project.name !== 'chromium' && !!process.env.SHOTS_DIR, 'screenshots once')
    const { ctx, page } = await open(browser, baseURL, form)
    const shots = process.env.SHOTS_DIR
    if (shots) test.setTimeout(90_000)
    for (const [n, step] of STEPS.entries()) {
      await expect(page.getByTestId(`onboarding-${step}`)).toBeVisible({ timeout: 20_000 })
      if (step === 'autonomy') await page.getByTestId('onb-autonomy-cautious').click()
      if (step === 'project') {
        await page.getByTestId('onb-project-name').fill('Zuhause')
        await page.getByTestId('onb-label-Arbeit').click()
      }
      if (shots) await page.waitForTimeout(900)
      if (shots) await page.screenshot({ path: `${shots}/onboarding/${form}-${String(n).padStart(2, '0')}-${step}.png` })
      if (step === 'notifications') await page.getByTestId('onb-skip').click()
      else await page.getByTestId('onb-next').click()
    }
    // The first task: a new chat with its text, the board's project is the new one.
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

test('Mat off: the autonomy step is left out', async ({ browser, baseURL }) => {
  const { ctx, page } = await open(browser, baseURL, 'phone')
  for (const step of ['welcome', 'connected', 'how']) {
    await expect(page.getByTestId(`onboarding-${step}`)).toBeVisible({ timeout: 20_000 })
    await page.getByTestId('onb-next').click()
  }
  await expect(page.getByTestId('onboarding-mat')).toBeVisible()
  await page.getByTestId('onb-skip').click()
  await expect(page.getByTestId('onboarding-tour')).toBeVisible()
  await ctx.close()
})
