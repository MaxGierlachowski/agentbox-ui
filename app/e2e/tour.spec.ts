// The tour over the real app and the new chat it ends in (components/Tour.tsx, components/chat/ChatPlace.tsx, Ideas.tsx),
// on a box in the demo. With SHOTS_DIR set, every step writes $SHOTS_DIR/tour/<form>-<n>.png.
import { expect, test, type Browser, type Page } from '@playwright/test'
import APP from '../version.json' with { type: 'json' }

declare const process: { env: Record<string, string | undefined> }
const FORMS = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 },
  ipad: { viewport: { width: 820, height: 1180 }, deviceScaleFactor: 2, hasTouch: true },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
} as const
const BOX = `backend=${APP.version}&setup=1&places=1`
const TARGETS = ['tab-board', 'project-switcher', 'setup-cards', 'tab-chat', 'tab-inbox', 'tab-library', 'header-settings', 'new-chat']

async function open(browser: Browser, baseURL: string | undefined, form: keyof typeof FORMS, query: string) {
  const ctx = await browser.newContext({ ...FORMS[form], locale: 'de-DE', baseURL, colorScheme: 'dark', reducedMotion: 'reduce', serviceWorkers: 'block' })
  const page = await ctx.newPage()
  await page.goto(`/demo?${query}`)
  return { ctx, page }
}
const shot = async (page: Page, name: string) => { if (process.env.SHOTS_DIR) { await page.waitForTimeout(500); await page.screenshot({ path: `${process.env.SHOTS_DIR}/tour/${name}.png` }) } }
const step = (page: Page, n: number) => page.getByTestId(`tour-step-${n}`)

for (const form of ['desktop', 'ipad', 'phone'] as const) {
  test(`${form}: eight steps, each beside something in sight, then the new chat with ideas`, async ({ browser, baseURL }) => {
    const { ctx, page } = await open(browser, baseURL, form, `tour=1&${BOX}`)
    const { width, height } = FORMS[form].viewport
    for (const [i, id] of TARGETS.entries()) {
      await expect(step(page, i + 1)).toContainText(`Tour · ${i + 1} von 8`, { timeout: 20_000 })
      const target = id === 'new-chat' ? page.getByRole('button', { name: 'Neuer Chat' }) : page.getByTestId(id)
      await expect(async () => {
        const to = (await target.filter({ visible: true }).first().boundingBox())!
        const mark = (await step(page, i + 1).boundingBox())!
        expect(mark.x).toBeGreaterThanOrEqual(0)
        expect(mark.y).toBeGreaterThanOrEqual(0)
        expect(mark.x + mark.width).toBeLessThanOrEqual(width)
        expect(mark.y + mark.height).toBeLessThanOrEqual(height)
        const apart = mark.y >= to.y + to.height || mark.y + mark.height <= to.y || mark.x >= to.x + to.width || mark.x + mark.width <= to.x
        expect(apart, `${id} is not covered`).toBe(true)
        const near = Math.min(Math.abs(mark.y - to.y - to.height), Math.abs(to.y - mark.y - mark.height), Math.abs(mark.x - to.x - to.width))
        expect(near, `${id} is next to it`).toBeLessThan(24)
      }).toPass({ timeout: 5000 })
      if (form === 'phone' && id === 'setup-cards') await expect(async () => {
        const tab = page.getByRole('tab', { name: /^New/ })
        const pill = (await tab.locator('xpath=../div[1]').boundingBox())!
        expect(Math.abs(pill.x - (await tab.boundingBox())!.x), 'New is the marked column').toBeLessThan(2)
      }).toPass({ timeout: 5000 })
      await shot(page, `${form}-${i + 1}`)
      if (i === 1) await expect(step(page, 2)).toContainText('Deine Repos sind Projekte')
      if (i === 7) await expect(page.getByTestId('tour-next')).toHaveText('Ideen zeigen')
      await page.getByTestId('tour-next').click()
    }
    await expect(page.getByTestId('tour')).toHaveCount(0)
    await expect(page.getByTestId('chat-project')).toHaveText('Standard')
    await expect(page.getByTestId('chat-assistant')).toHaveText('Ace')
    await expect(page.getByTestId('ideas')).toContainText('Ideen aus deinen Projekten')
    await shot(page, `${form}-chat`)
    await ctx.close()
  })
}

