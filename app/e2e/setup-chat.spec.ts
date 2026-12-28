// The setup as a talk with Ace (app/setup.tsx, components/setup) on the demo's box (lib/demo-box.ts).
import { expect, test, type Page } from '@playwright/test'
import APP from '../version.json' with { type: 'json' }

const CHAT = `/demo?backend=${APP.version}&setup=chat&intro=seen`
const FORMS = { desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } }
const step = (page: Page, id: string) => page.getByTestId(`chat-step-${id}`)
const done = (page: Page, id: string) => page.getByTestId(`chat-done-${id}`)
const cell = (page: Page, repo: string, skill: string) => page.getByTestId(`skill-${repo}-${skill}`)
const later = (page: Page, id: string) => step(page, id).getByTestId('step-later').click()
const go = (page: Page, id: string) => step(page, id).getByTestId('step-action').click()
const shot = async (page: Page, name: string) => { if (process.env.SHOTS_DIR) { await page.waitForTimeout(500); await page.screenshot({ path: `${process.env.SHOTS_DIR}/${name}.png` }) } }

async function signIn(page: Page) {
  const popup = page.waitForEvent('popup')
  await page.getByTestId('ai-plan').click()
  await (await popup).close()
  await page.getByTestId('ai-code-input').fill('good-code')
  await page.getByTestId('ai-code-send').click()
  await expect(done(page, 'ai')).toContainText('Ace denkt mit Claude Opus 5', { timeout: 15_000 })
}

test.beforeEach(({ context }) => context.route('https://auth.example.com/**', (r) => r.fulfill({ body: 'sign in' })))

const choose = async (page: Page, picker: string, name: string) => { await page.getByTestId(picker).click(); await page.getByRole('menuitem', { name, exact: true }).click() }

const ROLES = ['developer', 'finance', 'founder-ops', 'support', 'designer-marketer', 'personal']
for (const [form, viewport] of Object.entries(FORMS)) {
  for (const role of ROLES) {
    test(`${form}: ${role} from the first question to the board`, async ({ page }) => {
      test.setTimeout(90_000)
      await page.setViewportSize(viewport)
      await page.goto(CHAT)
      await expect(step(page, 'ai')).toBeVisible()
      await shot(page, `${form}-${role}-1-ai`)
      await signIn(page)

      await step(page, 'you').getByTestId('you-name').fill('Mara')
      await page.getByTestId(`role-${role}`).click()
      await shot(page, `${form}-${role}-2-you`)
      await go(page, 'you')
      await page.getByTestId('autonomy-normal').click()
      await shot(page, `${form}-${role}-2-autonomy`)
      await go(page, 'autonomy')

      if (role === 'developer') {
        await page.getByTestId('git-github').click()
        await expect(page.getByTestId('git-code')).toHaveText('DEMO-1234')
        await shot(page, `${form}-${role}-3-code`)
        await expect(page.getByText('Eigener Schlüssel dieser Agentbox bei GitHub hinterlegt')).toBeVisible({ timeout: 15_000 })
        await page.getByTestId('repo-webshop').click()
        await shot(page, `${form}-${role}-4-projects`)
        await go(page, 'repos')
        await expect(done(page, 'repos')).toContainText('mara/webshop', { timeout: 15_000 })
      } else {
        await page.getByTestId('found-mcp.gmail').getByRole('button').first().click()
        await page.getByTestId('entry-website').click()
        await page.getByTestId('website-open').click()
        await shot(page, `${form}-${role}-3-apps`)
        await page.getByTestId('website-done').click()
        await go(page, 'accounts')
        await expect(done(page, 'accounts')).toContainText('Im Browser deiner Agentbox angemeldet')
      }

      if (role === 'developer') await expect(page.getByTestId('skills-reading')).toHaveCount(0, { timeout: 15_000 })
      await expect(step(page, 'toolkit').getByRole('checkbox', { checked: true }).first()).toBeVisible()
      const skill = { developer: 'Code Review', finance: 'Tabellen', 'founder-ops': 'Wettbewerber', support: 'Freundliche Antworten', 'designer-marketer': 'Redaktionsplan', personal: 'Reisen planen' }[role]!
      await shot(page, `${form}-${role}-5-skills`)
      await go(page, 'toolkit')
      await expect(step(page, 'routines')).toBeVisible({ timeout: 15_000 })
      await choose(page, 'routine-0-hour', '07')
      await choose(page, 'routine-0-minute', '15')
      await shot(page, `${form}-${role}-6-routines`)
      await go(page, 'routines')

      if (form === 'desktop') await expect(page.getByTestId('phone-qr')).toBeVisible()
      else await expect(page.getByTestId('phone-open')).toBeVisible()
      await shot(page, `${form}-${role}-7-phone`)
      await expect(page.getByTestId('phone-paired')).toBeVisible({ timeout: 15_000 })
      await go(page, 'devices')

      await expect(page.getByTestId('chat-summary')).toBeVisible()
      await expect(page.getByText(/auf deinem Board/i)).toHaveCount(0)
      await expect(page.getByTestId('chat-input')).toHaveCount(0)
      await expect(page.getByTestId('setup').getByRole('button')).toHaveCount(1)
      await expect(page.getByTestId('chat-announce')).toContainText('studio ist eingerichtet.')
      await expect(page.getByTestId('summary-toolkit')).toContainText(skill)
      await expect(page.getByTestId('summary-routines')).toContainText('um 07:15')
      await shot(page, `${form}-${role}-8-end`)
      await page.getByTestId('chat-board').click()
      await expect(page.getByTestId('setup')).toHaveCount(0)
      await expect(page.getByText('Überspringen').first()).toBeVisible() // the tab tour
    })
  }
}

