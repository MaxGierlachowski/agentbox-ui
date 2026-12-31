/// <reference types="node" />
// The menu behind "/" in a chat, against the demo backend (lib/demo-commands.ts): what it lists, filtering, keys and
// taps, and what a command answers. With SHOTS_DIR set, the last test writes
// $SHOTS_DIR/slash-<engine>-<desktop|phone>-<light|dark>-<all|filter|answer>.png.
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect, test, type Browser, type Page } from '@playwright/test'

const TOKEN = 'e2e-slash-token-0123456789abcdef'
const CARD = 'Landingpage-Build reparieren und deployen'
const menu = (page: Page) => page.getByRole('listbox', { name: 'Skills und Befehle' })
const names = (page: Page) => menu(page).getByRole('option').evaluateAll((rows) => rows.map((row) => row.textContent!.match(/^\/[a-z-]+/)![0]))
const chosen = (page: Page) => menu(page).locator('[aria-selected="true"]')
const field = (page: Page) => page.getByPlaceholder('Antworten …', { exact: true })

async function openChat(page: Page) {
  await page.goto('/demo?tab=board')
  await page.getByText(CARD, { exact: true }).filter({ visible: true }).first().click()
  await expect(field(page)).toBeVisible()
}

test('"/" lists shortcuts, skills and commands; typing filters', async ({ page }) => {
  await openChat(page)
  await field(page).fill('/')
  await expect(menu(page)).toBeVisible()
  await expect(menu(page).getByText(/^(Schnellzugriff|Skills|Befehle)$/)).toHaveText(['Schnellzugriff', 'Skills', 'Befehle'])
  expect((await names(page)).slice(0, 3)).toEqual(['/daily-brief', '/wrap-up', '/code-review'])
  await expect(menu(page).getByRole('option').first()).toContainText('Fasst zusammen, was sich seit gestern geändert hat.')
  await field(page).fill('/re')
  expect((await names(page)).slice(0, 2)).toEqual(['/release-notes', '/code-review'])
  await field(page).fill('/srv/app is broken')
  await expect(menu(page)).toHaveCount(0)
})

test('keys: arrows choose, Enter writes the name, the next Enter sends it with further words', async ({ page }) => {
  await openChat(page)
  await field(page).click()
  await page.keyboard.type('/')
  await expect(chosen(page)).toContainText('/daily-brief')
  await page.keyboard.press('ArrowUp')
  await expect(chosen(page)).toContainText('/usage')
  await expect(chosen(page)).toBeInViewport()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await expect(chosen(page)).toContainText('/wrap-up')
  expect(await field(page).getAttribute('aria-activedescendant')).toBe(await chosen(page).getAttribute('id'))
  await page.keyboard.press('Enter')
  await expect(field(page)).toHaveValue('/wrap-up ')
  await expect(menu(page)).toHaveCount(0)
  await page.keyboard.type('only the open tasks')
  await page.keyboard.press('Enter')
  await expect(page.getByText('/wrap-up only the open tasks', { exact: true })).toBeVisible()
  await expect(field(page)).toHaveValue('')
})

