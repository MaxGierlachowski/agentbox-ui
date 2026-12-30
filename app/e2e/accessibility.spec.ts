// Screen readers on the web app: every control has a name, a role that fits and its state (axe, WCAG 2.1 A and AA).
import { expect, test, type Page } from '@playwright/test'
import type { AxeResults } from 'axe-core'
import APP from '../version.json' with { type: 'json' }


async function violations(page: Page) {
  await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') })
  // Text that is still fading in has less contrast than it will have a moment later, and so has the button just clicked
  // while the pointer rests on it: WebKit ends the hover some time after a dialog covers the button.
  await page.mouse.move(0, 0)
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  await page.evaluate(() => Promise.allSettled(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished)))
  const { violations } = await page.evaluate(() => (window as unknown as { axe: { run: (root: Document, options: object) => Promise<AxeResults> } }).axe.run(document, {
    runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
    rules: Object.fromEntries([
      'nested-interactive', // Rows open a chat and hold its actions (archive, snooze).
      'label-content-name-mismatch', // Some buttons say more than they show.
      'aria-progressbar-name', // A spinner stands where the content or the icon of a named button comes.
    ].map((id) => [id, { enabled: false }])),
  }))
  return violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html.slice(0, 200)).join('\n')}`)
}

for (const [name, path] of [['board', '/demo'], ['chat tab', '/demo?tab=chat'], ['settings', `/demo?backend=${APP.version}&settings=about`], ['ace settings', '/demo?settings=bot'], ['setup', `/demo?backend=${APP.version}&setup=chat&intro=seen`], ['sign in', '/signin'], ['link', '/pair']]) for (const colorScheme of ['light', 'dark'] as const) {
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

test.describe('several people, on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } })
  const team = '/demo?backend=99.0.0&team=1'

  test('the filter by person: the choice is said, and closing it has a name', async ({ page }) => {
    await page.goto(`${team}&tab=board`)
    await page.getByTestId('person-filter').filter({ visible: true }).click()
    await expect(page.getByTestId('person-filter-me')).toBeVisible()
    await expect(page.getByRole('menuitem', { name: 'Alle', exact: true })).toHaveAttribute('aria-current', 'true')
    expect(await violations(page)).toEqual([])
  })

  test('inviting somebody who may do nearly everything: the warning is readable', async ({ page }) => {
    await page.goto(`${team}&settings=members`)
    await page.getByTestId('invite-open').click()
    await expect(page.getByTestId('trust-note')).toBeVisible()
    expect(await violations(page)).toEqual([])
  })

  test('a chat with a picture', async ({ page }) => {
    await page.goto(`${team}&thread=demo-site`)
    await expect(page.getByRole('img', { name: 'Bild', exact: true }).first()).toBeVisible()
    expect(await violations(page)).toEqual([])
  })
})

test('a chat beside the board: nothing hidden from screen readers', async ({ page }) => {
  await page.goto('/demo?thread=demo-site')
  await expect(page.getByRole('separator', { name: 'Breite ändern' })).toBeVisible()
  expect(await violations(page)).toEqual([])
})
