// Settings: a self hosted box takes a relay of its own, says why one does not work, and goes back to the public one.
import { expect, test } from '@playwright/test'
import { selfHosted } from './self-hosted'

declare const process: { env: Record<string, string | undefined> }

test('an own relay is checked, saved and given up again', async ({ page }) => {
  const box = await selfHosted(page)
  await page.goto('/')
  await page.getByTestId('header-settings').click()
  await page.getByTestId('settings-nav-connection').click()
  const group = page.getByTestId('relay-group')
  await expect(group).toContainText('Öffentliches Relay')
  await expect(group).not.toContainText(/iroh/i)

  await page.getByTestId('relay-edit').click()
  await page.getByTestId('relay-url').fill('https://refused.example.com')
  await page.getByTestId('relay-check').click()
  await expect(page.getByTestId('relay-note')).toHaveText('Das Relay funktioniert.')
  await page.getByTestId('relay-save').click()
  await expect(page.getByTestId('relay-note')).toContainText('Prüfe den Zugangsschlüssel')
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/relay-refused.png` })
  expect(box.relay).toBeNull()

  await page.getByTestId('relay-token').fill('s3cret')
  await page.getByTestId('relay-save').click()
  await expect(group).toContainText('Verbunden mit refused.example.com')
  expect(box.relay).toEqual({ url: 'https://refused.example.com', token: 's3cret' })

  await page.getByTestId('relay-edit').click()
  await expect(page.getByTestId('relay-token')).toHaveValue('')
  await page.getByTestId('relay-reset').click()
  await expect(group).toContainText('Öffentliches Relay')
  expect(box.relay).toBeNull()
})
