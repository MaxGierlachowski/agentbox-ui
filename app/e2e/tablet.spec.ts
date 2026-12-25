// The app on an iPad (touch, 744 to 1376 px): upright it has the bottom bar and two board columns, from 1024 px the
// wide layout with touch sizes. What only the native layout engine does wrong is checked on simulators
// (.github/workflows/store-screenshots.yml, platform "ipad").
import { expect, test, type Page } from '@playwright/test'

const UPRIGHT = { width: 834, height: 1194 }
const SIDEWAYS = { width: 1194, height: 834 }
test.use({ hasTouch: true, isMobile: true })

const open = async (page: Page, query: string, size: { width: number; height: number }) => {
  await page.setViewportSize(size)
  await page.goto(`/demo?${query}`)
}
const box = async (page: Page, id: string) => (await page.getByTestId(id).filter({ visible: true }).first().boundingBox())!

test('upright: menus open on the tabs and in the project switcher', async ({ page }) => {
  await open(page, 'tab=library', UPRIGHT)
  await page.getByTestId('library-add').tap()
  await expect(page.getByRole('menuitem', { name: 'Neuer Skill' })).toBeVisible()
  await open(page, 'places=1', UPRIGHT)
  await expect(page.getByTestId('project-switcher')).toHaveCount(1)
  await page.getByTestId('project-switcher').tap()
  await expect(page.getByRole('menuitem', { name: /Bunny Zip/ })).toBeVisible()
})

test('upright: settings keep a readable width', async ({ page }) => {
  await open(page, 'settings=general', UPRIGHT)
  await expect(page.getByTestId('settings-section-general')).toBeVisible()
  expect((await box(page, 'settings-section-general')).width).toBeLessThanOrEqual(720)
})

test('upright: the inbox filters share one toolbar', async ({ page }) => {
  await open(page, 'tab=inbox', { width: 744, height: 1133 })
  await expect(page.getByTestId('inbox-view-heute')).toBeVisible()
  const view = await box(page, 'inbox-view-heute')
  const kind = (await page.getByRole('tab', { name: 'Freigaben' }).boundingBox())!
  expect(kind.y).toBe(view.y)
  expect((await page.getByRole('button', { name: 'Alle gelesen' }).boundingBox())!.y).toBe(view.y)
})

test('sideways: the header holds its button, the chat pane shows the title above its actions', async ({ page }) => {
  await open(page, 'thread=demo-site', SIDEWAYS)
  await expect(page.getByTestId('detail-pane')).toBeVisible()
  const button = (await page.getByRole('button', { name: 'Neuer Chat' }).first().boundingBox())!
  expect(button.y).toBeGreaterThan(0)
  expect(button.y + button.height).toBeLessThan(56)
  const pane = page.getByTestId('detail-pane')
  const title = (await pane.getByText('Landingpage-Build reparieren und deployen').first().boundingBox())!
  const archive = (await pane.getByTestId('thread-archive').boundingBox())!
  expect(title.width).toBeGreaterThan(200)
  expect(archive.y).toBeGreaterThanOrEqual(title.y + title.height)
})

for (const size of [{ width: 744, height: 1133 }, UPRIGHT, { width: 1032, height: 1376 }, SIDEWAYS, { width: 1376, height: 1032 }]) {
  test(`${size.width} px: no tab is wider than the screen`, async ({ page }) => {
    for (const query of ['places=1', 'tab=chat', 'tab=inbox', 'tab=library', 'tab=artifacts', 'tab=plugin:mails', 'thread=demo-site']) {
      await open(page, query, size)
      await expect(page.getByTestId(/^(header-settings|thread-archive)$/).filter({ visible: true }).first()).toBeVisible()
      expect(await page.evaluate(() => document.documentElement.scrollWidth), query).toBeLessThanOrEqual(size.width)
    }
  })
}
