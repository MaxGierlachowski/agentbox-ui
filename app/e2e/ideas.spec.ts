// Tasks to start with in a new chat on an agentbox box (components/chat/Ideas.tsx).
import { expect, test } from '@playwright/test'
import APP from '../version.json' with { type: 'json' }

test('a new chat offers ideas and a tap fills in the message, another tap replaces it', async ({ page }) => {
  await page.goto(`/demo?backend=${APP.version}`)
  await page.getByRole('button', { name: 'Neuer Chat' }).first().click()
  const ideas = page.getByTestId('ideas').getByRole('button')
  for (const i of [0, 1]) {
    const text = (await ideas.nth(i).innerText()).split('\n')[0]
    await ideas.nth(i).click()
    await expect(page.getByPlaceholder('Worum geht es?')).toHaveValue(text)
    await expect(ideas.nth(i)).toHaveAttribute('aria-pressed', 'true')
  }
})

test('without agentbox there are no ideas', async ({ page }) => {
  await page.goto('/demo')
  await page.getByRole('button', { name: 'Neuer Chat' }).first().click()
  await expect(page.getByPlaceholder('Worum geht es?')).toBeVisible()
  await expect(page.getByTestId('ideas')).toHaveCount(0)
})

test('phone: everything of a new chat fits above the keyboard, ideas leave for an own text', async ({ page }) => {
  // The app's height on a 390 x 844 phone with its keyboard open.
  await page.setViewportSize({ width: 390, height: 508 })
  await page.goto(`/demo?backend=${APP.version}&setup=1&places=1`)
  await page.getByRole('button', { name: 'Neuer Chat' }).click()
  const field = page.getByPlaceholder('Worum geht es?')
  await expect(field).toBeFocused()
  await expect(field).toBeInViewport({ ratio: 1 })
  await expect(page.getByTestId('model-picker')).toBeInViewport({ ratio: 1 })
  await expect(page.getByTestId('ideas').getByRole('button').first()).toBeInViewport({ ratio: 1 })
  await field.fill('Eigene Aufgabe')
  await expect(page.getByTestId('ideas')).toHaveCount(0)
})
