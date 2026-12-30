// Connected boxes (docs/decisions/0055-connected-boxes.md) in the demo: without the switch nothing of them is there.
import { expect, test, type Page } from '@playwright/test'

const RIGHT = 'Andere Boxen verbinden'
const roles = async (page: Page, more = '') => {
  await page.goto(`/demo?backend=1.0.0&team=1&settings=roles${more}`)
  return page.getByTestId('fixed-roles')
}

test('switched off, the roles do not name the right', async ({ page }) => {
  const list = await roles(page)
  await expect(list).toContainText('Verbindungen')
  await expect(list).not.toContainText(RIGHT)
})

test('switched on, the roles name it', async ({ page }) => {
  await expect(await roles(page, '&boxes=empty')).toContainText(RIGHT)
})

test('the demo opens in every state without an error', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  for (const state of ['confirm', 'suggestion', 'answered', 'ended']) {
    await page.goto(`/demo?backend=1.0.0&team=1&boxes=${state}`)
    await expect(page.getByTestId('tab-chat')).toBeVisible()
  }
  expect(errors).toEqual([])
})
