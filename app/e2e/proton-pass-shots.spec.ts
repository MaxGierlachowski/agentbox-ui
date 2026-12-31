// Screenshots of Settings → Plugins → Proton Pass in demo mode: connected (`?proton-pass=on`) and not yet
// connected (`?proton-pass=setup`), desktop (1440×900) and phone (390×844), light. Only with SHOTS_DIR set:
// it writes $SHOTS_DIR/<project>-<form>-<connected|not-connected>-<1..4>.png, scrolled down screen by screen,
// and the activity log section as <project>-<form>-activity-<1..2>.png.
import { expect, test, type Browser } from '@playwright/test'

const FIXED = new Date('2026-12-01T10:00:00+01:00')
const FORMS = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
} as const

async function context(browser: Browser, baseURL: string | undefined, form: keyof typeof FORMS) {
  const ctx = await browser.newContext({ ...FORMS[form], colorScheme: 'light', baseURL, locale: 'de-DE', timezoneId: 'Europe/Berlin', reducedMotion: 'reduce' })
  const page = await ctx.newPage()
  await page.clock.setFixedTime(FIXED)
  return { ctx, page }
}

for (const form of Object.keys(FORMS) as (keyof typeof FORMS)[]) {
  test(`${form}: Proton Pass settings, connected and not connected`, async ({ browser }, info) => {
    test.skip(!process.env.SHOTS_DIR, 'only with SHOTS_DIR')
    test.setTimeout(120_000)
    const { ctx, page } = await context(browser, info.project.use.baseURL, form)
    for (const [variant, name] of [['on', 'connected'], ['setup', 'not-connected']] as const) {
      await page.goto(`/demo?settings=plugins/proton-pass&proton-pass=${variant}`)
      await expect(page.getByTestId('plugin-settings-page').filter({ visible: true }).first()).toBeVisible()
      await expect(page.getByTestId('plugin-checks').filter({ visible: true }).first()).toBeVisible()
      // The page scrolls inside its own pane: one shot per screen height, down to the activity log.
      const box = (await page.getByTestId('plugin-settings-page').filter({ visible: true }).first().boundingBox())!
      await page.mouse.move(box.x + box.width / 2, Math.min(box.y + 200, FORMS[form].viewport.height - 100))
      for (let i = 1; i <= 4; i++) {
        await page.waitForTimeout(500)
        await page.screenshot({ path: `${process.env.SHOTS_DIR}/${info.project.name}-${form}-${name}-${i}.png` })
        await page.mouse.wheel(0, FORMS[form].viewport.height - 160)
      }
    }
    // The activity log: its own settings section (Womit Ace arbeitet → Proton Pass), only while connected.
    await page.goto('/demo?proton-pass=on')
    const tap = (l: ReturnType<typeof page.locator>) => (form === 'phone' ? l.tap() : l.click())
    await tap(page.getByTestId('header-settings').filter({ visible: true }).first())
    await tap(page.locator('[data-testid^="settings-nav-ext:proton-pass"]').filter({ visible: true }).first())
    await expect(page.getByText('Northwind Billing').filter({ visible: true }).first()).toBeVisible()
    await page.mouse.move(10, FORMS[form].viewport.height - 10)
    for (let i = 1; i <= 2; i++) {
      await page.waitForTimeout(500)
      await page.screenshot({ path: `${process.env.SHOTS_DIR}/${info.project.name}-${form}-activity-${i}.png` })
      await page.mouse.wheel(0, FORMS[form].viewport.height - 160)
    }
    await ctx.close()
  })
}
