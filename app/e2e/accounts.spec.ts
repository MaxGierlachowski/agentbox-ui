// Settings → Accounts (ADR 0049): two backends on this device. Switching shows only the open one's chats, comes back
// from the cache, survives a reload; late answers of the last account are dropped; adding, renaming and removing.
import { expect, test, type Page } from '@playwright/test'

declare const process: { env: Record<string, string | undefined> }
const SHOTS = process.env.SHOTS_DIR

const T = Math.floor(Date.now() / 1000)
const session = (id: string, title: string) => ({
  id, title, source: 'kanban', system: false, column: 'waiting', autoColumn: 'waiting', override: false, running: false,
  activity: '', initialPrompt: '', createdAt: T - 3600, updatedAt: T - 300, messageCount: 4, test: false, pending: [], paseo: [], paseoNote: '',
})
const HOME = 'http://home.test'
const WORK = 'http://work.test'
const CARDS: Record<string, string> = { [HOME]: 'Urlaub in Kroatien planen', [WORK]: 'Quartalsbericht prüfen' }

/** Two backends, answered by the test; `delay` holds back the board of one of them, `down` refuses it. */
async function backends(page: Page) {
  const state = { delay: {} as Record<string, number>, down: new Set<string>() }
  await page.route(/^http:\/\/(home|work)\.test\//, async (route) => {
    const url = new URL(route.request().url())
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    if (state.down.has(url.origin)) return route.abort()
    if (url.pathname === '/api/events') return route.fulfill({ headers: { ...headers, 'content-type': 'text/event-stream' }, body: 'event: gateway\ndata: {"connected":true}\n\n' })
    if (url.pathname === '/api/sessions' && state.delay[url.origin]) await new Promise((r) => setTimeout(r, state.delay[url.origin]))
    const body = url.pathname === '/api/sessions' ? { sessions: [session('s1', CARDS[url.origin])], nextCursor: null, gateway: true }
      : url.pathname === '/api/quick' ? { items: [], nextCursor: null, profile: null, gateway: true }
      : url.pathname === '/api/inbox' ? { open: [], items: [], unread: 0 }
      : url.pathname === '/api/plugins' ? { plugins: [], viewVersion: 1, enabled: false } : {}
    return route.fulfill({ headers, json: body }).catch(() => {})
  })
  return state
}

/** Signed in to HOME the way the app before accounts stored it. */
const signedIn = (page: Page) => page.addInitScript((target) => {
  localStorage.setItem('hk_onboarded', '1')
  if (!localStorage.getItem('hermes-ui.target') && !localStorage.getItem('hermes-ui.accounts')) localStorage.setItem('hermes-ui.target', target)
}, JSON.stringify({ kind: 'http', baseUrl: HOME, token: 'home-token' }))

const card = (page: Page, origin: string) => page.getByText(CARDS[origin]).filter({ visible: true }).first()
const openAccounts = async (page: Page) => {
  await page.getByTestId('header-settings').click()
  await page.getByTestId('settings-nav-accounts').click()
}
async function addWork(page: Page) {
  await openAccounts(page)
  await page.getByTestId('account-add').click()
  await page.getByTestId('signin-link').click()
  await page.getByTestId('pair-name').fill('Arbeit')
  await page.getByTestId('pair-local').click()
  await page.getByPlaceholder('http://127.0.0.1:8787').fill(WORK)
  await page.getByPlaceholder('AGENTBOX_UI_TOKEN').fill('work-token')
  await page.getByText('Lokal verbinden').click()
  await expect(page).not.toHaveURL(/pair|signin/)
  await expect(card(page, WORK)).toBeVisible()
}

