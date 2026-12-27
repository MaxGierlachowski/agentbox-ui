// The setup as a talk with Ace (app/setup.tsx, components/setup) on the demo's box (lib/demo-box.ts).
import { expect, test, type Page } from '@playwright/test'
import APP from '../version.json' with { type: 'json' }

const CHAT = `/demo?backend=${APP.version}&setup=chat&intro=seen`
const FORMS = { desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } }
const step = (page: Page, id: string) => page.getByTestId(`chat-step-${id}`)
const done = (page: Page, id: string) => page.getByTestId(`chat-done-${id}`)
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

const ROLES = { developer: 'webshop', finance: 'Rechnungen', 'founder-ops': 'Wettbewerber', support: 'Antwort', 'designer-marketer': 'Beiträge', personal: 'Abendessen' }
for (const [form, viewport] of Object.entries(FORMS)) {
  for (const [role, task] of Object.entries(ROLES)) {
    test(`${form}: ${role} from the first question to the first task`, async ({ page }) => {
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

      await expect(step(page, 'toolkit').getByRole('checkbox').first()).toBeChecked()
      const skill = await step(page, 'toolkit').getByRole('checkbox').first().innerText().then((x) => x.split('\n')[0])
      await shot(page, `${form}-${role}-5-skills`)
      await go(page, 'toolkit')
      await expect(step(page, 'routines')).toBeVisible({ timeout: 15_000 })
      await page.getByTestId('routine-time-0').fill('7:15')
      await shot(page, `${form}-${role}-6-routines`)
      await go(page, 'routines')

      if (form === 'desktop') await expect(page.getByTestId('phone-qr')).toBeVisible()
      else await expect(page.getByTestId('phone-open')).toBeVisible()
      await shot(page, `${form}-${role}-7-phone`)
      await expect(page.getByTestId('phone-paired')).toBeVisible({ timeout: 15_000 })
      await go(page, 'devices')

      await expect(page.getByTestId('chat-summary')).toBeVisible()
      await expect(page.getByText(/auf deinem Board/i)).toHaveCount(0)
      await expect(page.getByTestId('chat-announce')).toContainText('studio ist eingerichtet.')
      await expect(page.getByTestId('summary-toolkit')).toContainText(skill)
      await expect(page.getByTestId('summary-routines')).toContainText('um 07:15')
      await expect(page.getByTestId('first-task-0')).toContainText(task)
      await shot(page, `${form}-${role}-8-end`)
      await page.getByTestId('first-task-0').click()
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
  await expect(page.getByTestId('summary-ai')).toHaveText('KIWartet auf deinem Board')
  await expect(page.getByTestId('first-task-0')).toHaveCount(0)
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
  await expect(step(page, 'repos')).toBeVisible()
})

test('Bitbucket: the owner adds the key and checks it', async ({ page }) => {
  await page.goto(CHAT)
  await later(page, 'ai')
  await page.getByTestId('role-developer').click()
  await go(page, 'you')
  await page.getByTestId('git-bitbucket').click()
  await expect(page.getByTestId('git-key')).toContainText('ssh-ed25519')
  await page.getByTestId('git-check').click()
  await page.getByTestId('git-address').fill('https://bitbucket.org/team/app/src/main/')
  await page.getByTestId('git-add').click()
  await go(page, 'repos')
  await expect(done(page, 'repos')).toContainText('Bitbucket, team/app', { timeout: 15_000 })
})

test('the autonomy from the address is asked once more before it is saved', async ({ page }) => {
  const calls = () => page.evaluate(() => (globalThis as unknown as { __hkDemo?: { requests: string[] } }).__hkDemo?.requests.filter((r) => r === 'PUT /api/settings').length)
  await page.goto(`${CHAT}&autonomy=full`)
  await later(page, 'ai')
  await page.getByTestId('role-personal').click()
  await go(page, 'you')
  await expect(page.getByTestId('autonomy-full')).toHaveAttribute('aria-selected', 'true')
  expect(await calls() ?? 0).toBe(0)
  await page.getByTestId('autonomy-cautious').click()
  await go(page, 'autonomy')
  await expect(done(page, 'autonomy')).toContainText('Vorsichtig')
  await expect(step(page, 'accounts')).toBeVisible()
  expect(new URL(page.url()).searchParams.has('autonomy')).toBe(false)
  // Confirming it also switches Ace on (a new box has him off).
  await page.getByTestId('chat-skip').click()
  await page.getByTestId('tour-skip').click()
  await page.getByTestId('header-settings').click()
  await page.getByTestId('settings-nav-bot').click()
  await expect(page.getByTestId('bot-enabled')).toBeChecked()
  await expect(page.getByTestId('bot-autonomy-cautious')).toHaveClass(/\bbg-muted\b/)

  await page.goto(`${CHAT}&autonomy=everything`)
  await expect(page.getByTestId('chat-dots')).toHaveAttribute('aria-valuemax', '6')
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