test('without a setup card its step is left out; the arrows move, the X stays on the board', async ({ browser, baseURL }) => {
  const { ctx, page } = await open(browser, baseURL, 'desktop', `tour=1&backend=${APP.version}&places=1`)
  await expect(step(page, 1)).toContainText('Tour · 1 von 7', { timeout: 20_000 })
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await expect(step(page, 3)).toContainText('Für schnelle Fragen')
  await page.keyboard.press('ArrowLeft')
  await expect(step(page, 2)).toBeVisible()
  await page.getByTestId('tour-close').click()
  await expect(page.getByTestId('tour')).toHaveCount(0)
  await expect(page.getByPlaceholder('Worum geht es?')).toHaveCount(0)
  expect(await page.evaluate(() => localStorage.getItem('hk_tour'))).toBeNull()
  await ctx.close()
})

test('the steps above the cards are as many as the cards', async ({ page }) => {
  await page.goto(`/demo?backend=${APP.version}&setup=1`)
  const left = page.getByTestId('setup-left')
  await expect(left).toHaveText('Noch 4 Schritte, bis Ace fertig eingerichtet ist')
  // What a step loads can push the button down in the middle of a click, so wait until it stands still.
  const dismissFirst = async () => {
    await page.locator('[data-testid^="setup-card-"]').first().click()
    const button = page.getByTestId('setup-dismiss')
    const top = async () => (await button.boundingBox())?.y
    await expect(async () => {
      const before = await top()
      await page.waitForTimeout(300)
      expect(await top()).toBe(before)
    }).toPass()
    await button.click()
  }
  for (const n of [3, 2, 1]) {
    await dismissFirst()
    await expect(left).toHaveText(n === 1 ? 'Noch 1 Schritt, bis Ace fertig eingerichtet ist' : `Noch ${n} Schritte, bis Ace fertig eingerichtet ist`)
  }
  await dismissFirst()
  await expect(left).toHaveCount(0)
})

for (const form of ['desktop', 'phone'] as const) {
  test(`${form}: an idea brings its project along, and the chat lands there`, async ({ browser, baseURL }) => {
    const { ctx, page } = await open(browser, baseURL, form, `dialog=new-chat&${BOX}`)
    const idea = page.getByTestId('ideas').getByRole('button').filter({ hasText: 'Carrot Tracker' }).first()
    await idea.click()
    await expect(page.getByTestId('chat-project')).toHaveText('Carrot Tracker')
    await expect(page.getByPlaceholder('Worum geht es?')).toHaveValue(/Carrot Tracker/)
    await expect(idea).toHaveAttribute('aria-pressed', 'true')
    // Nothing is sent yet, and another idea may take its place.
    await page.getByTestId('ideas').getByRole('button').filter({ hasText: 'Bunny Zip' }).first().click()
    await expect(page.getByTestId('chat-project')).toHaveText('Bunny Zip')
    await shot(page, `${form}-idea`)
    await page.getByRole('button', { name: 'Senden' }).click()
    await expect(page.getByText('Du findest es in Bunny Zip unter Doing.').first()).toBeVisible()
    await expect(page.getByText('Deine Einrichtungskarten bleiben in Standard.').first()).toBeVisible()
    if (form === 'desktop') {
      await expect(page.getByTestId('project-switcher')).toContainText('Bunny Zip')
      await expect(page.getByTestId('board-column-doing').getByText(/Bunny Zip/).first()).toBeVisible()
    }
    await shot(page, `${form}-landed`)
    await ctx.close()
  })
}

test('an own text is never replaced by an idea', async ({ page }) => {
  await page.goto(`/demo?dialog=new-chat&${BOX}`)
  await page.getByPlaceholder('Worum geht es?').fill('Mein eigener Text')
  await expect(page.getByTestId('ideas').getByRole('button').first()).toBeDisabled()
})

test('another assistant: its label is used, or made when the project has none', async ({ page }) => {
  await page.goto(`/demo?dialog=new-chat&${BOX}`)
  await page.getByTestId('chat-project').click()
  await page.getByRole('menuitem', { name: /^Bunny Zip/ }).click()
  await page.getByTestId('chat-assistant').click()
  await shot(page, 'desktop-assistants')
  await page.getByRole('menuitem', { name: /^frontend/ }).click()
  await expect(page.getByTestId('chat-assistant')).toHaveText('frontend')
  await expect(page.getByTestId('label-pick-Frontend')).toHaveAttribute('aria-checked', 'true')
  await page.getByTestId('label-pick-none').click()
  await expect(page.getByTestId('chat-assistant')).toHaveText('Ace')
  // "Backend" is there as a label without a bot: the new one gets another name.
  await page.getByTestId('chat-assistant').click()
  await page.getByRole('menuitem', { name: /^backend/ }).click()
  await page.getByPlaceholder('Worum geht es?').fill('Räum die Logs auf')
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('board-column-doing').getByTestId('label-chip-backend (Bot)')).toBeVisible()
})