test('add a second account, switch between both, and stay there after a reload', async ({ page }) => {
  const errors: string[] = []
  // Safari reports a request the reload below cuts off as an error of this kind.
  page.on('pageerror', (e) => { if (!e.message.endsWith('due to access control checks.')) errors.push(e.message) })
  await backends(page)
  await signedIn(page)
  await page.goto('/')
  await expect(card(page, HOME)).toBeVisible()
  await addWork(page)
  await expect(card(page, HOME)).toHaveCount(0)

  await openAccounts(page)
  const list = page.getByTestId('settings-accounts')
  await expect(list.getByTestId('account-switch')).toHaveCount(2)
  await expect(list).toContainText('Arbeit')
  await expect(list).not.toContainText('token')
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/accounts-desktop.png` })
  await list.getByRole('button', { name: 'Zu Agentbox wechseln' }).click()
  await expect(card(page, HOME)).toBeVisible()
  await expect(card(page, WORK)).toHaveCount(0)

  // The command palette switches too.
  await page.keyboard.press('ControlOrMeta+k')
  await page.getByText('Zu Arbeit wechseln').click()
  await expect(card(page, WORK)).toBeVisible()
  await page.reload()
  await expect(card(page, WORK)).toBeVisible()
  await expect(card(page, HOME)).toHaveCount(0)
  expect(errors).toEqual([])
})

test('a known account shows at once from its cache; a late answer of the last one never lands in it', async ({ page }) => {
  const net = await backends(page)
  await signedIn(page)
  await page.goto('/')
  await addWork(page)
  await page.waitForTimeout(1500) // the board is written to the cache after a second
  net.delay[HOME] = 3000
  await openAccounts(page)
  await page.getByRole('button', { name: 'Zu Agentbox wechseln' }).click()
  await expect(card(page, HOME)).toBeVisible({ timeout: 1500 })
  // Back before HOME answered: its answer arrives while Arbeit is open.
  await openAccounts(page)
  await page.getByRole('button', { name: 'Zu Arbeit wechseln' }).click()
  await expect(card(page, WORK)).toBeVisible()
  await page.waitForTimeout(3500)
  await expect(card(page, WORK)).toBeVisible()
  await expect(card(page, HOME)).toHaveCount(0)
})

test('a failed sign-in keeps the open account', async ({ page }) => {
  const net = await backends(page)
  net.down.add(WORK)
  await signedIn(page)
  await page.goto('/')
  await expect(card(page, HOME)).toBeVisible()
  await openAccounts(page)
  await page.getByTestId('account-add').click()
  await page.getByTestId('signin-link').click()
  await page.getByTestId('pair-local').click()
  await page.getByPlaceholder('http://127.0.0.1:8787').fill(WORK)
  await page.getByPlaceholder('AGENTBOX_UI_TOKEN').fill('work-token')
  await page.getByText('Lokal verbinden').click()
  await expect(page.getByText('Lokal verbinden')).toBeEnabled()
  await page.getByTestId('signin-back').filter({ visible: true }).click()
  await page.getByTestId('signin-back').filter({ visible: true }).click()
  await page.getByTestId('tab-board').click()
  await expect(card(page, HOME)).toBeVisible()
  await openAccounts(page)
  await expect(page.getByTestId('account-switch')).toHaveCount(1)
})

test('rename an account; removing the open one opens the next, removing the last ends on the sign-in page', async ({ page }) => {
  page.on('dialog', (d) => d.accept())
  await backends(page)
  await signedIn(page)
  await page.goto('/')
  await addWork(page)
  await openAccounts(page)
  await page.getByRole('button', { name: '„Agentbox“ umbenennen' }).click()
  await page.getByTestId('account-rename-input').fill('Privat')
  await page.getByTestId('account-rename-save').click()
  await expect(page.getByRole('button', { name: 'Zu Privat wechseln' })).toBeVisible()
  await page.getByRole('button', { name: '„Arbeit“ entfernen' }).click()
  await expect(page.getByRole('button', { name: 'Privat, aktiv' })).toBeVisible()
  await expect(page.getByTestId('account-switch')).toHaveCount(1)
  await page.getByTestId('tab-board').click()
  await expect(card(page, HOME)).toBeVisible()
  await openAccounts(page)
  await page.getByRole('button', { name: '„Privat“ entfernen' }).click()
  await expect(page).toHaveURL(/signin/)
})

test('an account that cannot be reached offers the others', async ({ page }) => {
  const net = await backends(page)
  await signedIn(page)
  await page.goto('/')
  await addWork(page)
  await page.evaluate(() => indexedDB.deleteDatabase('hermes-cache'))
  net.down.add(WORK)
  await page.reload()
  await page.getByRole('button', { name: 'Zu Agentbox wechseln' }).click()
  await expect(card(page, HOME)).toBeVisible()
})

test('phone: switching from Settings goes to the board of the other account', async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, locale: 'de-DE', baseURL, serviceWorkers: 'block' })
  const page = await ctx.newPage()
  await backends(page)
  await page.addInitScript(([home, work]) => {
    if (localStorage.getItem('hermes-ui.accounts')) return
    const target = (baseUrl: string) => ({ kind: 'http', baseUrl, token: 'x' })
    localStorage.setItem('hermes-ui.target', JSON.stringify(target(work)))
    localStorage.setItem('hermes-ui.accounts', JSON.stringify([{ id: 'home', name: 'Privat', target: target(home) }]))
  }, [HOME, WORK])
  await page.goto('/settings?section=accounts')
  await expect(page.getByTestId('account-switch')).toHaveCount(2)
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/accounts-phone.png` })
  await page.getByRole('button', { name: 'Zu Privat wechseln' }).tap()
  await expect(page).not.toHaveURL(/settings/)
  await expect(card(page, HOME)).toBeVisible()
  await ctx.close()
})