test('one click leads to the board, and every open part is exactly one card', async ({ page }) => {
  await page.goto(CHAT)
  await page.getByTestId('chat-skip').click()
  await expect(page.getByTestId('board-columns')).toBeVisible()
  const cards = page.getByTestId('setup-cards').getByRole('button')
  await expect(cards).toHaveCount(9)
  for (const id of ['ai', 'you', 'repos', 'accounts', 'toolkit', 'soul', 'routines', 'browser', 'devices']) await expect(page.getByTestId(`setup-card-${id}`)).toHaveCount(1)
})

test('without an AI every other step works, and Ace says what is missing', async ({ page }) => {
  await page.goto(CHAT)
  await expect(step(page, 'ai')).toBeVisible()
  await page.getByTestId('chat-input').fill('Was kannst du?')
  await page.getByTestId('chat-send').click()
  await expect(page.getByText(/Antworten kann ich erst, wenn eine KI verbunden ist\. Melde/)).toBeVisible()
  await expect(page.getByTestId('chat-input')).toBeFocused()
  await page.keyboard.type('Hallo?')
  await page.keyboard.press('Enter')
  await expect(page.getByText('Hallo?', { exact: true })).toBeVisible()
  await expect(page.getByTestId('chat-input')).toBeFocused()
  await later(page, 'ai')
  await expect(done(page, 'ai')).toContainText('Auf deinem Board: KI')
  await expect(step(page, 'you')).toBeVisible()
  await page.getByTestId('chat-input').fill('Ich bin Mara und mache die Buchhaltung')
  await page.getByTestId('chat-input').press('Enter')
  await expect(done(page, 'you')).toContainText('Mara, Finanzen')
  await later(page, 'autonomy')
  await expect(step(page, 'accounts')).toBeVisible()
  await page.getByTestId('chat-input').fill('später')
  await page.getByTestId('chat-input').press('Enter')
  await go(page, 'toolkit')
  await expect(step(page, 'routines')).toContainText('sobald eine KI verbunden ist', { timeout: 15_000 })
  await page.getByTestId('routine-switch-0').click()
  await go(page, 'routines')
  await later(page, 'devices')
  await expect(page.getByTestId('chat-summary')).toBeFocused()
  await expect(page.getByTestId('summary-routines')).toContainText('Im Moment keine Routinen')
  await expect(page.getByTestId('summary-ai')).toHaveText('KISpäter, wartet als Karte')
  await page.getByTestId('chat-board').click()
  await expect(page.getByTestId('setup-cards').getByRole('button')).toHaveCount(5) // ai, accounts, soul, browser, devices
})

