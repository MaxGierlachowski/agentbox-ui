// Settings → Automations: pause, delete and run what Ace does on a schedule; examples open a new chat.
import { expect, test } from '@playwright/test'

test('automations can be paused and deleted, an example fills in a new chat', async ({ page }) => {
  page.on('dialog', (d) => d.accept())
  await page.goto('/demo?settings=automations')
  await expect(page.getByTestId('automation-r1')).toContainText('Werktags um 08:00')
  await expect(page.getByTestId('automation-r2')).toContainText('zuletzt fehlgeschlagen: timeout')
  await expect(page.getByTestId('automation-r3')).toContainText('Jeden Freitag um 17:00 · pausiert')

  const on = page.getByRole('switch', { name: 'Morgenüberblick' })
  await expect(on).toBeChecked()
  await on.click()
  await expect(on).not.toBeChecked()
  await expect(page.getByTestId('automation-r1')).toContainText('pausiert')
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/automations.png` })

  await page.getByRole('button', { name: 'Wochenbericht löschen' }).click()
  await expect(page.getByTestId('automation-r3')).toHaveCount(0)

  await page.getByTestId('automation-examples').getByRole('button').first().click()
  await expect(page.getByRole('textbox', { name: 'Worum geht es?' }).or(page.getByPlaceholder('Worum geht es?'))).toHaveValue(/jeden Werktag um 8 Uhr/)
})
