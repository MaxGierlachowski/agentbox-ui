// Projects and labels (ADR 0038) against the demo backend (/demo?places=1: Default; Bunny Zip with "Landingpage-
// Build reparieren und deployen" labeled Frontend (bot frontend) and "Logs vom Staging-Deploy prüfen"; Carrot
// Tracker empty). The switcher swaps the board, the filter narrows it by label, a new chat takes the project and a
// label, the thread header changes a card's label, Settings makes a label with a bot. Without ?places=1 the demo
// answers like an older backend: no switcher, one board.
import { expect, test, type Page } from '@playwright/test'

const FIXED = new Date('2026-12-01T10:00:00+01:00')
const SITE = 'Landingpage-Build reparieren und deployen'
const LOGS = 'Logs vom Staging-Deploy prüfen'
const RELEASE = 'Release 1.4 vorbereiten'
const board = (page: Page) => page.getByTestId('board-columns').or(page.getByTestId('board-pager'))
const card = (page: Page, title: string) => board(page).getByText(title, { exact: true }).filter({ visible: true })
const switcher = (page: Page) => page.getByTestId('project-switcher').filter({ visible: true })

async function open(page: Page, query = '&places=1') {
  await page.clock.setFixedTime(FIXED)
  await page.goto(`/demo?tab=board${query}`)
  await expect(card(page, RELEASE).or(card(page, SITE)).first()).toBeVisible()
}

async function pickProject(page: Page, name: string) {
  await switcher(page).click()
  await page.getByRole('menuitem', { name: new RegExp(`^${name}`) }).click()
  await expect(switcher(page)).toHaveAccessibleName(`Projekt: ${name}`)
}

test('desktop: the switcher swaps the board; the label filter narrows it', async ({ page }) => {
  await open(page)
  await expect(switcher(page)).toHaveAccessibleName('Projekt: Standard')
  await expect(card(page, RELEASE)).toBeVisible()
  await expect(card(page, SITE)).toHaveCount(0)

  await pickProject(page, 'Bunny Zip')
  await expect(card(page, SITE)).toBeVisible()
  await expect(card(page, LOGS)).toBeVisible()
  await expect(card(page, RELEASE)).toHaveCount(0)
  await expect(board(page).getByTestId('label-chip-Frontend').filter({ visible: true })).toHaveCount(1)

  await page.getByTestId('label-filter-Frontend').filter({ visible: true }).click()
  await expect(card(page, SITE)).toBeVisible()
  await expect(card(page, LOGS)).toHaveCount(0)
  await page.getByTestId('label-filter-clear').filter({ visible: true }).click()
  await expect(card(page, LOGS)).toBeVisible()

  await pickProject(page, 'Carrot Tracker')
  await expect(card(page, SITE)).toHaveCount(0)
  await expect(page.getByTestId('label-filter-Frontend')).toHaveCount(0)
})