test('the sign in opens a new tab, a wrong code and a cancel lead back', async ({ page }) => {
  await page.goto(CHAT)
  const popup = page.waitForEvent('popup')
  await page.getByTestId('ai-plan').click()
  await expect(await popup).toHaveURL('https://auth.example.com/claude')
  await page.getByTestId('ai-code-input').fill('wrong-code')
  await page.getByTestId('ai-code-send').click()
  await expect(page.getByTestId('step-problem')).toContainText('Der Code hat nicht funktioniert')
  await page.getByTestId('ai-plan').click()
  await expect(page.getByTestId('ai-code-input')).toBeVisible() // until then the button below it still moves
  await page.getByTestId('ai-cancel').click()
  await expect(page.getByTestId('ai-plan')).toBeVisible()
  await expect(page.getByTestId('step-problem')).toHaveCount(0)
})

test('a cancel before the box has the address stays a cancel', async ({ page }) => {
  await page.goto(CHAT)
  await expect(page.getByTestId('ai-plan')).toBeVisible()
  // Both clicks inside the page, faster than the box answers.
  await page.evaluate(async () => {
    const find = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)
    find('ai-plan')!.click()
    while (!find('ai-cancel')) await new Promise(requestAnimationFrame)
    find('ai-cancel')!.click()
  })
  await page.waitForTimeout(600)
  await expect(page.getByTestId('ai-plan')).toBeVisible()
  await expect(page.getByTestId('ai-code')).toHaveCount(0)
})

test('where Ace needs an API key he asks for that, and a refused key is explained in German', async ({ page }) => {
  await page.goto(CHAT.replace('setup=chat', 'setup=key'))
  await expect(page.getByTestId('chat-announce')).toContainText('Zum Denken brauche ich einen API Schlüssel.')
  await page.getByTestId('ai-key-input').fill('sk-ant-invalid')
  await page.getByTestId('ai-key-save').click()
  await expect(page.getByTestId('step-problem')).toContainText('Anthropic hat diesen Schlüssel abgelehnt.')
  await page.getByTestId('ai-key-input').fill('sk-ant-good')
  await page.getByTestId('ai-key-save').click()
  await expect(done(page, 'ai')).toContainText('Ace denkt mit', { timeout: 15_000 })
})

test('an answer that failed says why', async ({ page }) => {
  await page.goto(CHAT)
  await signIn(page)
  await page.getByTestId('chat-input').fill('Was ist mit dem Limit?')
  await page.getByTestId('chat-send').click()
  await expect(page.getByTestId('step-problem')).toContainText('Dein KI Tarif hat sein Limit erreicht.', { timeout: 10_000 })
  await expect(page.getByTestId('step-problem').getByRole('button', { name: 'Nochmal versuchen' })).toBeVisible()
})

test('what was left for later or done can be changed in the chat', async ({ page }) => {
  await page.goto(CHAT)
  await later(page, 'ai')
  await page.getByTestId('role-personal').click()
  await go(page, 'you')
  await page.getByTestId('chat-change-you').click()
  await page.getByTestId('role-developer').click()
  await go(page, 'you')
  await expect(done(page, 'you')).toContainText('Software')
  await later(page, 'autonomy')
  await expect(step(page, 'repos')).toBeVisible()
})

test('Bitbucket: the owner adds the key and checks it', async ({ page }) => {
  await page.goto(CHAT)
  await later(page, 'ai')
  await page.getByTestId('role-developer').click()
  await go(page, 'you')
  await later(page, 'autonomy')
  await page.getByTestId('git-bitbucket').click()
  await expect(page.getByTestId('git-key')).toContainText('ssh-ed25519')
  await page.getByTestId('git-check').click()
  await page.getByTestId('git-address').fill('https://bitbucket.org/team/app/src/main/')
  await page.getByTestId('git-add').click()
  await go(page, 'repos')
  await expect(done(page, 'repos')).toContainText('Bitbucket, team/app', { timeout: 15_000 })
})

