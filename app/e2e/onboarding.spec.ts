// The first-start onboarding (app/onboarding.tsx on the stage of shared/ace/scene.ts) against the demo
// backend (/demo?onboarding=1&bot=1): every step on a phone and on a desktop, Ace's autonomy picked on the stage,
// the tab tour on the board (components/Tour.tsx), then the first task opens a new chat. With SHOTS_DIR set, each step writes $SHOTS_DIR/onboarding/<form>-<nn>-<step>.png.
import { expect, test, type Browser } from '@playwright/test'

const FORMS = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
} as const
const STEPS = ['welcome', 'how', 'ace', 'labels', 'notifications', 'ready']
const CTA = { welcome: "Los geht's", how: 'Fortfahren', ace: 'Ace einschalten', labels: 'Fortfahren', notifications: 'Fortfahren', ready: 'Aufgabe starten' } as Record<string, string>

async function open(browser: Browser, baseURL: string | undefined, form: keyof typeof FORMS) {
  const ctx = await browser.newContext({ ...FORMS[form], locale: 'de-DE', timezoneId: 'Europe/Berlin', baseURL, colorScheme: 'dark', reducedMotion: 'reduce', serviceWorkers: 'block' })
  const page = await ctx.newPage()
  await page.goto('/demo?onboarding=1&bot=1')
  return { ctx, page }
}

for (const form of ['desktop', 'phone'] as const) {
  test(`${form}: all steps, Ace's autonomy, the first task opens a new chat`, async ({ browser, baseURL }, info) => {
    test.skip(info.project.name !== 'chromium' && !!process.env.SHOTS_DIR, 'screenshots once')
    const { ctx, page } = await open(browser, baseURL, form)
    const shots = process.env.SHOTS_DIR
    for (const [n, step] of STEPS.entries()) {
      await expect(page.getByTestId(`onboarding-${step}`)).toBeVisible({ timeout: 20_000 })
      await expect(page.getByTestId('onb-next')).toHaveText(CTA[step])
      if (step === 'ace') {
        await expect(page.getByText('Erledigt Kleinigkeiten selbst, fragt bei Wichtigem.')).toBeVisible()
        await page.getByTestId('onb-autonomy-full').click()
        await expect(page.getByTestId('onb-autonomy-full')).toHaveAttribute('aria-checked', 'true')
        await expect(page.getByText('Handelt selbst und sagt dir danach Bescheid.')).toBeVisible()
      }
      if (shots) await page.screenshot({ path: `${shots}/onboarding/${form}-${String(n).padStart(2, '0')}-${step}.png` })
      await page.getByTestId('onb-next').click()
    }
    // The tab tour runs on the board first: forward, back, forward to the end; then the first task opens.
    const total = 6 // this demo has neither projects nor setup cards
    for (let n = 1; n <= total; n++) {
      await expect(page.getByTestId(`tour-step-${n}`)).toBeVisible({ timeout: 10_000 })
      await expect(page.getByText(`Tour · ${n} von ${total}`, { exact: true })).toBeVisible()
      if (shots) await page.screenshot({ path: `${shots}/onboarding/${form}-tour-${n}.png` })
      if (n === 2) {
        await page.getByTestId('tour-back').click()
        await expect(page.getByTestId('tour-step-1')).toBeVisible()
        await page.getByTestId('tour-next').click()
        await expect(page.getByTestId('tour-step-2')).toBeVisible()
      }
      await expect(page.getByTestId('tour-next')).toHaveText(n === total ? 'Aufgabe starten' : 'Weiter')
      await page.getByTestId('tour-next').click()
    }
    await expect(page.getByTestId('tour')).toHaveCount(0)
    await expect(page.getByText('Plan unser Wochenende in Lissabon').filter({ visible: true }).first()).toBeVisible()
    expect(await page.evaluate(() => localStorage.getItem('hk_tour'))).toBeNull()
    // Once done, a reload does not show it again; Settings → About can.
    expect(await page.evaluate(() => localStorage.getItem('hk_onboarded'))).toBe('1')
    await ctx.close()
  })
}

test('somebody who only watches is not asked for a first task', async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ ...FORMS.phone, locale: 'de-DE', baseURL, colorScheme: 'dark', reducedMotion: 'reduce', serviceWorkers: 'block' })
  const page = await ctx.newPage()
  await page.goto('/demo?onboarding=1&backend=99.0.0&team=1&as=viewer')
  for (const step of STEPS.slice(0, -1)) {
    await expect(page.getByTestId(`onboarding-${step}`)).toBeVisible({ timeout: 20_000 })
    await page.getByTestId('onb-next').click()
  }
  await expect(page.getByTestId('tour-step-1')).toBeVisible({ timeout: 10_000 })
  await ctx.close()
})

test('skip ends it at once and goes to the board, without the tour', async ({ browser, baseURL }) => {
  const { ctx, page } = await open(browser, baseURL, 'desktop')
  await expect(page.getByTestId('onboarding-welcome')).toBeVisible({ timeout: 20_000 })
  await page.getByTestId('onb-close').click()
  await expect(page.getByTestId('board-columns')).toBeVisible()
  await page.waitForTimeout(500)
  await expect(page.getByTestId('tour')).toHaveCount(0)
  await ctx.close()
})

