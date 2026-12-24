// Tool rows of a chat say what happened in plain words (lib/tool-label.ts), the raw tool name is in the details; the
// header shows no technical id, the card's menu copies it. SHOTS_DIR=<dir>: screenshots of the chat, desktop and phone.
import { expect, test } from '@playwright/test'

const CHAT = '/demo?thread=demo-invoices'

test('desktop: labels, the raw name in the details, no id in the header', async ({ page }) => {
  await page.goto(CHAT)
  const pane = page.getByTestId('detail-pane')
  const rows = pane.getByTestId('tool-row')
  // The list is inverted: newest first in the DOM.
  await expect(rows).toHaveText(['Befehl ausführen · wc -l ~/Reports/invoices-2026-11.csv', 'Datei schreiben · ~/Reports/invoices-2026-11.csv', 'Billing: list invoices · 2026-11', 'Tool nachschlagen'])
  await expect(pane).not.toContainText('mcp__')
  await expect(pane).not.toContainText('demo-invoices')
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/desktop.png` })

  await rows.nth(2).click()
  await expect(pane.getByTestId('tool-name')).toContainText('mcp__billing__list_invoices')
  await expect(pane.getByText('14 invoices')).toBeVisible()
  await rows.nth(2).click()
  // A call without output opens too: the name is all it has.
  await rows.nth(1).click()
  await expect(pane.getByTestId('tool-name')).toContainText('write_file')
})

test('desktop: the card menu copies the id', async ({ page }) => {
  await page.goto('/demo')
  await page.getByText('Rechnungen vom letzten Monat exportieren').filter({ visible: true }).first().click({ button: 'right' })
  await expect(page.getByRole('menuitem', { name: 'Session-ID kopieren' })).toBeVisible()
})

test('phone: labels fit, a tap shows the raw name', async ({ browser }, info) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'de-DE', timezoneId: 'Europe/Berlin', baseURL: info.project.use.baseURL })
  const page = await ctx.newPage()
  await page.goto(CHAT)
  const row = page.getByTestId('tool-row').filter({ hasText: 'Billing: list invoices' })
  await expect(row).toBeVisible()
  await row.tap()
  await expect(page.getByTestId('tool-name')).toContainText('mcp__billing__list_invoices')
  await page.waitForTimeout(400)
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/phone.png` })
  await ctx.close()
})
