// Settings → Memory: read, correct, add and delete what the assistant remembers.
import { expect, test } from '@playwright/test'

test('memory entries can be corrected, added and deleted', async ({ page }) => {
  await page.goto('/demo?settings=memory')
  const you = page.getByTestId('memory-user')
  const entries = you.getByRole('textbox', { name: 'Eintrag', exact: true })
  await expect(entries).toHaveCount(2)
  await entries.first().fill('Führt eine Webagentur in Graz.')
  await you.getByRole('button', { name: 'Speichern' }).click()
  await expect(you.getByRole('button', { name: 'Speichern' })).toHaveCount(0)
  await expect(entries.first()).toHaveValue('Führt eine Webagentur in Graz.')

  await you.getByRole('textbox', { name: 'Neuer Eintrag' }).fill('Duzt seine Kunden.')
  await you.getByRole('button', { name: 'Hinzufügen' }).click()
  await expect(entries).toHaveCount(3)
  await expect(you.getByRole('textbox', { name: 'Neuer Eintrag' })).toHaveValue('')
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/memory.png` })

  await you.getByRole('button', { name: 'Eintrag entfernen' }).nth(1).click()
  await expect(entries).toHaveCount(2)
  await expect(entries.last()).toHaveValue('Duzt seine Kunden.')
})
