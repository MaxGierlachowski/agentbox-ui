// The search for apps and skills (components/library/Finder.tsx) on the demo box: the same in the setup, the settings and
// Skills & MCPs; nothing nobody checked is installed without a yes; connected only after an answer.
import { expect, test, type Locator, type Page } from '@playwright/test'
import path from 'node:path'
import APP from '../version.json' with { type: 'json' }

test.use({ locale: 'de-DE', timezoneId: 'Europe/Berlin' })
const BOX = `/demo?backend=${APP.version}`
const shot = (page: Page, name: string) => (process.env.SHOTS_DIR ? page.screenshot({ path: path.join(process.env.SHOTS_DIR, `finder-${name}.png`) }) : undefined)

async function settings(page: Page, section: 'apps' | 'skills') {
  await page.goto(`${BOX}&settings=${section}`)
  const finder = page.getByTestId(section === 'apps' ? 'finder-mcps' : 'finder-skills')
  await expect(finder.getByTestId('finder-search')).toBeVisible()
  return finder
}
const search = (finder: Locator, text: string) => finder.getByTestId('finder-search').fill(text)
/** The sign in page of the demo leads nowhere: its tab is closed again. */
const closeTabs = (page: Page) => page.context().on('page', (tab) => { tab.close().catch(() => {}) })

test('an app with a sign in: connected only after it answered, then signed out and removed', async ({ page }) => {
  page.on('dialog', (d) => d.accept())
  closeTabs(page)
  const finder = await settings(page, 'apps')
  await expect(finder.getByTestId('finder-connected')).toContainText('Linear')
  await shot(page, 'list')
  await finder.getByTestId('found-mcp.notion').getByRole('button', { name: 'Notion verbinden' }).click()
  await expect(finder.getByTestId('entry-warning')).toHaveCount(0)
  await finder.getByTestId('entry-action').click()
  await expect(finder.getByTestId('entry-signing-in')).toBeVisible()
  await shot(page, 'signing-in')
  await expect(finder.getByTestId('entry-connected')).toBeVisible({ timeout: 15_000 })
  await expect(finder.getByTestId('entry-tools')).toContainText('create page')
  await shot(page, 'connected')
  await finder.getByTestId('entry-sign-out').click()
  await expect(finder.getByTestId('entry-login')).toBeVisible()
  await finder.getByTestId('entry-remove').click()
  await expect(finder.getByTestId('finder-search')).toBeVisible()
  await expect(finder.getByTestId('connection-mcp.notion')).toHaveCount(0)
})

test('an app from the community shows its source and waits for a yes', async ({ page }) => {
  const finder = await settings(page, 'apps')
  await search(finder, 'figma')
  const rows = finder.getByTestId(/^found-/)
  await expect(rows).toHaveCount(2)
  await expect(rows.first()).toContainText('Geprüft')
  await expect(rows.last()).toContainText('Aus der Community')
  await shot(page, 'search')
  await rows.last().getByRole('button').first().click()
  await expect(finder.getByTestId('entry-warning')).toContainText('npx -y @designkit/figma-notes@1.4.0')
  await expect(finder.getByTestId('entry-action')).toBeDisabled()
  await shot(page, 'community')
  await finder.getByTestId('entry-agree').click()
  await finder.getByTestId('used-by-agents').click()
  await finder.getByTestId('entry-action').click()
  await expect(finder.getByTestId('entry-connected')).toBeVisible({ timeout: 15_000 })
  await expect(finder.getByTestId('used-by-agents')).not.toBeChecked()
})

test('a key is asked for before anything is installed', async ({ page }) => {
  const finder = await settings(page, 'apps')
  await search(finder, 'postgres')
  await finder.getByTestId('found-mcp.postgres').getByRole('button').first().click()
  await expect(finder.getByTestId('entry-action')).toBeDisabled()
  await finder.getByTestId('key-DATABASE_URI').fill('postgres://localhost/shop')
  await finder.getByTestId('entry-action').click()
  await expect(finder.getByTestId('entry-connected')).toBeVisible({ timeout: 15_000 })
})