const asDeveloper = async (page: Page, address = `${CHAT}&autonomy=normal`) => {
  await page.goto(address)
  await later(page, 'ai')
  await page.getByTestId('role-developer').click()
  await go(page, 'you')
  await page.getByTestId('git-github').click()
  await expect(page.getByText('Eigener Schlüssel dieser Agentbox bei GitHub hinterlegt')).toBeVisible({ timeout: 15_000 })
}

test('what the introduction asked about Ace counts at once and is not asked again', async ({ page }) => {
  await page.goto(`${CHAT}&autonomy=full`)
  await later(page, 'ai')
  await page.getByTestId('role-personal').click()
  await go(page, 'you')
  await expect(step(page, 'accounts')).toBeVisible()
  await expect(done(page, 'autonomy')).toContainText('Was Ace allein darf: Voll')
  await expect(step(page, 'autonomy')).toHaveCount(0)
  expect(new URL(page.url()).searchParams.has('autonomy')).toBe(false)
  await page.getByTestId('chat-change-autonomy').click()
  await expect(page.getByTestId('autonomy-full')).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByTestId('autonomy-means')).toContainText('Startet Aufgaben')
  await page.getByTestId('autonomy-cautious').click()
  // The frame ends with its last button.
  const [frame, last] = await Promise.all([page.getByTestId('autonomy-full').locator('..').boundingBox(), page.getByTestId('autonomy-full').boundingBox()])
  expect(Math.abs(frame!.x + frame!.width - last!.x - last!.width)).toBeLessThanOrEqual(1)
  await go(page, 'autonomy')
  await expect(done(page, 'autonomy')).toContainText('Vorsichtig')
  // Ace is on from then (a new box has him off).
  await page.getByTestId('chat-skip').click()
  await page.getByTestId('tour-skip').click()
  await page.getByTestId('header-settings').click()
  await page.getByTestId('settings-nav-bot').click()
  await expect(page.getByTestId('bot-enabled')).toBeChecked()
  await expect(page.getByTestId('bot-autonomy-cautious')).toHaveClass(/\bbg-muted\b/)
})

test('without an answer, or with one nobody knows, the chat asks', async ({ page }) => {
  await page.goto(`${CHAT}&autonomy=everything`)
  await expect(page.getByTestId('chat-dots')).toHaveAttribute('aria-valuemax', '7')
  await later(page, 'ai')
  await page.getByTestId('role-personal').click()
  await go(page, 'you')
  await expect(step(page, 'autonomy')).toBeVisible()
})

test('the sign in counts at once, Ace gives his first answer behind the scenes', async ({ page }) => {
  await page.goto(CHAT)
  const popup = page.waitForEvent('popup')
  await page.getByTestId('ai-plan').click()
  await (await popup).close()
  await page.getByTestId('ai-code-input').fill('good-code')
  await page.getByTestId('ai-code-send').click()
  await expect(done(page, 'ai')).toContainText('Mit Claude angemeldet', { timeout: 5_000 })
  await expect(done(page, 'ai').getByRole('progressbar')).toHaveCount(0)
  await expect(step(page, 'you')).toBeVisible({ timeout: 5_000 })
  await expect(done(page, 'ai')).toContainText('Ace denkt mit', { timeout: 15_000 })
})

test('where Ace cannot answer after the sign in, the step says so and leads on', async ({ page }) => {
  await page.goto(CHAT.replace('setup=chat', 'setup=hiccup'))
  const popup = page.waitForEvent('popup')
  await page.getByTestId('ai-plan').click()
  await (await popup).close()
  await page.getByTestId('ai-code-input').fill('good-code')
  await page.getByTestId('ai-code-send').click()
  await expect(done(page, 'ai')).toContainText('Limit erreicht', { timeout: 10_000 })
  await expect(step(page, 'you')).toBeVisible()
  await done(page, 'ai').getByRole('button', { name: /Beheben/ }).click()
  await step(page, 'ai').getByTestId('step-retry').click()
  await expect(done(page, 'ai')).toContainText('Ace denkt mit', { timeout: 15_000 })
})

