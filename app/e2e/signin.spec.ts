// The first page (app/signin.tsx) and joining (app/join.tsx): the Cloud, an own box, the way over the browser, an
// invitation and the question on devices from before the team. The servers and the box are answered by the test, and
// iroh by a stand-in for vendor/iroh-loader.mjs. With SHOTS_DIR set the pages are written there as pictures.
import { expect, test, type Page } from '@playwright/test'
import { connected, DEVICE, invitation, KEY, me, world } from './signin-world'

declare const process: { env: Record<string, string | undefined> }
const SHOTS = process.env.SHOTS_DIR
const shot = (page: Page, name: string) => (SHOTS ? page.screenshot({ path: `${SHOTS}/${name}.png` }) : undefined)

const board = (page: Page) => page.getByText('Urlaub in Kroatien planen').filter({ visible: true }).first()
async function enter(page: Page, login = 'ada@example.com', password = 'right password') {
  await page.getByTestId('signin-login').fill(login)
  await page.getByTestId('signin-password').fill(password)
  await page.getByTestId('signin-password').press('Enter')
}

test('a fresh app asks for mail and password, with the demo and the link as side ways and no jargon', async ({ page }) => {
  await world(page)
  await page.goto('/')
  await expect(page).toHaveURL(/signin$/)
  await expect(page.getByTestId('signin-login')).toBeVisible()
  await expect(page.getByTestId('signin-server')).toContainText('cloud.test')
  await shot(page, 'signin')
  const text = await page.locator('body').innerText()
  expect(text).not.toMatch(/iroh|token|kopp|backend|konto anlegen|registr|preis|kauf/i)
  for (const [id, autocomplete] of [['signin-login', 'username'], ['signin-password', 'current-password']]) await expect(page.getByTestId(id)).toHaveAttribute('autocomplete', autocomplete)

  await page.getByTestId('signin-password').fill('geheim')
  await expect(page.getByTestId('signin-password')).toHaveAttribute('type', 'password')
  await page.getByTestId('signin-password-show').click()
  await expect(page.getByTestId('signin-password')).not.toHaveAttribute('type', 'password')

  await page.getByTestId('signin-link').click()
  await expect(page.getByTestId('pair-link')).toBeVisible()
  await shot(page, 'link')
  await page.getByTestId('signin-back').click()
  await page.getByTestId('signin-demo').click()
  await expect(page.getByText('Demo', { exact: true }).first()).toBeVisible()
})

test('Cloud with one box: straight onto the board, although its door refuses for a moment', async ({ page }) => {
  const w = await world(page)
  w.refuse = 2
  await page.goto('/')
  await enter(page)
  await expect(page.getByText('Angemeldet als Ada')).toBeVisible({ timeout: 15_000 })
  await expect(board(page)).toBeVisible()
  expect(w.asked.signin).toEqual({ login: 'ada@example.com', password: 'right password', device: { irohId: DEVICE, name: expect.any(String), kind: 'laptop' } })
  expect(w.asked.ticket).toEqual({ ticket: 'ticket-1' })
  // The password stays nowhere, and the page comes back signed in.
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain('right password')
  await page.reload()
  await expect(board(page)).toBeVisible()
})

test('Cloud with several boxes: one that is being made cannot be opened', async ({ page }) => {
  const w = await world(page)
  w.boxes = [
    { id: 'b1', name: 'Atelier Nord', team: 'Atelier Nord GmbH', host: 'edge.test', ready: true, ticket: 'ticket-1' },
    { id: 'b2', name: 'Zuhause', team: 'Ada privat', host: 'edge.test', ready: true, ticket: 'ticket-2' },
    { id: 'b3', name: 'Labor', team: 'Atelier Nord GmbH', host: 'edge.test', ready: false, ticket: null },
  ]
  await page.goto('/')
  await enter(page)
  await expect(page.getByTestId('signin-box-b3')).toBeDisabled()
  await shot(page, 'boxes')
  await page.getByTestId('signin-box-b2').click()
  await expect(board(page)).toBeVisible()
  expect(w.asked.ticket).toEqual({ ticket: 'ticket-2' })
})

test('Cloud without a box says what to do, and sells nothing', async ({ page }) => {
  const w = await world(page)
  w.boxes = []
  await page.goto('/')
  await enter(page)
  await expect(page.getByTestId('signin-no-box')).toContainText('noch keine Agentbox')
  await expect(page.getByTestId('signin-no-box')).not.toContainText(/preis|kauf|bestell|€/i)
})

