// Screen readers on the web app: every control has a name, a role that fits and its state (axe, WCAG 2.1 A and AA).
import { expect, test, type Page } from '@playwright/test'
import { violations } from './axe'
import APP from '../version.json' with { type: 'json' }

for (const [name, path] of [['board', '/demo'], ['chat tab', '/demo?tab=chat'], ['settings', `/demo?backend=${APP.version}&settings=about`], ['ace settings', '/demo?settings=bot'], ['connected boxes', '/demo?backend=1.0.0&team=1&boxes=connected&settings=boxes'], ['setup', `/demo?backend=${APP.version}&setup=chat&intro=seen`], ['sign in', '/signin'], ['link', '/pair']]) for (const colorScheme of ['light', 'dark'] as const) {
  test(`${name}, ${colorScheme}: nothing hidden from screen readers, enough contrast`, async ({ page }) => {
    await page.emulateMedia({ colorScheme })
    await page.goto(path)
    await expect(page.getByTestId(name === 'setup' ? 'step-later' : name === 'sign in' ? 'signin-screen' : name === 'link' ? 'pair-screen' : 'tab-board').first()).toBeVisible()
    await expect(page.locator('html')).toHaveAttribute('lang', 'de')
    expect(await violations(page)).toEqual([])
  })
}

test('introduction: every step reads well, the arrow keys choose how much Ace decides', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/demo?onboarding=1&bot=1')
  for (const step of ['welcome', 'how', 'ace', 'labels', 'notifications', 'ready']) {
    await expect(page.getByTestId(`onboarding-${step}`)).toBeVisible({ timeout: 20_000 })
    if (step === 'ace') {
      const chosen = page.getByRole('radiogroup', { name: 'Wie viel soll ich selbst entscheiden?' }).getByRole('radio', { checked: true })
      await expect(chosen).toHaveText('Normal')
      await chosen.press('ArrowRight')
      await expect(chosen).toHaveText('Voll')
      await expect(chosen).toBeFocused()
      await chosen.press('ArrowRight')
      await expect(chosen).toHaveText('Vorsichtig')
    }
    expect(await violations(page), step).toEqual([])
    if (step !== 'ready') await page.getByTestId('onb-next').click()
  }
})

for (const section of ['ai', 'code', 'apps', 'skills', 'browser']) {
  test(`${section} settings: nothing hidden from screen readers`, async ({ page }) => {
    await page.goto(`/demo?backend=${APP.version}&settings=${section}`)
    await expect(page.getByTestId(`settings-section-${section}`)).not.toContainText('Lädt')
    expect(await violations(page)).toEqual([])
  })
}

test('pages of the setup steps: nothing hidden from screen readers', async ({ page }) => {
  await page.goto(`/demo?backend=${APP.version}&setup=1`)
  for (const id of ['repos', 'accounts', 'browser', 'devices']) {
    await page.getByTestId(`setup-card-${id}`).click()
    await expect(page.getByTestId(`setup-page-${id}`).getByTestId('step-later')).toBeVisible()
    expect(await violations(page), id).toEqual([])
    await page.getByTestId('page-back').click()
  }
})

test('phone: nothing hidden from screen readers', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/demo')
  await expect(page.getByTestId('tab-board')).toBeVisible()
  expect(await violations(page)).toEqual([])
})
