// Screenshots only (SHOTS_DIR set): a mail's own chat (open, folded, running) and a board chat and a Chat-tab thread
// in the three detail modes (ADR 0045, 0046), at 1440 and 1920 px, light and dark; the mail on a 390×844 phone.
// $SHOTS_DIR/<project>/<scheme>-<width>-<what>-<mode>.png
import { expect, test, type Browser, type Page } from '@playwright/test'

const SCHEMES = ['light', 'dark'] as const
const WIDTHS = [1440, 1920] as const
const MODES = [['side', 'Seitlich'], ['popover', 'Pop-over'], ['full', 'Vollbild']] as const

async function context(browser: Browser, baseURL: string | undefined, scheme: string, width: number) {
  const ctx = await browser.newContext({ viewport: { width, height: width === 1920 ? 1080 : 900 }, deviceScaleFactor: 2, colorScheme: scheme as 'light', baseURL, locale: 'de-DE', timezoneId: 'Europe/Berlin', reducedMotion: 'reduce' })
  return { ctx, page: await ctx.newPage() }
}
const mode = async (page: Page, label: string) => {
  await page.getByTestId('detail-pane').getByTestId('detail-mode').click()
  await page.getByRole('menuitem', { name: label }).click()
}
const snap = async (page: Page, path: string) => { await page.mouse.move(0, 0); await page.waitForTimeout(500); await page.screenshot({ path }) }

for (const scheme of SCHEMES) {
  for (const width of WIDTHS) {
    test(`${scheme} ${width}: mail chat, board chat and Chat-tab thread in every mode`, async ({ browser }, info) => {
      test.skip(!process.env.SHOTS_DIR, 'only with SHOTS_DIR')
      test.setTimeout(180_000)
      const dir = `${process.env.SHOTS_DIR}/${info.project.name}`
      const { ctx, page } = await context(browser, info.project.use.baseURL, scheme, width)
      // The mail: open (before any message), running, folded with the answer, in every mode.
      await page.goto('/demo?tab=plugin:mails&open=kickoff')
      await expect(page.getByTestId('item-go')).toBeVisible({ timeout: 20_000 })
      for (const [m, label] of MODES) { await mode(page, label); await snap(page, `${dir}/${scheme}-${width}-mail-open-${m}.png`) }
      await mode(page, 'Seitlich')
      await page.getByTestId('item-go').click()
      await expect(page.getByTestId('item-chat-thread').getByText('Go: 3 Aktionen')).toBeVisible({ timeout: 10_000 })
      await page.waitForTimeout(900)
      await page.screenshot({ path: `${dir}/${scheme}-${width}-mail-running-side.png` })
      await expect(page.getByTestId('item-chat-thread').getByText(/Erledigt: 3 der Aktionen/)).toBeVisible({ timeout: 10_000 })
      await expect(page.getByTestId('item-context-summary')).toContainText('Hermes hat geantwortet', { timeout: 10_000 })
      for (const [m, label] of MODES) { await mode(page, label); await snap(page, `${dir}/${scheme}-${width}-mail-collapsed-${m}.png`) }
      await page.getByTestId('item-context-toggle').click()
      await snap(page, `${dir}/${scheme}-${width}-mail-context-full.png`)
      await mode(page, 'Seitlich')
      // A board chat.
      await page.goto('/demo?thread=demo-site')
      await expect(page.getByTestId('detail-pane')).toBeVisible({ timeout: 20_000 })
      for (const [m, label] of MODES) { await mode(page, label); await snap(page, `${dir}/${scheme}-${width}-board-chat-${m}.png`) }
      await mode(page, 'Seitlich')
      // A Chat-tab thread.
      await page.goto('/demo?tab=chat&thread=demo-q-tokio')
      await expect(page.getByTestId('detail-pane')).toBeVisible({ timeout: 20_000 })
      for (const [m, label] of MODES) { await mode(page, label); await snap(page, `${dir}/${scheme}-${width}-chat-thread-${m}.png`) }
      await mode(page, 'Seitlich')
      await ctx.close()
    })
  }
  test(`${scheme} phone: the mail and its chat on 390×844`, async ({ browser }, info) => {
    test.skip(!process.env.SHOTS_DIR, 'only with SHOTS_DIR')
    const dir = `${process.env.SHOTS_DIR}/${info.project.name}`
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, colorScheme: scheme, baseURL: info.project.use.baseURL, locale: 'de-DE', timezoneId: 'Europe/Berlin', reducedMotion: 'reduce' })
    const page = await ctx.newPage()
    await page.goto('/demo?tab=plugin:mails&open=kickoff')
    await expect(page.getByTestId('item-go')).toBeVisible({ timeout: 20_000 })
    await snap(page, `${dir}/${scheme}-phone-mail-open.png`)
    await page.getByTestId('item-go').tap()
    await expect(page.getByTestId('item-chat-thread').getByText(/Erledigt: 3 der Aktionen/)).toBeVisible({ timeout: 10_000 })
    await expect(page.getByTestId('item-context-summary')).toContainText('Hermes hat geantwortet', { timeout: 10_000 })
    await snap(page, `${dir}/${scheme}-phone-mail-chat.png`)
    await page.getByTestId('item-context-toggle').tap()
    await snap(page, `${dir}/${scheme}-phone-mail-context.png`)
    await ctx.close()
  })
}