test('what goes wrong is said in words, and the login stays', async ({ page }) => {
  const w = await world(page)
  await page.goto('/')
  await enter(page, 'ada@example.com', 'wrong')
  await expect(page.getByTestId('signin-error')).toHaveText('Mail oder Passwort stimmt nicht.')
  await expect(page.getByTestId('signin-browser-start')).toBeVisible()
  await shot(page, 'wrong-password')
  w.answer = { status: 429, reason: 'wait', retryAfter: '540' }
  await enter(page)
  await expect(page.getByTestId('signin-error')).toHaveText('Zu viele Versuche. In 9 Minuten geht es weiter.')
  w.answer = { status: 409, reason: 'suspended' }
  await enter(page)
  await expect(page.getByTestId('signin-error')).toContainText('gesperrt')
  await expect(page.getByTestId('signin-login')).toHaveValue('ada@example.com')
})

test('an account with a second factor goes over the browser with a code', async ({ page }) => {
  const w = await world(page)
  w.answer = { status: 400, reason: 'browser' }
  await page.goto('/')
  await enter(page)
  await expect(page.getByTestId('signin-code')).toHaveAttribute('aria-label', 'Dein Code: 4 8 1 7')
  await shot(page, 'browser')
  const [popup] = await Promise.all([page.waitForEvent('popup'), page.getByTestId('signin-browser-open').click()])
  await popup.close()
  await expect(page.getByText('Warte auf deine Bestätigung')).toBeVisible()
  w.confirmed = true
  await expect(board(page)).toBeVisible({ timeout: 15_000 })
  // Only the hash went out first, the secret itself with the pick up.
  expect(w.asked.start).toMatchObject({ device: { irohId: DEVICE }, challenge: expect.stringMatching(/^[\w-]{43}$/) })
  expect(w.asked.finish).toMatchObject({ id: 'r1', verifier: expect.stringMatching(/^[\w-]{43,128}$/) })
})

test('an own server: checked before it is taken, kept for next time', async ({ page }) => {
  const w = await world(page)
  await page.goto('/')
  await page.getByTestId('signin-server-change').click()
  const address = page.getByTestId('signin-server-address')
  await address.fill('http://box.test')
  await address.press('Enter')
  await expect(page.getByTestId('signin-error')).toContainText('Das ist keine Adresse')
  await address.fill('shop.test')
  await address.press('Enter')
  await expect(page.getByTestId('signin-error')).toContainText('keine Agentbox')
  await address.fill('https://Box.test/')
  await address.press('Enter')
  await expect(page.getByTestId('signin-server')).toContainText('Werkstatt')
  await page.getByTestId('signin-forgot').click()
  await expect(page.getByTestId('signin-forgot-text')).toContainText('sudo agentbox reset-owner')
  await shot(page, 'own-server')
  await page.reload()
  await expect(page.getByTestId('signin-server')).toContainText('box.test')
  await enter(page, 'ada')
  await expect(board(page)).toBeVisible()
  expect(w.asked.ticket).toBeUndefined()

  // Its domain leads back into this account, not to the sign-in page.
  await page.goto('about:blank')
  await page.goto('/#server=box.test')
  await expect(board(page)).toBeVisible()
  await expect(page).not.toHaveURL(/signin|server/)
})

test('the domain of a box fills in the server', async ({ page }) => {
  await world(page)
  await page.goto('/#server=box.test')
  await expect(page.getByTestId('signin-server')).toContainText('Werkstatt')
})

test('an invitation: name, login and password, then onto the board as this person', async ({ page }) => {
  const w = await world(page)
  await page.goto(`/${invitation}`)
  await expect(page.getByTestId('join-screen')).toContainText('Willkommen bei Werkstatt')
  // The way in is in no address and no storage.
  expect(page.url()).not.toContain('invite')
  expect(await page.evaluate(() => JSON.stringify(localStorage) + JSON.stringify(history.state))).not.toContain(KEY)
  await page.getByTestId('join-password').fill('too short')
  await expect(page.getByTestId('join-submit')).toBeDisabled()
  await page.getByTestId('join-login').fill('taken@example.com')
  await page.getByTestId('join-password').fill('a long password')
  await page.getByTestId('join-submit').click()
  await expect(page.getByTestId('signin-error')).toContainText('schon jemand')
  await page.getByTestId('join-login').fill('Ben@example.com')
  await shot(page, 'join')
  await page.getByTestId('join-submit').click()
  await expect(page.getByTestId('join-server')).toHaveText('box.test')
  await shot(page, 'joined')
  await page.getByTestId('join-open').click()
  await expect(board(page)).toBeVisible()
  expect(w.asked.redeem).toEqual({ code: 'code-1', name: 'Ben', login: 'ben@example.com', password: 'a long password', device: { irohId: DEVICE, name: expect.any(String), kind: 'laptop' } })
  expect(w.keys.join).toEqual(new Set([KEY]))
  expect(w.keys.app).toEqual(new Set(['own']))
})

