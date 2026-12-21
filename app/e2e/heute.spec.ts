// The "Heute" view (14 §7.2, 06 §5/§7): inside the Inbox section, next to Verlauf -- running now (Doing
// cards + agents), needs you (the inbox's own open count), today's bot-post routines with a thumbs
// reaction, and Hermes Kanban counts. Demo backend: app/src/lib/demo.ts (board), demo-bot.ts (bot posts).
// Locale is de-DE (playwright.config.ts): assertions use the German demo strings.
import { expect, test, type Page } from '@playwright/test'

async function openHeute(page: Page, query = 'tab=inbox&bot=1') {
  await page.goto(`/demo?${query}`)
  await page.getByRole('tab', { name: 'Heute' }).click()
  await expect(page.getByTestId('heute-view')).toBeVisible()
}

test('running now: the Doing cards of the board, with their agents', async ({ page }) => {
  await openHeute(page, 'tab=inbox')
  const running = page.getByTestId('heute-running')
  await expect(running).toBeVisible()
  await expect(running).toContainText('Drei Vektordatenbanken vergleichen')
  await expect(running).toContainText('Logs vom Staging-Deploy prüfen')
})

test('needs you: the inbox\'s own open count, tapping it opens Verlauf\'s "Braucht dich" pane', async ({ page }) => {
  await openHeute(page, 'tab=inbox&bot=1')
  const needs = page.getByTestId('heute-needs-you')
  await expect(needs).toContainText('2')
  await needs.click()
  await expect(page.getByTestId('inbox-open')).toBeVisible()
})

test('reported today: one row per routine (its card), with a thumbs reaction that does not answer the post', async ({ page }) => {
  await openHeute(page)
  const routines = page.getByTestId('heute-routines')
  await expect(routines).toBeVisible()
  await expect(routines).toContainText('Wochenbericht')
  await expect(routines).toContainText('Logs vom Staging-Deploy prüfen')
  await page.getByTestId('heute-vote-up-sysbot:demo-1').click()
  await expect(page.getByTestId('heute-vote-up-sysbot:demo-1')).toBeDisabled()
  // The post itself is untouched: no answer, still open and answerable in the Chat tab.
  await page.getByTestId('inbox-view-verlauf').click()
  await page.getByTestId('tab-chat').click()
  await expect(page.getByTestId('bot-state-sysbot:demo-1')).toHaveCount(0)
  await expect(page.getByTestId('bot-undo-sysbot:demo-1')).toBeVisible()
})

test('Hermes Kanban counts: the fixed demo numbers, read-only', async ({ page }) => {
  await openHeute(page, 'tab=inbox')
  const kanban = page.getByTestId('heute-kanban')
  await expect(kanban).toBeVisible()
  await expect(kanban).toContainText('3')
  await expect(kanban).toContainText('1')
  await expect(kanban).toContainText('5')
})

test('Kanban running/blocked named by title, not just counts (gap card 15, G8)', async ({ page }) => {
  await openHeute(page, 'tab=inbox')
  const active = page.getByTestId('heute-kanban-active')
  await expect(active).toBeVisible()
  await expect(active).toContainText('Rechnung an Kunde X')
  await expect(active).toContainText('Wartet auf Freigabe Reise')
})

test('Automationen: every active cron job with purpose, schedule, last status and next run (gap card 15, G8)', async ({ page }) => {
  await openHeute(page, 'tab=inbox')
  const automations = page.getByTestId('heute-automations')
  await expect(automations).toBeVisible()
  await expect(automations).toContainText('Wochenbericht')
  await expect(automations).toContainText('0 7 * * MON')
  await expect(page.getByTestId('heute-automation-r2')).toContainText('Mailabgleich')
  await expect(page.getByTestId('heute-automation-r2')).toContainText('error')
})
