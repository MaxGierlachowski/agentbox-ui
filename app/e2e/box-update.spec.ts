// Settings → About on an agentbox box (components/settings/BoxUpdateGroup.tsx): the demo backend says hello
// as an agentbox install and offers one newer release; "Jetzt updaten" runs a short fake update.
import { expect, test } from '@playwright/test'
import APP from '../version.json' with { type: 'json' }

test('an agentbox box shows its version and updates from About', async ({ page }) => {
  page.on('dialog', (d) => d.accept())
  await page.goto(`/demo?backend=${APP.version}&settings=about`)
  const row = page.getByTestId('box-update')
  await expect(row).toContainText('Version 0.1.0-rc.7 ist verfügbar.')
  await page.getByTestId('box-update-start').click()
  await expect(row).toContainText('Update läuft')
  await expect(row).toContainText('Aktuell', { timeout: 15_000 })
  await expect(page.getByTestId('box-update-start')).toHaveCount(0)
})

test('a box can update itself at night', async ({ page }) => {
  await page.goto(`/demo?backend=${APP.version}&settings=about`)
  const auto = page.getByTestId('box-update-auto')
  await expect(auto).not.toBeChecked()
  await auto.click()
  await expect(auto).toBeChecked()
  // The box kept it: still on after leaving the section.
  await page.getByTestId('settings-nav-usage').click()
  await page.getByTestId('settings-nav-about').click()
  await expect(auto).toBeChecked()
})

test('without agentbox there is no box update', async ({ page }) => {
  await page.goto('/demo?settings=about')
  await expect(page.getByTestId('settings-section-about')).toBeVisible()
  await expect(page.getByTestId('box-update')).toHaveCount(0)
})