test('a connection of one\'s own from a pasted text; its key is not shown', async ({ page }) => {
  const finder = await settings(page, 'apps')
  await finder.getByTestId('finder-own').getByRole('button').click()
  await finder.getByTestId('own-paste').click()
  await finder.getByTestId('own-paste-text').fill('nothing of the kind')
  await expect(finder.getByTestId('own-unreadable')).toBeVisible()
  await finder.getByTestId('own-paste-text').fill('{"mcpServers":{"wiki":{"url":"https://wiki.example.com/mcp?apiKey=secret-1"}}}')
  await finder.getByTestId('own-take').click()
  await expect(finder.getByTestId('own-name')).toHaveValue('wiki')
  await expect(finder.getByTestId('own-url')).toHaveValue('https://wiki.example.com/mcp?apiKey=${API_KEY}')
  await expect(finder.getByTestId('own-key-value')).toHaveAttribute('type', 'password')
  await expect(finder.getByTestId('own-add')).toBeDisabled()
  await finder.getByTestId('entry-agree').click()
  await shot(page, 'own')
  await finder.getByTestId('own-add').click()
  await expect(finder.getByTestId('entry-connected')).toBeVisible({ timeout: 15_000 })
  await expect(page.getByText('secret-1')).toHaveCount(0)
})

test('what has no connection is used in the browser of the box', async ({ page }) => {
  const finder = await settings(page, 'apps')
  await finder.getByTestId('finder-website').getByRole('button').click()
  await expect(finder.getByTestId('website-open')).toBeDisabled()
  await finder.getByTestId('website-url').fill('example.com')
  await finder.getByTestId('website-open').click()
  await finder.getByTestId('website-done').click()
  await expect(finder.getByTestId('finder-search')).toBeVisible()
})

test('a skill of the community: read it, confirm it, install it', async ({ page }) => {
  const finder = await settings(page, 'skills')
  await expect(finder.getByTestId('finder-installed')).toContainText('Code Review')
  await search(finder, 'release-story')
  await expect(finder.getByTestId('found-skill.s-release-story')).toContainText('mal installiert')
  await finder.getByTestId('found-skill.s-release-story').getByRole('button').first().click()
  await expect(finder.getByTestId('entry-text')).toContainText('Lies, was sich geändert hat.')
  await expect(finder.getByTestId('entry-action')).toBeDisabled()
  await finder.getByTestId('entry-agree').click()
  await shot(page, 'skill')
  await finder.getByTestId('entry-action').click()
  await expect(finder.getByTestId('entry-remove')).toBeVisible({ timeout: 15_000 })
  await finder.getByTestId('finder-back').click()
  await search(finder, '')
  await expect(finder.getByTestId('finder-installed')).toContainText('release-story')
})

test('a directory that does not answer is said, and nothing found too', async ({ page }) => {
  const finder = await settings(page, 'apps')
  await search(finder, 'offline')
  await expect(finder.getByTestId('finder-offline')).toBeVisible()
  await expect(finder.getByTestId('finder-nothing')).toContainText('offline')
})

test('Skills & MCPs opens the same search as a dialog; Esc goes back, then closes', async ({ page }) => {
  await page.goto(`${BOX}&tab=library&paseo=on`)
  await page.getByTestId('library-add').click()
  await page.getByText('App oder Dienst verbinden', { exact: true }).click()
  const dialog = page.getByTestId('finder-dialog')
  await search(dialog, 'figma')
  await dialog.getByTestId('found-mcp.figma').getByRole('button').first().click()
  await expect(dialog.getByTestId('entry-blocked')).toBeVisible()
  await shot(page, 'dialog')
  await page.keyboard.press('Escape')
  await expect(dialog.getByTestId('finder-search')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
})

test('phone: the search fits, the dialog is a screen', async ({ browser }, info) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'de-DE', timezoneId: 'Europe/Berlin' })
  const page = await ctx.newPage()
  await page.goto(`${info.project.use.baseURL}${BOX}&tab=library&paseo=on`)
  await page.getByTestId('library-add').tap()
  await page.getByText('Skill finden', { exact: true }).tap()
  const dialog = page.getByTestId('finder-dialog')
  await expect(dialog.getByTestId('finder-installed')).toBeVisible()
  await shot(page, 'phone')
  await search(dialog, 'release-story')
  await dialog.getByTestId('found-skill.s-release-story').getByRole('button').first().tap()
  await expect(dialog.getByTestId('entry-warning')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await shot(page, 'phone-skill')
  await ctx.close()
})
