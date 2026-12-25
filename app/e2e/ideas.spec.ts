// Tasks to start with in a new chat on an agentbox box (components/chat/Ideas.tsx).
import { expect, test } from '@playwright/test'
import APP from '../version.json' with { type: 'json' }

test('a new chat offers ideas and a tap fills in the message', async ({ page }) => {
  await page.goto(`/demo?backend=${APP.version}`)
  await page.getByRole('button', { name: 'Neuer Chat' }).first().click()
  const idea = page.getByTestId('ideas').getByRole('button').first()
  const text = await idea.innerText()
  await idea.click()
  await expect(page.getByPlaceholder('Worum geht es?')).toHaveValue(text)
  await expect(idea).toBeDisabled()
})

test('without agentbox there are no ideas', async ({ page }) => {
  await page.goto('/demo')
  await page.getByRole('button', { name: 'Neuer Chat' }).first().click()
  await expect(page.getByPlaceholder('Worum geht es?')).toBeVisible()
  await expect(page.getByTestId('ideas')).toHaveCount(0)
})
