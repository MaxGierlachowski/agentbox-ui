// Tool calls of a chat (thread/ToolGroup.tsx): two or more in a row are one card; each call says what happened in plain words (lib/tool-label.ts), the raw tool name is in the details; the
// header shows no technical id, the card's menu copies it. SHOTS_DIR=<dir>: screenshots of the chat, desktop and phone.
import { expect, test } from '@playwright/test'

const CHAT = '/demo?thread=demo-invoices'

test('desktop: four calls are one card; opened, labels and the raw name in the details', async ({ page }) => {
  await page.goto(CHAT)
  const pane = page.getByTestId('detail-pane')
  const group = pane.getByTestId('tool-group')
  await expect(group).toHaveCount(1)
  await expect(group).toContainText('4 Aufrufe')
  // The tools, each once, in call order; the status stays visible while collapsed.
  await expect(group.getByTestId('tool-group-tools')).toHaveText('Tool nachschlagen · Billing: list invoices · Datei schreiben · Befehl ausführen')
  await expect(group.getByTestId('tool-group-status')).toHaveText('4 fertig')
  await expect(pane.getByTestId('tool-row')).toHaveCount(0)
  await expect(pane).not.toContainText('mcp__')
  await expect(pane).not.toContainText('demo-invoices')
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/desktop.png` })

  await group.getByTestId('tool-group-toggle').click()
  const rows = group.getByTestId('tool-row')
  // Inside the card oldest first, like the chat reads.
  await expect(rows).toHaveCount(4)
  await expect(rows.nth(0)).toContainText('Tool nachschlagen')
  await expect(rows.nth(1)).toContainText('Billing: list invoices')
  await expect(rows.nth(1)).toContainText('2026-11')
  await expect(rows.nth(3)).toContainText('wc -l ~/Reports/invoices-2026-11.csv')
  await rows.nth(1).click()
  await expect(pane.getByTestId('tool-name')).toContainText('mcp__billing__list_invoices')
  await expect(pane.getByText('14 invoices')).toBeVisible()
  await rows.nth(1).click()
  // A call without output opens too: the name is all it has.
  await rows.nth(2).click()
  await expect(pane.getByTestId('tool-name')).toContainText('write_file')
})

test('desktop: failed and running calls show while collapsed; an approval waits outside the card', async ({ page }) => {
  await page.goto('/demo?thread=demo-site')
  const pane = page.getByTestId('detail-pane')
  const groups = pane.getByTestId('tool-group')
  await expect(groups).toHaveCount(2)
  // Inverted list: the newest card first in the DOM.
  await expect(groups.nth(0).getByTestId('tool-group-status')).toHaveText('Wartet auf dich1 fertig')
  await expect(groups.nth(1).getByTestId('tool-group-status')).toHaveText('1 Fehler1 fertig')
  // The approval is its own row, not inside a card.
  await expect(groups.getByText('Freigabe', { exact: false })).toHaveCount(0)
})

test('desktop: the card menu copies the id', async ({ page }) => {
  await page.goto('/demo')
  await page.getByText('Rechnungen vom letzten Monat exportieren').filter({ visible: true }).first().click({ button: 'right' })
  await expect(page.getByRole('menuitem', { name: 'Session-ID kopieren' })).toBeVisible()
})

test('phone: the card opens with a tap, a tap on a call shows the raw name', async ({ browser }, info) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'de-DE', timezoneId: 'Europe/Berlin', baseURL: info.project.use.baseURL })
  const page = await ctx.newPage()
  await page.goto(CHAT)
  const group = page.getByTestId('tool-group')
  await expect(group).toBeVisible()
  await group.getByTestId('tool-group-toggle').tap()
  const row = page.getByTestId('tool-row').filter({ hasText: 'Billing: list invoices' })
  await expect(row).toBeVisible()
  await row.tap()
  await expect(page.getByTestId('tool-name')).toContainText('mcp__billing__list_invoices')
  await page.waitForTimeout(400)
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/phone.png` })
  await ctx.close()
})
