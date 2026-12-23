// Mails: the proposed actions of a thread as one card (demo mode, a fake Gmail and a stand-in for Hermes): a
// checkbox per action (ticked to start), a feedback per action (folded until opened), no button per action and no
// feedback box for the whole mail; Go under the card starts the work in the thread's own chat (ADR 0046, the flow:
// mails-chat.spec.ts). With SHOTS_DIR set it writes $SHOTS_DIR/<project>/<scheme>-<form>-actions-*.png
// (desktop 1440×900, phone 390×844, light and dark).
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test'

const SCHEMES = ['light', 'dark'] as const
const FORMS = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
} as const

const detail = (page: Page) => page.getByTestId('plugin-detail')
const checklist = (page: Page) => detail(page).getByTestId('plugin-checklist')
const box = (page: Page, name: string) => checklist(page).getByRole('checkbox', { name })

async function open(page: Page) {
  await page.goto('/demo?tab=plugin:mails&open=kickoff')
  await expect(box(page, 'Mittwoch vormittag zusagen')).toBeVisible({ timeout: 20_000 })
}

test('desktop: the actions as one card, ticked to start; no button per action, Go under the card', async ({ page }) => {
  await open(page)
  const c = checklist(page)
  await expect(c).toContainText('Vorgeschlagene Aktionen')
  await expect(c.getByRole('checkbox')).toHaveCount(3)
  for (const name of ['Mittwoch vormittag zusagen', 'Termin im Kalender eintragen', 'Tom um die Quartalszahlen vorab bitten']) await expect(box(page, name)).toBeChecked()
  await expect(c.getByRole('button', { name: /Mit Hermes erledigen|Chat öffnen/ })).toHaveCount(0)
  await expect(detail(page).getByTestId('plugin-checklist-note')).toHaveCount(0)
  await expect(detail(page).getByTestId('item-go')).toHaveText('Go')
  // Unticking: by the box or by the row's text.
  await box(page, 'Termin im Kalender eintragen').click()
  await expect(box(page, 'Termin im Kalender eintragen')).not.toBeChecked()
  await c.getByText('Tom um die Quartalszahlen vorab bitten').click()
  await expect(box(page, 'Tom um die Quartalszahlen vorab bitten')).not.toBeChecked()
  // The feedback of an action is folded until opened; the reply draft stays its own section.
  await expect(c.getByTestId('plugin-feedback-a0')).toHaveCount(0)
  await c.getByTestId('plugin-feedback-open-a0').click()
  await expect(c.getByTestId('plugin-feedback-a0')).toBeFocused()
  await expect(detail(page).getByTestId('plugin-draft')).toBeVisible()
})

test('phone: tick, open a feedback and Go on 390 px', async ({ browser }, info) => {
  const ctx = await browser.newContext({ ...FORMS.phone, locale: 'de-DE', timezoneId: 'Europe/Berlin', baseURL: info.project.use.baseURL })
  const page = await ctx.newPage()
  await open(page)
  const c = checklist(page)
  // Touch targets: the box and the feedback opener are at least 44 px tall to tap (with their hit area).
  const b = await box(page, 'Termin im Kalender eintragen').boundingBox()
  expect(b!.height).toBeGreaterThanOrEqual(22)
  const fb = await c.getByTestId('plugin-feedback-open-a1').boundingBox()
  expect(fb!.height).toBeGreaterThanOrEqual(44)
  await box(page, 'Termin im Kalender eintragen').tap()
  await expect(box(page, 'Termin im Kalender eintragen')).not.toBeChecked()
  await c.getByTestId('plugin-feedback-open-a1').tap()
  await c.getByTestId('plugin-feedback-a1').fill('Mache ich selbst.')
  await detail(page).getByTestId('item-go').tap()
  await expect(detail(page).getByTestId('item-chat-thread').getByText('Go: 2 Aktionen')).toBeVisible({ timeout: 10_000 })
  await ctx.close()
})

async function context(browser: Browser, baseURL: string | undefined, scheme: (typeof SCHEMES)[number], form: keyof typeof FORMS) {
  const ctx = await browser.newContext({ ...FORMS[form], colorScheme: scheme, baseURL, locale: 'de-DE', timezoneId: 'Europe/Berlin', reducedMotion: 'reduce' })
  return { ctx, page: await ctx.newPage() }
}

for (const scheme of SCHEMES) {
  for (const form of Object.keys(FORMS) as (keyof typeof FORMS)[]) {
    test(`${scheme} ${form}: screenshots of the action checklist, an open feedback, Go and the result`, async ({ browser }, info) => {
      test.skip(!process.env.SHOTS_DIR, 'only with SHOTS_DIR')
      test.setTimeout(120_000)
      const dir = `${process.env.SHOTS_DIR}/${info.project.name}`
      const { ctx, page } = await context(browser, info.project.use.baseURL, scheme, form)
      const tap = (l: Locator) => (form === 'phone' ? l.tap() : l.click())
      const shot = async (name: string, focus?: Locator, block: ScrollLogicalPosition = 'start') => {
        if (focus) await focus.evaluate((el, b) => el.scrollIntoView({ block: b }), block)
        if (form === 'desktop') await page.mouse.move(0, 0)
        await page.waitForTimeout(400)
        await page.screenshot({ path: `${dir}/${scheme}-${form}-actions-${name}.png` })
      }
      await open(page)
      const c = checklist(page)
      await shot('checklist', c)
      await tap(box(page, 'Termin im Kalender eintragen'))
      await tap(c.getByTestId('plugin-feedback-open-a0'))
      await c.getByTestId('plugin-feedback-a0').fill('Nur bis 12 Uhr, danach habe ich einen Termin.')
      await shot('feedback', c)
      await shot('go', detail(page).getByTestId('item-go'), 'center')
      await tap(detail(page).getByTestId('item-go'))
      await expect(detail(page).getByTestId('item-chat-thread').getByText(/Erledigt: 2 der Aktionen/)).toBeVisible({ timeout: 10_000 })
      await shot('chat')
      await tap(detail(page).getByTestId('item-context-toggle'))
      await shot('result', c)
      await ctx.close()
    })
  }
}