test('joining says what is wrong with a login once the field is left', async ({ page }) => {
  await world(page)
  await page.goto(`/${invitation}`)
  const problem = page.getByText(/ohne Leerzeichen/)
  await page.getByTestId('join-login').fill('Tim Müller')
  await expect(problem).toHaveCount(0)
  await page.getByTestId('join-password').click()
  await expect(problem).toBeVisible()
  await page.getByTestId('join-login').fill('tim')
  await expect(problem).toHaveCount(0)
})

test('the page for links: a backend on this machine is a way for developers, folded', async ({ page }) => {
  await world(page)
  await page.goto('/pair')
  await expect(page.getByTestId('pair-link')).toBeVisible()
  expect(await page.locator('body').innerText()).not.toMatch(/token|cors|backend/i)
  await page.getByTestId('pair-local').click()
  await expect(page.getByPlaceholder('http://127.0.0.1:8787')).toBeVisible()
})

test.describe('in English', () => {
  test.use({ locale: 'en-GB' })
  test('a link that no longer works leads on with "Next"', async ({ page }) => {
    const w = await world(page)
    w.join = { status: 410, reason: 'used' }
    await page.goto(`/${invitation}`)
    await expect(page.getByTestId('join-leave')).toHaveText('Next')
  })
})

test('a used invitation says so, and the account from before opens again', async ({ page }) => {
  const w = await world(page)
  await connected(page)
  w.join = { status: 410, reason: 'used' }
  await page.goto('/')
  await expect(board(page)).toBeVisible()
  await page.evaluate((link) => { location.hash = link }, invitation)
  await expect(page.getByTestId('join-gone')).toContainText('schon benutzt')
  await page.getByTestId('join-leave').click()
  await expect(board(page)).toBeVisible()
})

test('an invitation pasted as a link works too', async ({ page }) => {
  await world(page)
  await page.goto('/pair')
  await page.getByTestId('pair-link').fill(`https://app.example.com/${invitation}`)
  await page.getByTestId('pair-submit').click()
  await expect(page.getByTestId('join-screen')).toBeVisible()
})

test('a link of a kind this version does not know says so instead of asking for a password', async ({ page }) => {
  await world(page)
  await page.goto(`/#iroh=${'b'.repeat(64)}&later=1`)
  await expect(page.getByTestId('pair-screen')).toContainText('die App kennt ihn noch nicht')
  expect(page.url()).not.toContain('later')
  await expect(page.getByTestId('signin-password')).toHaveCount(0)
})

test('a link for a new password leads to signing in with it', async ({ page }) => {
  const w = await world(page)
  w.offer = { ...w.offer, kind: 'password', name: 'Ada' }
  await page.goto(`/${invitation}`)
  await page.getByTestId('join-password').fill('another long one')
  await page.getByTestId('join-submit').click()
  await expect(page.getByTestId('signin-login')).toBeVisible()
  expect(w.asked.password).toEqual({ code: 'code-1', password: 'another long one' })
})

test.describe('a device from before the team', () => {
  test('"Ja" keeps the person and asks never again', async ({ page }) => {
    const w = await world(page)
    w.me = { ...me, device: { id: 'd1', name: 'Mac', confirmed: false } }
    await connected(page)
    await page.goto('/')
    await expect(page.getByTestId('device-question')).toContainText('Bist du Ada?')
    await shot(page, 'question')
    await page.getByTestId('device-question-yes').click()
    await expect(page.getByTestId('device-question')).toHaveCount(0)
    expect(w.asked.confirm).toEqual({ json: {} })
    await page.reload()
    await expect(board(page)).toBeVisible()
    await expect(page.getByTestId('device-question')).toHaveCount(0)
  })

  test('"Nein" signs in as somebody else; closed, it asks again on the next start', async ({ page }) => {
    const w = await world(page)
    w.me = { ...me, device: { id: 'd1', name: 'Mac', confirmed: false } }
    await connected(page)
    await page.goto('/')
    await page.getByTestId('device-question-close').click()
    await expect(page.getByTestId('device-question')).toHaveCount(0)
    await page.reload()
    await page.getByTestId('device-question-no').click()
    await expect(page.getByTestId('device-question')).toContainText('Bitte Ada um eine Einladung')
    await enter(page, 'ben', 'wrong')
    await expect(page.getByTestId('signin-error')).toBeVisible()
    await enter(page, 'ben')
    await expect(page.getByTestId('device-question')).toHaveCount(0)
    expect(w.asked.person).toMatchObject({ login: 'ben', device: { irohId: DEVICE } })
  })
})
