// Open parts of the box's setup as cards in the board's first column (components/setup/SetupCards.tsx), and the
// introduction in the middle of the setup (/onboarding?setup=1).
import { expect, test } from '@playwright/test'
import APP from '../version.json' with { type: 'json' }

const DEMO = `/demo?backend=${APP.version}&setup=1`

for (const [form, viewport] of Object.entries({ desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } })) {
  test(`${form}: an open part is a card with its own view and can be put away`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await page.goto(DEMO)
    if (form === 'phone') await page.getByRole('tab', { name: /^New Task/ }).click()
    const cards = page.getByTestId('setup-cards')
    await expect(cards.getByRole('button')).toHaveCount(4)
    if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/setup-${form}-board.png` })
    await page.getByTestId('setup-card-repos').click()
    const view = page.getByTestId('setup-view')
    await expect(view.getByText('Deine Repositories werden Projekte in Agentbox')).toBeVisible()
    await page.waitForTimeout(400)
    if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/setup-${form}-view.png` })
    await page.getByTestId('setup-dismiss').click()
    await expect(view).toHaveCount(0)
    await expect(cards.getByRole('button')).toHaveCount(3)
    await expect(page.getByTestId('setup-card-repos')).toHaveCount(0)
  })
}

test('a box with nothing open shows no setup cards', async ({ page }) => {
  await page.goto(`/demo?backend=${APP.version}`)
  await expect(page.getByTestId('board-columns')).toBeVisible()
  await expect(page.getByTestId('setup-cards')).toHaveCount(0)
})
