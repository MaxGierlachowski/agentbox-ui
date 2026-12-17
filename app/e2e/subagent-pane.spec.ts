// Regression: the Agents button of a chat (and a subagent card in it) opens the agents pane next to the
// board; the app must not go grey. Root cause was a render error in the agents list (an agent linked
// `via: 'transcript'` had no label, t(undefined) threw) that unmounted the whole app. The agents of the chat
// come from the Paseo plugin's agent source (?paseo=on); Hermes' own subagents need no plugin (last test).
import { expect, test, type Page } from '@playwright/test'

const CHAT = 'Landingpage-Build reparieren und deployen'

function watchErrors(page: Page) {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  return errors
}

const board = (page: Page) => page.getByText('Release 1.4 vorbereiten').filter({ visible: true }).first()

test('desktop: Agents button opens the pane, the board stays usable, Esc closes', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto('/demo?board=40&paseo=on')
  await page.getByText(CHAT).filter({ visible: true }).first().click()
  await page.getByRole('button', { name: 'Agents' }).first().click()
  await expect(page.getByText('Fix Astro build').filter({ visible: true }).last()).toBeVisible()
  await expect(page.getByText('von Hand angehängt')).toBeVisible()
  await expect(board(page)).toBeVisible()
  await expect(page.getByTestId('error-view')).toHaveCount(0)

  // An agent's transcript and back to the list.
  await page.getByText('Fix Astro build').filter({ visible: true }).last().click()
  await expect(page.getByText('Der Adapter ist installiert, der Build läuft wieder.')).toBeVisible()
  await page.getByRole('button', { name: 'Zurück' }).last().click()
  await expect(page.getByText('Lighthouse check').filter({ visible: true }).last()).toBeVisible()

  // The board is still usable: another card opens its chat.
  await board(page).click()
  await expect(page.getByText('Soll ich den Release-Branch vor dem Merge noch rebasen?').filter({ visible: true }).first()).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Agents' })).toHaveCount(0)
  expect(errors).toEqual([])
})

test('desktop: a subagent card in the chat opens its transcript; Esc closes the pane', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto('/demo?board=40&paseo=on')
  await page.getByText(CHAT).filter({ visible: true }).first().click()
  await expect(page.getByText('Ein Coding-Agent repariert den Build.', { exact: false })).toBeVisible()
  await page.getByText('Fix Astro build').filter({ visible: true }).last().click()
  await expect(page.getByText('Der Adapter ist installiert, der Build läuft wieder.')).toBeVisible()
  await expect(board(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByText('Der Adapter ist installiert, der Build läuft wieder.')).toHaveCount(0)
  await board(page).click()
  await expect(page.getByText('Soll ich den Release-Branch vor dem Merge noch rebasen?').filter({ visible: true }).first()).toBeVisible()
  expect(errors).toEqual([])
})

test('phone: Agents opens a screen, back returns to the chat', async ({ browser }, info) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, locale: 'de-DE', timezoneId: 'Europe/Berlin', baseURL: info.project.use.baseURL })
  const page = await ctx.newPage()
  const errors = watchErrors(page)
  await page.goto('/demo?paseo=on')
  await page.getByText(CHAT).filter({ visible: true }).first().click()
  await page.getByRole('button', { name: 'Agents' }).filter({ visible: true }).first().click()
  await expect(page.getByText('von Hand angehängt').filter({ visible: true })).toBeVisible()
  await page.getByRole('button', { name: 'Zurück' }).filter({ visible: true }).last().click()
  await expect(page.getByRole('button', { name: 'Agents' }).filter({ visible: true }).first()).toBeVisible()
  expect(errors).toEqual([])
  await ctx.close()
})

test('desktop: Hermes\' own subagents show without any plugin; the pane lists them and opens a transcript', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto('/demo?plugins=off')
  const card = page.getByText('Drei Vektordatenbanken vergleichen').filter({ visible: true }).first()
  await expect(page.getByTestId('agent-chip-hermes').filter({ visible: true })).toHaveCount(2)
  await card.click()
  await expect(page.getByText('Vergleiche drei Vektordatenbanken', { exact: false }).filter({ visible: true }).first()).toBeVisible()
  await page.getByRole('button', { name: 'Agents' }).first().click()
  await expect(page.getByText('Subagent · fertig').filter({ visible: true }).first()).toBeVisible()
  await expect(page.getByText('Chroma: Lizenz').filter({ visible: true }).last()).toBeVisible()
  await page.getByText('Qdrant: Setup und Speicher').filter({ visible: true }).last().click()
  await expect(page.getByText('Ein Docker-Container; etwa 1 GB RAM pro Million kleiner Vektoren.')).toBeVisible()
  await expect(page.getByText('Paseo')).toHaveCount(0)
  expect(errors).toEqual([])
})
