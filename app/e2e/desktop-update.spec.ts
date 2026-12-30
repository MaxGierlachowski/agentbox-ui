// The desktop app's update notice (components/NewVersionHint.tsx) next to the "backend is older" hint
// (components/BackendVersionHint.tsx): both live at the bottom right, so only one shows at a time. The shell
// (desktop-app/src-tauri) is stubbed: it offers an update, the demo backend says hello as an older box.
import { expect, test } from '@playwright/test'

async function desktop(page: import('@playwright/test').Page) {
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
}

test('the desktop shell offers local playback without car mode', async ({ page }) => {
  await desktop(page)
  await page.addInitScript(() => {
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: class {} })
    Object.defineProperty(window, 'speechSynthesis', { value: {
      getVoices: () => [{ lang: 'de', localService: true }],
      speak: () => { document.title = 'playing' }, cancel: () => {},
    } })
  })
  await page.goto('/demo?settings=general')
  await expect(page.getByTestId('car-mode')).toHaveCount(0)
  await expect(page.getByTestId('local-speech')).toHaveAttribute('aria-selected', 'true')
  await page.goto('/demo?thread=demo-site')
  await page.getByRole('button', { name: 'Vorlesen', exact: true }).first().click()
  await expect(page).toHaveTitle('playing')
})

test('an app update goes first; "Später" then shows that the backend is older', async ({ page }) => {
  await page.clock.install()
  await desktop(page)
  await page.goto('/demo?tab=board&backend=0.12.1')
  const update = page.getByTestId('app-update-hint')
  const backend = page.getByTestId('backend-version-hint')
  await expect(backend).toBeVisible()
  await page.clock.fastForward(20_000)
  await expect(update).toContainText('Agentbox 99.0.0 ist verfügbar')
  await expect(backend).toHaveCount(0)
  await page.getByTestId('app-update-later').click()
  await expect(update).toHaveCount(0)
  await expect(backend).toBeVisible()
})
