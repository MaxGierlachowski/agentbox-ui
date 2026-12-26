// The ways from a box's settings to its owner's Agentbox account (components/settings/AccountLinks.tsx): only on a
// box hosted by Agentbox Cloud.
import { expect, test, type Page } from '@playwright/test'
import APP from '../version.json' with { type: 'json' }

const PAGES = { dashboard: 'boxes', access: 'access', billing: 'billing', account: 'account' }
const go = (page: Page, href: string) => page.evaluate((h) => { history.pushState(null, '', h); dispatchEvent(new PopStateEvent('popstate')) }, href)

for (const [form, viewport] of Object.entries({ desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } })) {
  test(`${form}: a hosted box leads to boxes, access, billing and account, outside the app`, async ({ page, context }) => {
    await context.route('https://app.example.com/**', (r) => r.fulfill({ body: 'account' }))
    await page.setViewportSize(viewport)
    await page.goto(`/demo?backend=${APP.version}&setup=1`)
    await page.getByTestId('header-settings').click()
    for (const [id, to] of Object.entries(PAGES)) {
      const opened = context.waitForEvent('page')
      await page.getByTestId(`account-${id}`).click()
      expect((await opened).url()).toContain(`to=${to}`)
    }
    if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/settings-${form}.png`, fullPage: true })
  })
}

test('the old address of these links opens the overview', async ({ page }) => {
  await page.goto(`/demo?backend=${APP.version}`)
  await expect(page.getByTestId('board-columns')).toBeVisible()
  await go(page, '/settings?section=cloud')
  await expect(page.getByTestId('settings-section-overview')).toBeVisible()
})

test('what is still to set up is called like its card, opens its page and leads back', async ({ page }) => {
  await page.goto(`/demo?backend=${APP.version}&setup=1&settings=overview`)
  await expect(page.getByTestId('open-step-repos')).toContainText('Code verbinden')
  await expect(page.getByTestId('open-step-repos')).toContainText('Etwa 2 Min.')
  await page.getByTestId('open-step-repos').click()
  await expect(page.getByTestId('setup-page-repos')).toBeVisible()
  await page.goBack()
  await expect(page.getByTestId('settings-section-overview')).toBeVisible()
})

test('without Agentbox Cloud nothing mentions the account', async ({ page }) => {
  await page.goto('/demo?settings=overview')
  await expect(page.getByTestId('settings-box')).toBeVisible()
  for (const s of ['overview', 'usage', 'devices', 'connection', 'about']) {
    await page.getByTestId(`settings-nav-${s}`).click()
    await expect(page.getByTestId(`settings-section-${s}`)).toBeVisible()
    await expect(page.getByTestId('settings-shell')).not.toContainText('Agentbox Konto')
  }
})