for (const form of ['desktop', 'phone'] as const) {
  test(`${form}: the tour rings the real tabs, taps outside do nothing, skip ends it for good`, async ({ browser, baseURL }) => {
    const ctx = await browser.newContext({ ...FORMS[form], locale: 'de-DE', baseURL, colorScheme: 'dark', reducedMotion: 'reduce', serviceWorkers: 'block' })
    const page = await ctx.newPage()
    await page.goto('/demo?tour=1')
    const tabs = ['tab-board', 'tab-chat', 'tab-inbox', 'tab-library', 'header-settings']
    for (const [i, id] of tabs.entries()) {
      await expect(page.getByTestId(`tour-step-${i + 1}`)).toBeVisible({ timeout: 20_000 })
      // The coach mark's arrow side faces its target: under the header, above a bottom tab. It settles there once measured.
      await expect(async () => {
        const tab = (await page.locator(`[data-testid^="${id}"]`).first().boundingBox())!
        const mark = (await page.getByTestId(`tour-step-${i + 1}`).boundingBox())!
        if (tab.y > 400) expect(mark.y + mark.height).toBeLessThan(tab.y)
        else expect(mark.y).toBeGreaterThan(tab.y + tab.height)
      }).toPass({ timeout: 5_000 })
      if (i < tabs.length - 1) await page.getByTestId('tour-next').click()
    }
    // A tap on the dimmed board neither closes the tour nor reaches the tab under it.
    await page.mouse.click(form === 'phone' ? 200 : 700, form === 'phone' ? 300 : 500)
    await expect(page.getByTestId('tour-step-5')).toBeVisible()
    await page.getByTestId('tour-back').click()
    await expect(page.getByTestId('tour-step-4')).toBeVisible()
    for (let i = 0; i < 3; i++) await page.getByTestId('tour-back').click()
    await page.getByTestId('tour-skip').click()
    await expect(page.getByTestId('tour')).toHaveCount(0)
    expect(await page.evaluate(() => localStorage.getItem('hk_tour'))).toBeNull()
    await ctx.close()
  })
}

test('the fifth step points at Settings; Esc skips', async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ ...FORMS.desktop, locale: 'de-DE', baseURL, colorScheme: 'dark', reducedMotion: 'reduce', serviceWorkers: 'block' })
  const page = await ctx.newPage()
  await page.goto('/demo?tour=1')
  await expect(page.getByTestId('tour-step-1')).toBeVisible({ timeout: 20_000 })
  for (let i = 0; i < 4; i++) await page.getByTestId('tour-next').click()
  await expect(page.getByTestId('tour-step-5')).toBeVisible()
  const gear = (await page.getByTestId('header-settings').boundingBox())!
  // The coach mark moves there a frame or more after the step changed: it measures its target first.
  await expect(async () => {
    const mark = (await page.getByTestId('tour-step-5').boundingBox())!
    expect(mark.x + mark.width).toBeGreaterThan(gear.x)
    expect(mark.x + mark.width).toBeLessThanOrEqual(1440 - 16 + 0.5)
  }).toPass({ timeout: 5_000 })
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('tour')).toHaveCount(0)
  await ctx.close()
})

test('without Ace: on to the labels step', async ({ browser, baseURL }) => {
  const { ctx, page } = await open(browser, baseURL, 'phone')
  for (const step of ['welcome', 'how']) {
    await expect(page.getByTestId(`onboarding-${step}`)).toBeVisible({ timeout: 20_000 })
    await page.getByTestId('onb-next').click()
  }
  await expect(page.getByTestId('onboarding-ace')).toBeVisible()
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

for (const [width, height] of [[1440, 900], [390, 844], [820, 1180]]) {
  test(`${width}x${height}: skip and the button lie free, no text runs into them`, async ({ browser, baseURL }) => {
    const ctx = await browser.newContext({ viewport: { width, height }, locale: 'de-DE', baseURL, reducedMotion: 'reduce', serviceWorkers: 'block' })
    const page = await ctx.newPage()
    await page.goto('/demo?onboarding=1&bot=1')
    for (const step of STEPS) {
      await expect(page.getByTestId(`onboarding-${step}`)).toBeVisible({ timeout: 20_000 })
      await expect(page.getByTestId('onb-next')).toHaveText(CTA[step])
      // A trial click fails when something else lies on top.
      await page.getByTestId('onb-close').click({ trial: true })
      await page.getByTestId('onb-next').click({ trial: true })
      const button = (await page.getByTestId('onb-next').boundingBox())!
      for (const text of await page.locator('.sc .ln, .sc .sub').filter({ visible: true }).all()) {
        const box = (await text.boundingBox())!
        expect(box.y + box.height).toBeLessThanOrEqual(button.y)
      }
      if (step !== 'ready') await page.getByTestId('onb-next').click()
    }
    await page.getByTestId('onb-close').click()
    await expect(page.getByTestId('onboarding-ready')).toHaveCount(0)
    await ctx.close()
  })
}

for (const colorScheme of ['dark', 'light'] as const) {
  test(`${colorScheme}: while the app waits for the Agentbox, Ace's sphere turns`, async ({ browser, baseURL }) => {
    for (const form of ['desktop', 'phone'] as const) {
      const ctx = await browser.newContext({ ...FORMS[form], locale: 'de-DE', baseURL, colorScheme, serviceWorkers: 'block' })
      const page = await ctx.newPage()
      const target = JSON.stringify({ kind: 'http', baseUrl: `${baseURL}/box`, token: 'x' })
      await page.addInitScript((t) => { localStorage.setItem('hk_onboarded', '1'); localStorage.setItem('hermes-ui.target', t) }, target)
      await page.route('**/box/**', () => {}) // no answer yet
      await page.goto('/')
      await expect(page.getByText('Verbinde mit deiner Agentbox …')).toBeVisible({ timeout: 20_000 })
      const picture = () => page.getByTestId('ace-sphere').evaluate((c) => (c as HTMLCanvasElement).toDataURL())
      const first = await picture()
      await expect.poll(async () => (await picture()) !== first).toBe(true)
      if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/onboarding/waiting-${form}-${colorScheme}.png` })
      await ctx.close()
    }
  })
}
