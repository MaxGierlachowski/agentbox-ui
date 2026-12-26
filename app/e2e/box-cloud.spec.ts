// Settings → Subscription & server (components/settings/CloudSection.tsx): only on a box hosted by Agentbox Cloud.
import { expect, test } from '@playwright/test'
import APP from '../version.json' with { type: 'json' }

test('a hosted box leads to its server, subscription and invoices', async ({ page, context }) => {
  await context.route('https://app.example.com/**', (r) => r.fulfill({ body: 'dashboard' }))
  await page.goto(`/demo?backend=${APP.version}&settings=cloud`)
  await expect(page.getByTestId('cloud-dashboard')).toBeVisible()
  await expect(page.getByTestId('cloud-new-box')).toBeVisible()
  const opened = context.waitForEvent('page')
  await page.getByTestId('cloud-billing').click()
  expect((await opened).url()).toContain('to=billing')
})

test('without Agentbox Cloud there is no such section', async ({ page }) => {
  await page.goto('/demo?settings=general')
  await expect(page.getByTestId('settings-nav-about')).toBeVisible()
  await expect(page.getByTestId('settings-nav-cloud')).toHaveCount(0)
})
