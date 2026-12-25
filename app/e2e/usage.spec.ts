// Settings → Usage: this month's cost and the amount at which the owner gets a notice.
import { expect, test } from '@playwright/test'

test('the owner sets the monthly amount for a notice', async ({ page }) => {
  await page.goto('/demo?settings=usage')
  const month = page.getByTestId('usage-month')
  await expect(month).toContainText('$14.60')
  const limit = page.getByTestId('usage-limit')
  await expect(limit).toHaveValue('25')
  await limit.fill('0')
  await limit.press('Enter')
  await expect(month).toContainText('Bitte einen Betrag über 0 eingeben.')
  await limit.fill('12,50')
  const saved = page.waitForFunction(() => !document.body.textContent?.includes('Bitte einen Betrag'))
  await limit.press('Enter')
  await saved
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/usage-limit.png` })
})
