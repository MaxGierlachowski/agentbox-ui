// How a detail opens in the wide layout (ADR 0045, lib/detail-mode.ts): side by side (default), as a pop-over over the
// dimmed tab, or full screen under the header. The header's "Öffnen als" menu switches at once and is remembered for every
// detail on the device (also in Settings → General). Switching never remounts the detail: the same DOM nodes, typed text,
// scroll position. Esc and the backdrop close; the phone stays as it is. With SHOTS_DIR set: screenshots of the board
// chat, the Chat-tab thread and a mail in all three modes ($SHOTS_DIR/<project>/modes-*.png).
import { expect, test, type Page } from '@playwright/test'

const pane = (page: Page) => page.getByTestId('detail-pane')
const mode = async (page: Page, label: 'Seitlich' | 'Pop-over' | 'Vollbild') => {
  await pane(page).getByTestId('detail-mode').click()
  await page.getByRole('menuitem', { name: label }).click()
}
const expectMode = (page: Page, m: 'side' | 'popover' | 'full') => expect(pane(page)).toHaveAttribute('data-detail-mode', m)

async function shot(page: Page, project: string, name: string) {
  const dir = process.env.SHOTS_DIR
  if (!dir) return
  await page.mouse.move(0, 0)
  await page.waitForTimeout(400)
  await page.screenshot({ path: `${dir}/${project}/modes-${name}.png` })
}

test('board chat: side → pop-over → full screen without a remount; the choice is remembered', async ({ page }, info) => {
  await page.goto('/demo?thread=demo-site')
  await expectMode(page, 'side')
  await expect(page.getByLabel('Breite ändern')).toBeVisible()
  const box = pane(page).getByPlaceholder('Antworten …', { exact: true })
  await box.fill('Noch nicht gesendet')
  // Marks the DOM nodes: a remount would bring new ones without the mark.
  await box.evaluate((el) => { (el as unknown as { hkMark: number }).hkMark = 42 })
  await pane(page).getByTestId('thread-archive').evaluate((el) => { (el as unknown as { hkMark: number }).hkMark = 7 })
  await shot(page, info.project.name, 'board-side')

  await mode(page, 'Pop-over')
  await expectMode(page, 'popover')
  await expect(page.getByTestId('detail-backdrop')).toBeVisible()
  await expect(page.getByLabel('Breite ändern')).toHaveCount(0)
  // The board stays visible behind the dialog.
  await expect(page.getByTestId('tab-board')).toBeVisible()
  const pop = (await pane(page).boundingBox())!
  expect(pop.x).toBeGreaterThan(20)
  expect(pop.x + pop.width).toBeLessThan(1440 - 20)
  expect(await box.evaluate((el) => (el as unknown as { hkMark?: number }).hkMark)).toBe(42)
  await expect(box).toHaveValue('Noch nicht gesendet')
  await shot(page, info.project.name, 'board-popover')

  await mode(page, 'Vollbild')
  await expectMode(page, 'full')
  await expect(page.getByTestId('detail-backdrop')).toHaveCount(0)
  // Logo, tabs and search stay; the pane takes the whole width under the header.
  await expect(page.getByTestId('tab-board')).toBeVisible()
  expect((await pane(page).boundingBox())!.width).toBe(1440)
  expect(await box.evaluate((el) => (el as unknown as { hkMark?: number }).hkMark)).toBe(42)
  expect(await pane(page).getByTestId('thread-archive').evaluate((el) => (el as unknown as { hkMark?: number }).hkMark)).toBe(7)
  await expect(box).toHaveValue('Noch nicht gesendet')
  await shot(page, info.project.name, 'board-full')

  // Esc (outside a text field) closes; the next detail opens the same way, also after a reload.
  await page.getByTestId('tab-board').focus()
  await page.keyboard.press('Escape')
  await expect(pane(page)).toHaveCount(0)
  await page.getByText('Landingpage-Build reparieren und deployen').first().click()
  await expectMode(page, 'full')
  await expect(pane(page).getByPlaceholder('Antworten …', { exact: true })).toHaveValue('Noch nicht gesendet')
  await page.reload()
  await page.goto('/demo?thread=demo-site')
  await expectMode(page, 'full')
  await mode(page, 'Seitlich')
  await expectMode(page, 'side')
  await expect(page.getByLabel('Breite ändern')).toBeVisible()
})

test('pop-over: a click on the backdrop closes it and keeps the unsent text; Esc closes a menu first', async ({ page }) => {
  await page.goto('/demo?thread=demo-site')
  await mode(page, 'Pop-over')
  await pane(page).getByPlaceholder('Antworten …', { exact: true }).fill('Bleibt erhalten')
  // A menu above the pop-over takes Esc first.
  await pane(page).getByTestId('detail-mode').click()
  await expect(page.getByRole('menuitem', { name: 'Vollbild' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menuitem', { name: 'Vollbild' })).toHaveCount(0)
  await expectMode(page, 'popover')
  await page.getByTestId('detail-backdrop').click({ position: { x: 10, y: 400 } })
  await expect(pane(page)).toHaveCount(0)
  await page.getByText('Landingpage-Build reparieren und deployen').first().click()
  await expectMode(page, 'popover')
  await expect(pane(page).getByPlaceholder('Antworten …', { exact: true })).toHaveValue('Bleibt erhalten')
})

test('Chat-tab thread and a plugin item use the same modes; Settings show the choice', async ({ page }, info) => {
  await page.goto('/demo?tab=chat&thread=demo-q-tokio')
  await expectMode(page, 'side')
  await shot(page, info.project.name, 'chat-side')
  await mode(page, 'Pop-over')
  await expectMode(page, 'popover')
  await shot(page, info.project.name, 'chat-popover')
  await mode(page, 'Vollbild')
  await expectMode(page, 'full')
  await shot(page, info.project.name, 'chat-full')

  // A plugin item (Mails) opens full screen too, the header's menu ticks the mode.
  await page.goto('/demo?tab=plugin:mails')
  await page.getByTestId('plugin-card').filter({ hasText: 'Einladung: Sommerfest im Hof' }).click()
  await expect(page.getByTestId('plugin-detail')).toBeVisible()
  await expectMode(page, 'full')
  await pane(page).getByTestId('detail-mode').click()
  await expect(page.getByRole('menuitem', { name: 'Vollbild' })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByTestId('tab-board').focus()
  await page.keyboard.press('Escape')
  await expect(pane(page)).toHaveCount(0)

  await page.getByTestId('header-settings').click()
  await page.getByTestId('settings-nav-general').click()
  const row = page.getByTestId('setting-detail-mode')
  await expect(row).toBeVisible()
  await row.getByText('Seitlich', { exact: true }).click()
  await page.getByTestId('header-settings').click()
  await page.getByTestId('plugin-card').filter({ hasText: 'Einladung: Sommerfest im Hof' }).click()
  await expectMode(page, 'side')
})

test('phone: a detail is a screen as before, no mode button', async ({ browser }, info) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, locale: 'de-DE', timezoneId: 'Europe/Berlin', baseURL: info.project.use.baseURL })
  const page = await ctx.newPage()
  await page.goto('/demo?thread=demo-site')
  await expect(page.getByPlaceholder('Antworten …', { exact: true })).toBeVisible()
  await expect(page.getByTestId('detail-mode')).toHaveCount(0)
  await expect(page.getByTestId('detail-pane')).toHaveCount(0)
  await ctx.close()
})
