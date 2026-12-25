// Settings → About → What's new (components/settings/ChangelogGroup.tsx): the newest version is open, others
// open with a click, older ones come on demand.
import { expect, test } from '@playwright/test'
import { RELEASES } from '../src/lib/changelog.ts'

const [newest, second] = RELEASES
const oldest = RELEASES[RELEASES.length - 1]
const firstLine = (r: typeof newest) => (r.added ?? r.settings ?? r.fixed)![0][0]

for (const width of [1440, 390]) {
  test(`About lists what each version brought (${width} px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 })
    await page.goto('/demo?settings=about')
    await expect(page.getByTestId(`changelog-${newest.version}`)).toContainText(firstLine(newest))

    const row = page.getByTestId(`changelog-${second.version}`)
    await expect(row).not.toContainText(firstLine(second))
    await row.getByRole('button').click()
    await expect(row).toContainText(firstLine(second))

    await expect(page.getByTestId(`changelog-${oldest.version}`)).toHaveCount(0)
    await page.getByTestId('changelog-all').click()
    await expect(page.getByTestId(`changelog-${oldest.version}`)).toBeVisible()
    await expect(page.getByTestId('changelog-all')).toHaveCount(0)
  })
}
