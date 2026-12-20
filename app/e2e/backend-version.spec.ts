// The "backend is older than the app" hint (components/BackendVersionHint.tsx): the demo backend says
// hello as an older box (/demo?backend=…). With SHOTS_DIR set it writes $SHOTS_DIR/backend-version-<desktop|phone>.png.
import { expect, test } from '@playwright/test'
import APP from '../version.json' with { type: 'json' }

for (const phone of [false, true]) {
  test(`${phone ? 'phone' : 'desktop'}: an older box shows both versions and the update command; Später closes it`, async ({ page }) => {
    if (phone) await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/demo?tab=board&backend=0.12.1')
    const hint = page.getByTestId('backend-version-hint')
    await expect(hint).toBeVisible()
    await expect(hint).toContainText(`App ${APP.version}, Backend 0.12.1`)
    await expect(page.getByTestId('backend-version-command')).toContainText('install.sh | sudo AGENTBOX_UP=1 sh')
    if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/backend-version-${phone ? 'phone' : 'desktop'}.png` })
    await page.getByTestId('backend-version-later').click()
    await expect(hint).toHaveCount(0)
  })
}

test('a backend that names no version is older too; an up to date one shows nothing', async ({ page }) => {
  await page.goto('/demo?tab=board&backend=old')
  await expect(page.getByTestId('backend-version-hint')).toContainText('älter als 0.17.1')
  await page.goto(`/demo?tab=board&backend=${APP.version}`)
  await expect(page.getByText('Landingpage-Build reparieren und deployen').filter({ visible: true }).first()).toBeVisible()
  await expect(page.getByTestId('backend-version-hint')).toHaveCount(0)
})
