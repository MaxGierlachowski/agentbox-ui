// The text size of chats (Settings → General, lib/chat-size.ts): seven steps for this device, kept after a reload.
// Messages, the feed and the message field follow; other pages do not. With SHOTS_DIR set: screenshots.
import { devices, expect, test, type Locator, type Page } from '@playwright/test'

const fontSize = (l: Locator) => l.evaluate((el) => getComputedStyle(el).fontSize)
const reply = (page: Page) => page.getByText(/^Mache ich\. Für den Neuaufbau/).last()
const field = (page: Page) => page.getByPlaceholder('Antworten …', { exact: true })
async function shot(page: Page, name: string) {
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/${name}.png` })
}

async function follows(page: Page, sizes: { initial: number; largest: number; smallest: number }, kind: string) {
  const inChat = async (size: number) => {
    await page.goto('/demo?thread=demo-site')
    await expect.poll(() => fontSize(reply(page))).toBe(`${size}px`)
    expect(await fontSize(field(page))).toBe(`${size}px`)
    await shot(page, `${kind}-chat-${size}`)
  }
  await inChat(sizes.initial)
  for (const size of [sizes.largest, sizes.smallest]) {
    await page.goto('/demo?settings=general')
    await page.getByTestId(`chat-size-${size}`).click()
    await expect.poll(() => fontSize(page.getByTestId('chat-size-sample'))).toBe(`${size}px`)
    await shot(page, `${kind}-settings-${size}`)
    await inChat(size)
    // Nothing of the thread is wider than the screen.
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  }
}

test('desktop: 15 by default, 12 to 18', async ({ page }) => {
  await follows(page, { initial: 15, largest: 18, smallest: 12 }, 'desktop')
})

test.describe('phone', () => {
  const { viewport, hasTouch, isMobile } = devices['iPhone 14']
  test.use({ viewport, hasTouch, isMobile })
  test('phone: 16 by default, 13 to 19', async ({ page }) => {
    await follows(page, { initial: 16, largest: 19, smallest: 13 }, 'phone')
  })
})