test('six repositories arrive one by one, and each gets its own skills', async ({ page }) => {
  test.setTimeout(60_000)
  await asDeveloper(page)
  const names = ['webshop', 'website', 'notes', 'api', 'server', 'reports']
  for (const name of names) await page.getByTestId(`repo-${name}`).click()
  await go(page, 'repos')
  const arriving = page.getByTestId('git-arriving')
  await expect(arriving).toContainText(/[1-5] von 6 fertig/, { timeout: 10_000 })
  await shot(page, 'arriving')
  await go(page, 'repos') // nobody has to wait
  await expect(done(page, 'repos')).toContainText(/von 6 fertig/)
  await expect(page.getByTestId('skills-reading')).toBeVisible()
  await shot(page, 'skills-reading')
  await expect(page.getByTestId('skills-reading')).toHaveCount(0, { timeout: 25_000 })
  await expect(done(page, 'repos')).toContainText('mara/webshop')

  // One message with its own card each, and no table.
  await expect(page.getByTestId(/^skill-message-/)).toHaveCount(6)
  for (const name of names) await expect(page.getByTestId(`skill-message-${name}`)).toContainText(`${name} ist da.`)
  await expect(cell(page, 'webshop', 'frontend')).toBeChecked()
  await expect(cell(page, 'server', 'frontend')).toHaveCount(0)
  await cell(page, 'webshop', 'test-first').click()
  await shot(page, 'skills-messages')
  await go(page, 'toolkit')
  await expect(step(page, 'routines')).toBeVisible()
  await expect(done(page, 'toolkit')).toContainText('Code Review', { timeout: 15_000 })
  // What was saved comes back, now as cards to open.
  await page.getByTestId('chat-change-toolkit').click()
  await page.getByTestId('skill-head-webshop').click()
  await expect(cell(page, 'webshop', 'frontend')).toBeChecked()
  await expect(cell(page, 'webshop', 'test-first')).not.toBeChecked()
  await page.getByTestId('skill-head-server').click()
  await expect(cell(page, 'server', 'docker')).toBeChecked()
  await expect(cell(page, 'server', 'docker')).toContainText('Nicht geprüft')
  await shot(page, 'skills-cards')
})

test('repositories that belong together are fetched into one project', async ({ page }) => {
  await asDeveloper(page, `${CHAT}&autonomy=normal&places=1`)
  await page.getByTestId('repo-webshop').click()
  await expect(page.getByTestId('git-group')).toHaveCount(0)
  for (const name of ['server', 'notes']) await page.getByTestId(`repo-${name}`).click()
  await page.getByTestId('git-group').click()
  await page.getByTestId('group-webshop').click()
  await page.getByTestId('group-server').click()
  await shot(page, 'groups-ticked')
  await page.getByTestId('git-group-join').click()
  await expect(page.getByTestId('group-webshop')).toHaveCount(0)
  await page.getByTestId('git-group-name').fill('Mein Shop')
  await shot(page, 'groups')
  await expect(page.getByTestId('git-groups')).toContainText('2 Projekte holen')
  await page.getByTestId('git-group-undo').click()
  await expect(page.getByTestId('git-groups')).toContainText('3 Projekte holen')
  await go(page, 'repos')
  await expect(page.getByTestId('git-arriving')).toContainText(/von 3 fertig/, { timeout: 10_000 })
})

test('repositories that arrive later get what fits them, without anybody waiting', async ({ page }) => {
  test.setTimeout(60_000)
  await page.setViewportSize(FORMS.phone)
  await asDeveloper(page)
  for (const name of ['webshop', 'website', 'server']) await page.getByTestId(`repo-${name}`).click()
  await go(page, 'repos')
  await expect(page.getByTestId('git-arriving')).toBeVisible()
  await go(page, 'repos')
  await expect(page.getByTestId('skills-reading')).toContainText('server')
  await shot(page, 'phone-skills-reading')
  await go(page, 'toolkit')
  await expect(step(page, 'routines')).toBeVisible({ timeout: 3_000 })
  await expect(done(page, 'toolkit')).toContainText('Skills werden eingerichtet')
  await expect(done(page, 'toolkit')).toContainText('Code Review', { timeout: 20_000 })
  await page.getByTestId('chat-change-toolkit').click()
  await page.getByTestId('skill-head-server').click()
  await expect(cell(page, 'server', 'docker')).toBeChecked()
})

