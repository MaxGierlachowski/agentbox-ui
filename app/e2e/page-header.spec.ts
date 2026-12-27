// One header on the home screen and on every page above it (components/desktop/AppHeader.tsx, PageHeader.tsx), and the
// address of the open part of Settings (lib/settings-address.ts).
import { expect, test, type Page } from '@playwright/test'
import APP from '../version.json' with { type: 'json' }
import { selfHosted } from './self-hosted'

const setup = `/demo?backend=${APP.version}&setup=1`
const header = { x: 0, y: 0, width: 1440, height: 48 }
const section = (page: Page, id: string) => page.getByTestId(`settings-section-${id}`)

test.use({ viewport: { width: 1440, height: 900 } })

test('the page of a setup step has the header of the board', async ({ page }) => {
  await page.goto(setup)
  await expect(page.getByTestId('setup-card-repos')).toBeVisible()
  const boxes = (of = '') => Promise.all(['tab-board', 'tab-inbox', 'header-settings'].map((id) => page.getByTestId(of + id).boundingBox()))
  const board = await boxes()
  await page.getByTestId('setup-card-repos').click()
  await expect(page.getByTestId('setup-page-repos')).toBeVisible()
  await expect(page.getByTestId('settings-back')).toHaveCount(0)
  expect(await boxes('page-')).toEqual(board)
  await expect(page.getByTestId('page-tab-board')).toHaveAttribute('aria-selected', 'false')
  // Nothing of the page lies in the header's strip.
  expect((await page.getByTestId('page-back').boundingBox())!.y).toBeGreaterThan(header.height)
})

test('the header leads from a page to the tabs, Settings, search and a new chat', async ({ page }) => {
  await selfHosted(page)
  const open = async () => {
    await page.goto('/step/repos')
    await expect(page.getByTestId('setup-page-repos')).toBeVisible()
  }
  await open()
  await page.getByTestId('page-tab-inbox').click()
  await expect(page.getByTestId('tab-inbox')).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByTestId('setup-page-repos')).toHaveCount(0)
  await open()
  await page.getByTestId('page-header-settings').click()
  await expect(page.getByTestId('settings-nav-overview')).toBeVisible()
  await open()
  await page.getByRole('button', { name: 'Neuer Chat' }).click()
  await expect(page.getByTestId('setup-page-repos')).toHaveCount(0)
  await expect(page.getByRole('textbox', { name: 'Worum geht es?' })).toBeVisible()
  await page.goto('/support')
  await expect(page.getByTestId('page-back')).toBeVisible()
  await page.getByTestId('page-back').click()
  await expect(page.getByTestId('board-columns')).toBeVisible()
})

test('a reload stays in the open part of Settings; back and forward walk through them', async ({ page }) => {
  await selfHosted(page)
  await page.goto('/')
  await page.getByTestId('header-settings').click()
  await page.getByTestId('settings-nav-code').click()
  await expect(section(page, 'code')).toBeVisible()
  await expect(page).toHaveURL(/#settings\/code$/)
  await page.reload()
  await expect(section(page, 'code')).toBeVisible()
  await page.getByTestId('settings-nav-about').click()
  await expect(page).toHaveURL(/#settings\/about$/)
  await page.goBack()
  await expect(section(page, 'code')).toBeVisible()
  await page.goForward()
  await expect(section(page, 'about')).toBeVisible()
  await page.goBack()
  await page.goBack()
  await page.goBack()
  await expect(page.getByTestId('settings-nav-code')).toHaveCount(0)
  await expect(page.getByTestId('board-columns')).toBeVisible()
})

test('every part of Settings survives a reload', async ({ page }) => {
  await selfHosted(page)
  await page.goto('/')
  await page.getByTestId('header-settings').click()
  const parts = await page.getByTestId(/^settings-nav-/).evaluateAll((all) => all.map((e) => (e as unknown as { dataset: { testid: string } }).dataset.testid.replace('settings-nav-', '')))
  expect(parts.length).toBeGreaterThan(8)
  for (const id of parts) {
    await page.getByTestId(`settings-nav-${id}`).click()
    await expect(page).toHaveURL(new RegExp(`#settings/${id}$`))
    await page.reload()
    await expect(section(page, id)).toBeVisible()
  }
})

test('Esc right after opening a page of Settings closes it, however late the address follows', async ({ page }) => {
  await page.goto('/demo?enable=example&settings=plugins')
  const open = page.getByTestId('plugin-gear-example')
  await expect(open).toBeVisible()
  for (const wait of [0, 5, 10, 20, 40]) {
    await open.evaluate(async (e, ms) => {
      (e as unknown as { click(): void }).click()
      await new Promise((r) => setTimeout(r, ms))
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    }, wait)
    await page.waitForTimeout(300)
    await expect(page.getByTestId('plugins-section'), `${wait} ms`).toBeVisible()
    await expect(page).toHaveURL(/#settings\/plugins$/)
  }
})
