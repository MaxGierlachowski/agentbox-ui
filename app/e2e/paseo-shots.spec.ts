// Screenshots of the Paseo plugin off and on (demo mode): the board's agent chips, the agents pane,
// Settings → Plugins (the row, the consent dialog, its settings page), the inbox filter and Skills & MCPs,
// desktop (1440×900) and phone (390×844), light and dark. Only with SHOTS_DIR set: it writes
// $SHOTS_DIR/<project>-<scheme>-<form>-<screen>-<off|on>.png.
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test'

const FIXED = new Date('2026-12-01T10:00:00+01:00')
const SITE = 'Landingpage-Build reparieren und deployen'
const SCHEMES = ['light', 'dark'] as const
const FORMS = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
} as const

async function context(browser: Browser, baseURL: string | undefined, scheme: (typeof SCHEMES)[number], form: keyof typeof FORMS) {
  const ctx = await browser.newContext({ ...FORMS[form], colorScheme: scheme, baseURL, locale: 'de-DE', timezoneId: 'Europe/Berlin', reducedMotion: 'reduce' })
  const page = await ctx.newPage()
  await page.clock.setFixedTime(FIXED)
  return { ctx, page }
}
const visible = (page: Page, testID: string) => page.getByTestId(testID).filter({ visible: true }).first()

for (const scheme of SCHEMES) {
  for (const form of Object.keys(FORMS) as (keyof typeof FORMS)[]) {
    test(`${scheme} ${form}: Paseo plugin off and on`, async ({ browser }, info) => {
      test.skip(!process.env.SHOTS_DIR, 'only with SHOTS_DIR')
      test.setTimeout(120_000)
      const { ctx, page } = await context(browser, info.project.use.baseURL, scheme, form)
      const tap = (l: Locator) => (form === 'phone' ? l.tap() : l.click())
      const shot = async (name: string) => {
        if (form === 'desktop') await page.mouse.move(0, 0)
        await page.waitForTimeout(400)
        await page.screenshot({ path: `${process.env.SHOTS_DIR}/${info.project.name}-${scheme}-${form}-${name}.png` })
      }

      for (const on of [false, true]) {
        const q = on ? '&paseo=on' : ''
        const state = on ? 'on' : 'off'
        await page.goto(`/demo?tab=board${q}`)
        await expect(page.getByText(SITE).filter({ visible: true }).first()).toBeVisible()
        await expect(visible(page, 'agent-chip-hermes')).toBeVisible()
        if (on) await expect(visible(page, 'agent-chip-paseo')).toBeVisible()
        await shot(`board-${state}`)

        if (on) {
          await tap(page.getByText(SITE).filter({ visible: true }).first())
          await tap(page.getByRole('button', { name: 'Agents' }).filter({ visible: true }).first())
          await expect(page.getByText('Lighthouse check').filter({ visible: true }).last()).toBeVisible()
          await shot('agents-pane-on')
          await tap(page.getByText('Fix Astro build').filter({ visible: true }).last())
          await expect(page.getByText('Der Adapter ist installiert, der Build läuft wieder.')).toBeVisible()
          await shot('agent-timeline-on')
        }

        await page.goto(`/demo?tab=inbox${q}`)
        await expect(page.getByText('Alle Quellen').filter({ visible: true })).toBeVisible()
        if (on) await expect(page.getByText('Paseo-Freigabe').filter({ visible: true })).toBeVisible()
        await shot(`inbox-${state}`)

        await page.goto(`/demo?tab=library${q}`)
        await expect(visible(page, 'library-card')).toBeVisible()
        await shot(`library-${state}`)

        await page.goto(`/demo?settings=plugins${q}`)
        await expect(visible(page, 'plugin-row-paseo')).toBeVisible()
        await shot(`settings-plugins-${state}`)
        if (!on) {
          await tap(visible(page, 'plugin-toggle-paseo'))
          await expect(page.getByTestId('plugin-confirm')).toBeVisible()
          await shot('consent-dialog')
          await tap(page.getByTestId('plugin-confirm-cancel'))
        }

        await page.goto(`/demo?settings=plugins/paseo${q}`)
        await expect(visible(page, 'plugin-settings-page')).toBeVisible()
        if (on) await expect(visible(page, 'plugin-checks')).toBeVisible()
        await shot(`plugin-settings-${state}`)

        await page.goto(`/demo?settings=notifications${q}`)
        await page.waitForTimeout(300)
        await shot(`settings-notifications-${state}`)
      }
      await ctx.close()
    })
  }
}