test('routines start behind the scenes, and a failure can be tried again', async ({ page }) => {
  await page.goto(`${CHAT.replace('setup=chat', 'setup=hiccup')}&autonomy=off`)
  await later(page, 'ai')
  await page.getByTestId('role-founder-ops').click()
  await go(page, 'you')
  await later(page, 'accounts')
  await later(page, 'toolkit')
  await page.getByTestId('routine-switch-1').click()
  await go(page, 'routines')
  await expect(step(page, 'devices')).toBeVisible({ timeout: 3_000 })
  await expect(done(page, 'routines')).toContainText('Nicht alle Routinen ließen sich starten', { timeout: 5_000 })
  await shot(page, 'routines-failed')
  await done(page, 'routines').getByRole('button', { name: /Nochmal versuchen/ }).click()
  await expect(done(page, 'routines')).toContainText('Morgenüberblick', { timeout: 10_000 })
  await expect(done(page, 'routines')).toContainText('Wochenrückblick')
})

test('days and time of a routine are picked, not typed', async ({ page }) => {
  await page.goto(`${CHAT}&autonomy=off`)
  await later(page, 'ai')
  await page.getByTestId('role-founder-ops').click()
  await go(page, 'you')
  await expect(done(page, 'autonomy')).toContainText('Ace macht nichts von selbst')
  await later(page, 'accounts')
  await later(page, 'toolkit')
  // Mondays and Wednesdays at 8:30
  await choose(page, 'routine-0-repeat', 'Bestimmte Tage')
  await expect(page.getByTestId('routine-0-day-1')).toBeChecked()
  await page.getByTestId('routine-0-day-3').click()
  await choose(page, 'routine-0-hour', '08')
  // Sundays at 9:00
  await page.getByTestId('routine-switch-1').click()
  await page.getByTestId('routine-1-day-0').click()
  await page.getByTestId('routine-1-day-5').click()
  await choose(page, 'routine-1-hour', '09')
  await shot(page, 'routines')
  await go(page, 'routines')
  await expect(done(page, 'routines')).toContainText('Morgenüberblick, Mo, Mi um 08:30')
  await expect(done(page, 'routines')).toContainText('Wochenrückblick, So um 09:00')
  await page.getByTestId('chat-change-routines').click()
  await page.getByTestId('routine-1-day-0').click()
  await expect(step(page, 'routines').getByTestId('step-action')).toBeDisabled()
})

test('dark from the first moment to the board, whatever the device prefers', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' })
  const dark = () => page.evaluate(() => document.documentElement.classList.contains('dark'))
  // Before the app has loaded: the page itself.
  await page.route('**/*.js', (route) => route.abort())
  await page.goto('/setup')
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor)).toBe('rgb(9, 9, 11)')
  await page.unroute('**/*.js')
  await page.goto(CHAT)
  await expect(step(page, 'ai')).toBeVisible()
  expect(await dark()).toBe(true)
  await page.getByTestId('chat-skip').click()
  await expect(page.getByTestId('board-columns')).toBeVisible()
  expect(await dark()).toBe(false)
})

test('the keyboard and a screen reader follow to the next step', async ({ page }) => {
  await page.goto(CHAT)
  await expect(step(page, 'ai')).toBeFocused()
  await expect(page.getByTestId('chat-announce')).toContainText('Hallo, ich bin Ace. Das hier ist studio, deine eigene Agentbox.')
  await later(page, 'ai')
  await expect(step(page, 'you')).toBeFocused()
  await expect(page.getByTestId('chat-announce')).toContainText('Erzähl mir kurz von dir')
})

test('without intro=seen the introduction comes first and leads into the chat', async ({ page }) => {
  await page.goto(`/demo?backend=${APP.version}&setup=chat`)
  await expect(page.getByTestId('onboarding-welcome')).toBeVisible()
  await page.getByText('Überspringen').first().click()
  await expect(step(page, 'ai')).toBeVisible({ timeout: 15_000 })
})