test('desktop: the menu shows every name in full, its folder on a line below', async ({ page }) => {
  await open(page)
  await switcher(page).click()
  const item = page.getByRole('menuitem', { name: /^Bunny Zip/ })
  const name = item.getByText('Bunny Zip', { exact: true })
  const folder = item.getByText('…/acme-studio/bunny-zip')
  await expect(folder).toBeVisible()
  expect(await name.evaluate((el) => el.scrollWidth <= el.clientWidth && el.clientWidth > 0)).toBe(true)
  expect((await folder.boundingBox())!.y).toBeGreaterThan((await name.boundingBox())!.y + 10)
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/projects-menu.png` })
})

test('desktop: a new chat lands in the board\'s project with its label; the thread header changes the label', async ({ page }) => {
  await open(page)
  await pickProject(page, 'Bunny Zip')
  await page.getByRole('button', { name: 'Neuer Chat' }).click()
  await page.getByTestId('label-pick-Backend').filter({ visible: true }).click()
  await page.getByRole('switch', { name: 'Nur anlegen (New Task, noch nicht starten)' }).click()
  const box = page.getByPlaceholder('Worum geht es?')
  await box.fill('API für den Upload bauen')
  await box.press('Enter')
  await expect(card(page, 'API für den Upload bauen')).toBeVisible()
  const newCard = board(page).getByRole('button', { name: /^API für den Upload bauen/ }).filter({ visible: true })
  await expect(newCard.getByTestId('label-chip-Backend')).toBeVisible()

  await card(page, LOGS).click()
  await page.getByTestId('thread-label').filter({ visible: true }).click()
  await page.getByRole('menuitem', { name: 'Frontend · frontend' }).click()
  await page.keyboard.press('Escape')
  await page.getByTestId('label-filter-Frontend').filter({ visible: true }).click()
  await expect(card(page, LOGS)).toBeVisible()
  await expect(card(page, 'API für den Upload bauen')).toHaveCount(0)

  await pickProject(page, 'Standard')
  await expect(card(page, 'API für den Upload bauen')).toHaveCount(0)
})

test('Settings: a label with a bot, then deleted; a new project', async ({ page }) => {
  await page.clock.setFixedTime(FIXED)
  await page.goto('/demo?places=1&settings=projects')
  await expect(page.getByTestId('settings-section-projects')).toBeVisible()
  await expect(page.getByTestId('project-row-default')).toBeVisible()

  await page.getByTestId('project-new-name').fill('Möhrchen')
  await page.getByTestId('project-new-add').click()
  await expect(page.getByTestId('projects-group').getByText('Möhrchen').first()).toBeVisible()

  await page.getByText('Bunny Zip', { exact: true }).filter({ visible: true }).last().click()
  await page.getByTestId('label-new-name').fill('Docs')
  await page.getByTestId('label-new-bot-research').click()
  await page.getByTestId('label-new-add').click()
  const row = page.getByTestId('label-row-Docs')
  await expect(row).toBeVisible()
  await expect(row.getByTestId('label-bot-Docs-research')).toHaveAttribute('aria-checked', 'true')
  page.once('dialog', (d) => d.accept()) // the web build's confirm
  await row.getByTestId('label-delete-Docs').click()
  await expect(page.getByTestId('label-row-Docs')).toHaveCount(0)
})

test('Settings: a project takes in another one with its cards, and gives a repo away again', async ({ page }) => {
  await page.clock.setFixedTime(FIXED)
  await page.goto('/demo?places=1&settings=projects')
  const row = page.getByTestId('project-row-Carrot Tracker')
  await page.getByTestId('project-join-Carrot Tracker').click()
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/projects-join.png` })
  page.once('dialog', (d) => d.accept())
  await row.getByTestId('join-project-Bunny Zip').click()
  await expect(page.getByTestId('project-row-Bunny Zip')).toHaveCount(0)
  await expect(row).toContainText('acme-studio/bunny-zip')
  await expect(page.getByTestId('label-row-Frontend')).toBeVisible()
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/projects-joined.png` })

  await row.getByTestId('project-split-bunny-zip').click()
  await expect(page.getByTestId('project-row-bunny-zip')).toBeVisible()
  await expect(row.getByTestId('project-split-carrot-tracker')).toHaveCount(0)
})

test('phone: the switcher is a sheet', async ({ browser }, info) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, locale: 'de-DE', timezoneId: 'Europe/Berlin', baseURL: info.project.use.baseURL })
  const page = await ctx.newPage()
  await page.clock.setFixedTime(FIXED)
  await page.goto('/demo?tab=board&places=1')
  await switcher(page).tap()
  await page.getByTestId('project-sheet-Bunny Zip').tap()
  await expect(switcher(page)).toHaveAccessibleName('Projekt: Bunny Zip')
  await expect(page.getByTestId('label-filter-Frontend').filter({ visible: true })).toBeVisible()
  await ctx.close()
})

test('an older backend (no projects): no switcher, no label filter, one board', async ({ page }) => {
  await open(page, '')
  await expect(card(page, SITE)).toBeVisible()
  await expect(card(page, RELEASE)).toBeVisible()
  await expect(page.getByTestId('project-switcher')).toHaveCount(0)
  await expect(page.getByTestId('label-filter')).toHaveCount(0)
})

test('the update agent opens on the default board even from a project folder', async ({ page }) => {
  await open(page, '&places=1&backend=0.17.1&update=git')
  await pickProject(page, 'Bunny Zip')
  await page.getByTestId('backend-version-agent').click()
  await expect(switcher(page)).toHaveAccessibleName('Projekt: Standard')
  await expect(card(page, 'Backend aktualisieren')).toBeVisible()
})
