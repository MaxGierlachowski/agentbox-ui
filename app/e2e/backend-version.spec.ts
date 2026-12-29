// The backend is older than the app (components/BackendVersionHint.tsx, lib/box-update.ts): the demo backend says hello
// as an older agentbox (/demo?backend=…) that can update itself. With SHOTS_DIR set it writes
// $SHOTS_DIR/box-update-<offer|progress>-<desktop|phone>.png.
import { expect, test, type Page } from '@playwright/test'
import APP from '../version.json' with { type: 'json' }

const shot = async (page: Page, name: string) => { if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/box-update-${name}.png` }) }
/** "Update" was pressed in the app before it restarted; the demo has no account. */
const pressedUpdate = (page: Page) => page.addInitScript(() => { if (!sessionStorage.seeded) { sessionStorage.seeded = '1'; localStorage.setItem('hk_box_update', '[""]') } })
const hint = (page: Page) => page.getByTestId('backend-version-hint')
const progress = (page: Page) => page.getByTestId('box-update-progress')

for (const phone of [false, true]) {
  const kind = phone ? 'phone' : 'desktop'
  test(`${kind}: one tap updates an older box and shows how far it is, never a command`, async ({ page }) => {
    if (phone) await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/demo?tab=board&backend=0.12.1')
    await expect(hint(page)).toContainText('deine Agentbox noch nicht')
    await expect(hint(page)).not.toContainText('sudo')
    await shot(page, `offer-${kind}`)
    await page.getByTestId('box-update-now').click()
    await expect(progress(page)).toContainText('wird installiert')
    await shot(page, `progress-${kind}`)
    await expect(progress(page)).toContainText('startet neu', { timeout: 10_000 })
    await expect(page.getByText('Deine Agentbox ist aktuell')).toBeVisible({ timeout: 10_000 })
    await expect(progress(page)).toHaveCount(0)
    await expect(hint(page)).toHaveCount(0)
  })
}

test('after "Update" in the app the box follows by itself, once', async ({ page }) => {
  await pressedUpdate(page)
  await page.goto('/demo?tab=board&backend=0.12.1')
  await expect(progress(page)).toBeVisible()
  await expect(page.getByText('Deine Agentbox ist aktuell')).toBeVisible({ timeout: 15_000 })
  expect(await page.evaluate(() => localStorage.getItem('hk_box_update'))).toBe('[]')
})

test('it waits while something works on the box; updating anyway asks first', async ({ page }) => {
  await pressedUpdate(page)
  await page.goto('/demo?tab=board&backend=0.12.1&update=busy')
  await expect(hint(page)).toContainText('sobald Ace und deine Agents fertig sind')
  page.once('dialog', (d) => d.dismiss())
  await page.getByTestId('box-update-now').click()
  await expect(progress(page)).toHaveCount(0)
  page.once('dialog', (d) => d.accept())
  await page.getByTestId('box-update-now').click()
  await expect(progress(page)).toBeVisible()
})

test('"Später" closes the hint', async ({ page }) => {
  await page.goto('/demo?tab=board&backend=0.12.1')
  await page.getByTestId('backend-version-later').click()
  await expect(hint(page)).toHaveCount(0)
})

test('a box that cannot update itself leads to the settings', async ({ page }) => {
  await page.goto('/demo?tab=board&backend=old&update=old')
  await expect(hint(page)).not.toContainText('sudo')
  await page.getByTestId('box-update-help').click()
  await expect(page.getByTestId('settings-section-about')).toBeVisible()
})

test('nothing shows without a newer release for the box, or when it is up to date', async ({ page }) => {
  for (const query of ['backend=0.12.1&update=none', `backend=${APP.version}`]) {
    await page.goto(`/demo?tab=board&${query}`)
    await expect(page.getByText('Landingpage-Build reparieren und deployen').filter({ visible: true }).first()).toBeVisible()
    await page.waitForTimeout(500)
    await expect(hint(page)).toHaveCount(0)
  }
})

for (const width of [390, 1440]) {
  test(`git checkout at ${width}px: start an update chat from the command`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 })
    await page.goto('/demo?tab=board&backend=0.17.1&update=git')
    await expect(page.getByTestId('backend-version-command')).toHaveText('agentbox-ui update')
    await expect(page.getByTestId('backend-version-copy')).toBeVisible()
    await expect(page.getByTestId('backend-version-later')).toBeVisible()
    await shot(page, `git-${width}`)
    await page.getByTestId('backend-version-agent').click({ timeout: 3000 })
    await expect(hint(page)).toHaveCount(0)
    await expect(page.getByText('agentbox-ui update --yes').filter({ visible: true }).first()).toBeVisible()
  })
}
