// The desktop app's update notice (components/NewVersionHint.tsx) next to the "backend is older" hint
// (components/BackendVersionHint.tsx): both live at the bottom right, so only one shows at a time. The shell
// (desktop-app/src-tauri) is stubbed: it offers an update, the demo backend says hello as an older box.
import { expect, test } from '@playwright/test'

test('an app update goes first; "Später" then shows that the backend is older', async ({ page }) => {
  await page.clock.install()
  await page.addInitScript(() => {
    let callbackId = 0
    Object.assign(window, {
      __TAURI_INTERNALS__: {
        transformCallback: () => ++callbackId,
        invoke: async (command: string) => command === 'update_check'
          ? { state: 'available', version: '99.0.0', currentVersion: '0.17.1', notes: null, date: null }
          : null,
      },
      __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener: () => {} },
    })
  })
  await page.goto('/demo?tab=board&backend=0.12.1')
  const update = page.getByTestId('app-update-hint')
  const backend = page.getByTestId('backend-version-hint')
  await expect(backend).toBeVisible()
  await page.clock.fastForward(20_000)
  await expect(update).toContainText('Agentbox UI 99.0.0 ist verfügbar')
  await expect(backend).toHaveCount(0)
  await page.getByTestId('app-update-later').click()
  await expect(update).toHaveCount(0)
  await expect(backend).toBeVisible()
})
