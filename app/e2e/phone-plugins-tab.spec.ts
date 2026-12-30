// The phone's bottom bar: always the four home tabs, then "More" (ADR 0044) that opens a bottom sheet with
// Artifacts in its first row and every plugin tab under it. Picking one opens it, marks "More" and closes the
// sheet; the scrim closes it too; a jump into a plugin tab from elsewhere (deep link) marks "More" as well.
// With SHOTS_DIR set it writes $SHOTS_DIR/<project>/plugins-tab-<scheme>-<bar|sheet>.png (390×844).
import { expect, test, type Browser, type Page } from '@playwright/test'

async function phone(browser: Browser, base: string | undefined, colorScheme: 'light' | 'dark' = 'light') {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, locale: 'de-DE', timezoneId: 'Europe/Berlin', baseURL: base, colorScheme })
  return { ctx, page: await ctx.newPage() }
}

async function shot(page: Page, project: string, name: string) {
  const dir = process.env.SHOTS_DIR
  if (!dir) return
  await page.waitForTimeout(400)
  await page.screenshot({ path: `${dir}/${project}/plugins-tab-${name}.png` })
}

const barTabs = (page: Page) => page.locator('[role=tab][data-testid^="tab-"]').evaluateAll((els) => els.filter((e) => (e as HTMLElement).offsetParent).map((e) => e.getAttribute('data-testid')))

test('phone without plugins: the four home tabs and More, with Artifacts and no plugin rows', async ({ browser }, info) => {
  const { ctx, page } = await phone(browser, info.project.use.baseURL)
  await page.goto('/demo?plugins=off')
  await expect(page.getByTestId('tab-board')).toBeVisible()
  expect(await barTabs(page)).toEqual(['tab-board', 'tab-chat', 'tab-inbox', 'tab-library', 'tab-more'])
  await page.getByTestId('tab-more').tap()
  const sheet = page.getByTestId('more-sheet')
  await expect(sheet.getByTestId('more-sheet-artifacts')).toBeVisible()
  await expect(sheet.getByRole('menuitem')).toHaveCount(2) // Artifacts and "Plugins verwalten"
  await ctx.close()
})

test('phone: the More tab opens a sheet; picking a plugin opens it and closes the sheet', async ({ browser }, info) => {
  const { ctx, page } = await phone(browser, info.project.use.baseURL)
  await page.goto('/demo?enable=example')
  await expect(page.getByTestId('tab-more')).toBeVisible()
  // Two plugins on (Mails and Example), still five tabs: no plugin tab in the bar itself.
  expect(await barTabs(page)).toEqual(['tab-board', 'tab-chat', 'tab-inbox', 'tab-library', 'tab-more'])
  await expect(page.getByTestId('tab-more')).toHaveAttribute('aria-selected', 'false')
  await shot(page, info.project.name, 'light-bar')

  await page.getByTestId('tab-more').tap()
  const sheet = page.getByTestId('more-sheet')
  await expect(sheet).toBeVisible()
  // Artifacts first, then the plugin tabs.
  const rows = await sheet.getByRole('menuitem').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')))
  expect(rows[0]).toBe('more-sheet-artifacts')
  expect(rows.at(-1)).toBe('more-sheet-manage')
  expect(rows.slice(1, -1).every((id) => id?.startsWith('more-sheet-plugin:'))).toBe(true)
  await expect(sheet.getByRole('menuitem', { name: 'Mails' })).toBeVisible()
  await expect(sheet.getByRole('menuitem', { name: 'Example' })).toBeVisible()
  await expect(sheet.getByTestId('more-sheet-manage')).toBeVisible()
  await shot(page, info.project.name, 'light-sheet')

  await sheet.getByTestId('more-sheet-plugin:example').tap()
  await expect(sheet).toBeHidden()
  await expect(page.getByTestId('plugin-card').filter({ hasText: 'Water the plants' }).first()).toBeVisible()
  await expect(page.getByTestId('tab-more')).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByTestId('tab-board')).toHaveAttribute('aria-selected', 'false')

  // Opened again: the open plugin is the checked row; the scrim closes the sheet without a change.
  await page.getByTestId('tab-more').tap()
  await expect(sheet.getByTestId('more-sheet-plugin:example')).toHaveAttribute('aria-current', 'true')
  await expect(sheet.getByTestId('more-sheet-plugin:mails')).not.toHaveAttribute('aria-current', 'true')
  await page.getByTestId('more-sheet-scrim').tap({ position: { x: 195, y: 100 } })
  await expect(sheet).toBeHidden()
  await expect(page.getByTestId('tab-more')).toHaveAttribute('aria-selected', 'true')

  // Back to the board: More is no longer selected.
  await page.getByTestId('tab-board').tap()
  await expect(page.getByTestId('tab-more')).toHaveAttribute('aria-selected', 'false')
  await ctx.close()
})

test('phone: a deep link into a plugin tab marks More', async ({ browser }, info) => {
  const { ctx, page } = await phone(browser, info.project.use.baseURL)
  await page.goto('/demo?enable=example&tab=plugin:example')
  await expect(page.getByTestId('plugin-card').filter({ hasText: 'Water the plants' }).first()).toBeVisible()
  await expect(page.getByTestId('tab-more')).toHaveAttribute('aria-selected', 'true')
  await ctx.close()
})

test('phone: "Plugins verwalten" opens Settings → Plugins', async ({ browser }, info) => {
  const { ctx, page } = await phone(browser, info.project.use.baseURL)
  await page.goto('/demo?enable=example')
  await page.getByTestId('tab-more').tap()
  await page.getByTestId('more-sheet-manage').tap()
  await expect(page.getByTestId('plugin-row-example')).toBeVisible()
  await ctx.close()
})

test('phone, dark: bar and sheet', async ({ browser }, info) => {
  test.skip(!process.env.SHOTS_DIR, 'screenshots only')
  const { ctx, page } = await phone(browser, info.project.use.baseURL, 'dark')
  await page.goto('/demo?enable=example')
  await expect(page.getByTestId('tab-more')).toBeVisible()
  await shot(page, info.project.name, 'dark-bar')
  await page.getByTestId('tab-more').tap()
  await expect(page.getByTestId('more-sheet')).toBeVisible()
  await shot(page, info.project.name, 'dark-sheet')
  await ctx.close()
})