test('Escape closes the menu and leaves the chat open; a new "/" opens it again', async ({ page }) => {
  await openChat(page)
  await field(page).click()
  await page.keyboard.type('/w')
  await expect(menu(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(menu(page)).toHaveCount(0)
  await expect(field(page)).toHaveValue('/w')
  await field(page).fill('')
  await page.keyboard.type('/')
  await expect(menu(page)).toBeVisible()
})

test('a command that only answers shows the answer above the field', async ({ page }) => {
  await openChat(page)
  await field(page).click()
  await page.keyboard.type('/status')
  await expect(menu(page)).toBeVisible()
  await page.keyboard.press('Enter')
  const answer = page.getByTestId('command-answer')
  await expect(answer).toContainText('48.000 / 200.000')
  await answer.getByRole('button', { name: 'Schließen' }).click()
  await expect(answer).toHaveCount(0)
})

test('a command that takes no attachment leaves it in the field', async ({ page }) => {
  await openChat(page)
  await field(page).click()
  await page.evaluate(() => {
    const data = new DataTransfer()
    data.items.add(new File(['plan'], 'plan.txt', { type: 'text/plain' }))
    document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  })
  await expect(page.getByText('plan.txt', { exact: true })).toBeVisible()
  await field(page).fill('/status')
  await page.getByRole('button', { name: 'Senden' }).click()
  await expect(page.getByTestId('command-answer')).toContainText('nimmt keine Anhänge an')
  await expect(field(page)).toHaveValue('')
  await expect(page.getByText('plan.txt', { exact: true })).toBeVisible()
})

async function serverWithChat(data: Record<string, unknown> = {}) {
  const { startServer } = await import(pathToFileURL(path.resolve(__dirname, '../../server/test/helpers/server.mjs')).href)
  return startServer({ AGENTBOX_UI_DIR: path.resolve(__dirname, '..', 'dist-web'), AGENTBOX_UI_TOKEN: TOKEN }, { data, sessions: [{ id: 'one', title: 'Invoices', messages: [{ role: 'user', content: 'Check the invoices' }, { role: 'assistant', content: 'They match.' }] }] })
}
async function openInvoices(page: Page, base: string) {
  await page.addInitScript(() => localStorage.setItem('hk_onboarded', '1'))
  await page.goto(`${base}/`)
  await page.getByPlaceholder(/AGENTBOX_UI_TOKEN/).fill(TOKEN)
  await page.getByRole('button', { name: 'Anmelden' }).click()
  await page.getByText('Invoices', { exact: true }).filter({ visible: true }).first().click()
}

// Against the real server; the answer to the message is held back here, as a command that takes its time.
test('while a command runs: what is written meanwhile stays; without an answer the command stays too', async ({ page }) => {
  test.setTimeout(60_000) // starts a server
  const server = await serverWithChat()
  try {
    let answer = () => {}
    let command: object = { name: '/review', output: 'Started' }
    await page.route('**/api/sessions/one/messages', async (route) => {
      await new Promise<void>((resolve) => { answer = resolve })
      await route.fulfill({ json: { command } })
    })
    await openInvoices(page, server.base)
    const send = async (text: string) => {
      const sent = page.waitForRequest('**/api/sessions/one/messages')
      await field(page).fill(text)
      await page.getByRole('button', { name: 'Senden' }).click()
      await sent
    }
    await send('/review')
    await field(page).fill('and then the orders')
    answer()
    await expect(page.getByTestId('command-answer')).toContainText('Started')
    await expect(field(page)).toHaveValue('and then the orders')
    await send('/review')
    await field(page).fill('/review another change')
    answer()
    await expect(field(page)).toBeEnabled()
    await expect(page.getByRole('button', { name: 'Senden' })).toBeEnabled()
    await expect(field(page)).toHaveValue('/review another change')
    command = { name: '/review', output: '', unanswered: true }
    await send('/review again')
    answer()
    await expect(page.getByTestId('command-answer')).toContainText('Keine Antwort erhalten')
    await expect(field(page)).toHaveValue('/review again')
  } finally { await server.stop() }
})

test('a command that did not arrive can only be dismissed, another message can be sent again', async ({ page }) => {
  test.setTimeout(60_000) // starts a server
  const entry = (index: number, text: string, status: string) => ({ id: `00000000-0000-4000-8000-00000000000${index}`, sessionId: 'one', text, status, afterMsgId: 2, afterSeq: 0, attachments: [], ts: Date.now() / 1000 })
  const server = await serverWithChat({ 'board.json': { outbox: [entry(1, '/compact', 'failed'), entry(2, '/review', 'unknown'), entry(3, 'Look again', 'failed')] } })
  try {
    await openInvoices(page, server.base)
    await expect(page.getByText('/compact', { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Erneut senden' })).toHaveCount(1)
    const dismiss = page.getByRole('button', { name: 'Verwerfen' })
    await expect(dismiss).toHaveCount(2)
    // The innermost element with both: the message with its button.
    await page.locator('div').filter({ has: page.getByText('/compact', { exact: true }) }).filter({ has: dismiss }).last().getByRole('button', { name: 'Verwerfen' }).click()
    await expect(page.getByText('/compact', { exact: true })).toHaveCount(0)
    await expect(dismiss).toHaveCount(1)
    await expect(page.getByText('/review', { exact: true })).toBeVisible()
    await expect(page.getByText('Look again', { exact: true })).toBeVisible()
  } finally { await server.stop() }
})

async function phone(browser: Browser, baseURL: string | undefined, colorScheme: 'light' | 'dark' = 'light') {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'de-DE', timezoneId: 'Europe/Berlin', colorScheme, baseURL })
  return { ctx, page: await ctx.newPage() }
}

test('phone: rows of 48 px over the field; a tap writes the name and keeps the keyboard', async ({ browser }, info) => {
  const { ctx, page } = await phone(browser, info.project.use.baseURL)
  await openChat(page)
  await field(page).tap()
  await field(page).fill('/')
  const row = menu(page).getByRole('option').nth(1)
  const [rowBox, menuBox, fieldBox] = [await row.boundingBox(), await menu(page).boundingBox(), await field(page).boundingBox()]
  expect(rowBox!.height).toBeGreaterThanOrEqual(48)
  expect(menuBox!.y).toBeGreaterThanOrEqual(0)
  expect(menuBox!.y + menuBox!.height).toBeLessThanOrEqual(fieldBox!.y)
  await row.tap()
  await expect(field(page)).toHaveValue('/wrap-up ')
  await expect(field(page)).toBeFocused()
  await ctx.close()
})

// ---------- screenshots (SHOTS_DIR) ----------
test('screenshots of the menu', async ({ browser }, info) => {
  test.skip(!process.env.SHOTS_DIR, 'set SHOTS_DIR to write screenshots')
  test.setTimeout(120_000)
  for (const colorScheme of ['light', 'dark'] as const) {
    const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'de-DE', timezoneId: 'Europe/Berlin', colorScheme, baseURL: info.project.use.baseURL })
    for (const [name, { ctx, page }] of Object.entries({ desktop: { ctx: desktop, page: await desktop.newPage() }, phone: await phone(browser, info.project.use.baseURL, colorScheme) })) {
      const shot = async (what: string) => { await page.waitForTimeout(300); await page.screenshot({ path: `${process.env.SHOTS_DIR}/slash-${info.project.name}-${name}-${colorScheme}-${what}.png` }) }
      await openChat(page)
      await field(page).fill('/')
      await expect(menu(page)).toBeVisible()
      await shot('all')
      await field(page).fill('/re')
      await shot('filter')
      await field(page).fill('/status')
      await page.getByRole('button', { name: 'Senden' }).click()
      await expect(page.getByTestId('command-answer')).toBeVisible()
      await shot('answer')
      await ctx.close()
    }
  }
})
