// Open parts of the box's setup as cards in the board's first column and their own pages (components/setup/SetupCards.tsx,
// SetupPage.tsx, app/step/[id].tsx): in the demo, and on two devices with a box answered by the test.
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import APP from '../version.json' with { type: 'json' }

declare const process: { env: Record<string, string | undefined> }
const DEMO = `/demo?backend=${APP.version}&setup=1`
const FORMS = { desktop: { width: 1440, height: 900 }, tablet: { width: 1024, height: 768 }, phone: { width: 390, height: 844 } }
const cards = (page: Page) => page.getByTestId('setup-cards').getByRole('button')
const card = (page: Page, id: string) => page.getByTestId(`setup-card-${id}`)
const shot = async (page: Page, name: string) => { if (process.env.SHOTS_DIR) { await page.waitForTimeout(500); await page.screenshot({ path: `${process.env.SHOTS_DIR}/${name}.png` }) } }

test.beforeEach(({ context }) => context.route('https://auth.example.com/**', (r) => r.fulfill({ body: 'sign in' })))

for (const [form, viewport] of Object.entries(FORMS)) {
  test(`${form}: a card opens its page, which can be put away; the step stays in the settings`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await page.goto(DEMO)
    if (form === 'phone') await page.getByRole('tab', { name: /^New Task/ }).click()
    await expect(cards(page)).toHaveCount(4)
    await expect(card(page, 'repos')).toContainText('Etwa 2 Min.')
    await shot(page, `${form}-board`)
    // Like the other cards of the column: as wide, and counted with them.
    const chat = page.getByRole('button', { name: /Idee: Onboarding|Idea/ }).first()
    if (await chat.count()) expect(Math.round((await card(page, 'repos').boundingBox())!.width)).toBe(Math.round((await chat.boundingBox())!.width))

    await card(page, 'repos').click()
    const view = page.getByTestId('setup-page-repos')
    await expect(view.getByRole('heading', { level: 1 })).toHaveText('Code verbinden')
    await expect(view.getByText('Etwa 2 Minuten')).toBeVisible()
    await expect(view.getByText('Deine Repositories werden Projekte in Agentbox')).toBeVisible()
    await expect(view.getByText('GitHub, GitLab und Bitbucket gehen nebeneinander.')).toHaveCount(0)
    await view.getByRole('button', { name: 'Wir nutzen mehr als einen Dienst' }).click()
    await expect(view.getByText('GitHub, GitLab und Bitbucket gehen nebeneinander.')).toBeVisible()
    await shot(page, `${form}-page`)
    await view.getByTestId('setup-dismiss').click()
    await expect(view).toHaveCount(0)
    await expect(cards(page)).toHaveCount(3)
    await expect(card(page, 'repos')).toHaveCount(0)
    if (form === 'phone') return
    await page.getByTestId('header-settings').click()
    await page.getByTestId('settings-nav-code').click()
    await expect(page.getByTestId('work-widget-repos')).toBeVisible()
  })
}

test('a step is done on its page, then the next one follows; its card is gone', async ({ page }) => {
  await page.goto(DEMO)
  await card(page, 'repos').click()
  await page.getByTestId('git-github').click()
  await expect(page.getByTestId('git-code')).toHaveText('DEMO-1234')
  await page.getByTestId('repo-webshop').click({ timeout: 15_000 })
  await page.getByTestId('step-action').click()
  await expect(page.getByTestId('setup-done')).toContainText('mara/webshop', { timeout: 15_000 })
  await shot(page, 'desktop-page-done')
  await page.getByTestId('setup-next').click()
  await expect(page.getByTestId('setup-page-accounts')).toBeVisible()
  await expect(page.getByTestId('setup-page-repos')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(cards(page)).toHaveCount(3)
  await expect(card(page, 'repos')).toHaveCount(0)
})

test('all nine parts have a page with their widget; "Later" keeps the card', async ({ page }) => {
  await page.goto(`/demo?backend=${APP.version}&setup=chat&intro=seen`)
  await page.getByTestId('chat-skip').click()
  await page.getByTestId('tour-skip').click()
  await expect(cards(page)).toHaveCount(9)
  for (const [id, inside] of Object.entries({ ai: 'ai-plan', you: 'you-name', repos: 'git-github', accounts: 'finder-search', toolkit: 'step-action', soul: 'rule-0', routines: 'step-action', browser: 'site-Google', devices: 'phone-qr' })) {
    await card(page, id).click()
    const view = page.getByTestId(`setup-page-${id}`)
    await expect(view.getByTestId(inside)).toBeVisible()
    await expect(view.getByTestId('setup-no-ai')).toHaveCount(id === 'ai' ? 0 : 1)
    await shot(page, `desktop-page-${id}`)
    await view.getByTestId('step-later').click()
    await expect(view).toHaveCount(0)
  }
  await expect(cards(page)).toHaveCount(9)
  // Without an AI the hint leads to its page.
  await card(page, 'soul').click()
  await page.getByTestId('setup-to-ai').click()
  await expect(page.getByTestId('setup-page-ai')).toBeVisible()
})

test('phone: no button or field of a page is cut off at the edge', async ({ page }) => {
  await page.setViewportSize(FORMS.phone)
  const cutOff = () => page.locator('[data-testid^="setup-page-"]').last().locator('button, input, textarea, [role="button"]').evaluateAll((all) => all.filter((x) => x.getBoundingClientRect().right > window.innerWidth).map((x) => x.textContent || x.getAttribute('aria-label')))
  await page.goto(`/demo?backend=${APP.version}&setup=chat&intro=seen`)
  await page.getByTestId('chat-skip').click()
  await page.getByTestId('tour-skip').click()
  await page.getByRole('tab', { name: /^New Task/ }).click()
  for (const [id, inside] of Object.entries({ ai: 'ai-plan', you: 'you-name', repos: 'git-bitbucket', accounts: 'finder-search', toolkit: 'step-action', soul: 'rule-new', routines: 'step-action', browser: 'site-new', devices: 'phone-open' })) {
    await card(page, id).click()
    await expect(page.getByTestId(`setup-page-${id}`).getByTestId(inside)).toBeVisible()
    expect(await cutOff(), id).toEqual([])
    if (id === 'repos') {
      await page.getByTestId('git-bitbucket').click()
      await page.getByTestId('git-check').click()
      await expect(page.getByTestId('git-address')).toBeVisible({ timeout: 15_000 })
      expect(await cutOff(), 'Bitbucket').toEqual([])
    }
    await page.getByTestId('settings-back').click()
    await expect(page.getByTestId(`setup-page-${id}`)).toHaveCount(0)
  }
})

test('where a Claude plan is not for Ace, card, page and settings ask for an API key', async ({ page }) => {
  await page.goto(`/demo?backend=${APP.version}&setup=key&intro=seen`)
  await page.getByTestId('chat-skip').click()
  await page.getByTestId('tour-skip').click()
  await expect(card(page, 'ai')).toContainText('API Schlüssel für Ace hinterlegen')
  await card(page, 'ai').click()
  const view = page.getByTestId('setup-page-ai')
  await expect(view.getByText('Ace denkt über einen API Schlüssel.')).toBeVisible()
  await expect(view.getByText('Reicht mein Claude Abo?')).toBeVisible()
  await expect(view.getByText(/Ace denkt mit Claude|Welches Abo brauche ich/)).toHaveCount(0)
  await shot(page, 'desktop-page-ai-key')
  await page.getByTestId('settings-back').click()
  await page.getByTestId('header-settings').click()
  await expect(page.getByTestId('open-step-ai')).toContainText('API Schlüssel für Ace hinterlegen')
  await page.getByTestId('settings-nav-ai').click()
  await expect(page.getByTestId('settings-section-ai')).toContainText('Womit Ace und deine Coding Agents denken')
  await expect(page.getByTestId('settings-section-ai')).toContainText('Ace denkt über einen API Schlüssel.')
})

test('rules: three are ticked, an own one counts too', async ({ page }) => {
  await page.goto(`/demo?backend=${APP.version}&setup=chat&intro=seen`)
  await page.getByTestId('chat-skip').click()
  await page.getByTestId('tour-skip').click()
  await card(page, 'soul').click()
  await expect(page.getByTestId('rule-2')).toBeChecked()
  // The fourth is the one this box has already; there is no sentence about the night any more.
  await expect(page.getByTestId('rule-3')).toContainText('Antworte kurz')
  await expect(page.getByTestId('rule-4')).toHaveCount(0)
  await page.getByTestId('rule-more-1').click()
  await expect(page.getByTestId('rule-detail-1')).toContainText('Ausnahme')
  // Quiet hours are Ace's real setting, not a sentence.
  await expect(page.getByTestId('rule-quiet')).toBeChecked()
  await page.getByTestId('rule-quiet').click()
  await page.getByTestId('rule-0').click()
  await page.getByTestId('rule-new').fill('Sag immer Du')
  await page.getByTestId('step-action').click()
  await page.getByTestId('setup-to-board').click()
  await expect(card(page, 'soul')).toHaveCount(0)
  await page.getByTestId('header-settings').click()
  await page.getByTestId('settings-nav-bot').click()
  await expect(page.getByTestId('work-rules')).toBeVisible()
  const rules = await page.getByTestId('work-rule').evaluateAll((all) => all.map((x) => (x as HTMLInputElement).value))
  expect(rules).toContain('Sag immer Du')
  expect(rules).toContain('Frag, bevor etwas nach außen geht.')
  expect(rules).not.toContain('Mach Kleinigkeiten, ohne zu fragen.')
  await expect(page.getByTestId('work-rule-quiet')).not.toBeChecked()
})

test('a step done in the settings takes its card from the board', async ({ page }) => {
  await page.goto(DEMO)
  await expect(card(page, 'browser')).toBeVisible()
  await page.getByTestId('header-settings').click()
  await page.getByTestId('settings-nav-browser').click()
  await page.getByTestId('site-LinkedIn').getByRole('button').click()
  await page.getByTestId('site-signed-in').click()
  await page.getByTestId('work-widget-browser').getByTestId('step-action').click()
  await page.getByTestId('header-settings').click()
  await expect(cards(page)).toHaveCount(3)
  await expect(card(page, 'browser')).toHaveCount(0)
})

test('a box with nothing open shows no setup cards', async ({ page }) => {
  await page.goto(`/demo?backend=${APP.version}`)
  await expect(page.getByTestId('board-columns')).toBeVisible()
  await expect(page.getByTestId('setup-cards')).toHaveCount(0)
})

type Box = { completed: string[]; dismissed: string[]; later: string[]; rules: string[]; old?: 'all' | 'steps' }
/** A device at the box; two of them share what `box` keeps. */
async function device(context: BrowserContext, box: Box) {
  await context.addInitScript(() => localStorage.setItem('hk_onboarded', '1'))
  await context.route((url) => !url.pathname.includes('.') && !url.pathname.startsWith('/api/'), async (route) => {
    if (route.request().resourceType() !== 'document') return route.fallback()
    const res = await route.fetch()
    const config = `<meta name="agentbox-ui-config" content='{"base":"","auth":"proxy"}'>`
    return route.fulfill({ response: res, body: (await res.text()).replace('</head>', `${config}</head>`) })
  })
  await context.route((url) => url.pathname.startsWith('/api/'), (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/', '')
    const input = () => (route.request().postDataJSON() as { json: Record<string, never> }).json
    const json = (answer: unknown) => route.fulfill({ json: { json: answer } })
    switch (path) {
      case 'events': return route.fulfill({ headers: { 'content-type': 'text/event-stream' }, body: `event: hello\ndata: {"bootId":"b","build":null,"heartbeatMs":15000,"version":"${APP.version}","install":"agentbox"}\n\nevent: gateway\ndata: {"connected":true}\n\n` })
      case 'sessions': return route.fulfill({ json: { sessions: [], nextCursor: null, gateway: true } })
      case 'quick': return route.fulfill({ json: { items: [], nextCursor: null, profile: null, gateway: true } })
      case 'inbox': return route.fulfill({ json: { open: [], items: [], unread: 0 } })
      case 'plugins': return route.fulfill({ json: { plugins: [], viewVersion: 1, enabled: false } })
    }
    const onboarding = { completed: box.completed, later: box.later, dismissed: box.dismissed, roles: [], name: '', about: '', introSeen: true, finishedAt: '2026-12-01T10:00:00.000Z' }
    if (box.old !== 'all' && path === 'box/setup') return json([{ id: 'ai', done: true, card: false, names: [] }, ...['soul', 'repos'].map((id) => ({ id, done: box.completed.includes(id), later: false, names: [], card: !box.completed.includes(id) && !box.dismissed.includes(id) }))])
    if (!box.old) switch (path) {
      case 'box/setup/dismiss': box.dismissed.push(input().id); return json({ ok: true })
      case 'box/onboarding/get': return json(onboarding)
      case 'box/onboarding/save': box.completed.push(...(input().completed ?? []) as string[]); return json(onboarding)
      case 'box/soul/rules': return json({ rules: box.rules })
      case 'box/soul/saveRules': box.rules = input().rules; return json({ rules: box.rules })
      case 'box/clis/status': return json([])
      case 'box/ssh/status': return json({ publicKey: null, registered: {} })
    }
    return route.fulfill({ status: 404, json: { error: 'not found' } })
  })
  const page = await context.newPage()
  const errors: string[] = []
  // Safari reports a request that opening the next page cuts off as an error of this kind.
  page.on('pageerror', (e) => { if (!e.message.endsWith('due to access control checks.')) errors.push(e.message) })
  return { page, errors }
}
const newBox = (old?: Box['old']): Box => ({ completed: [], dismissed: [], later: [], rules: [], old })

test('done or put away on one device, the card goes from the other without a reload', async ({ browser }) => {
  const box = newBox()
  const [first, second] = [await browser.newContext(), await browser.newContext()]
  const a = await device(first, box)
  const b = await device(second, box)
  await b.page.clock.install()
  await Promise.all([a.page.goto('/'), b.page.goto('/')])
  await expect(cards(a.page)).toHaveCount(2)
  await expect(cards(b.page)).toHaveCount(2)

  await card(a.page, 'soul').click()
  await a.page.getByTestId('step-action').click()
  await expect(a.page.getByTestId('setup-done')).toBeVisible()
  expect(box.rules).toHaveLength(3)
  await b.page.clock.runFor(21_000)
  await expect(cards(b.page)).toHaveCount(1)

  await a.page.getByTestId('setup-to-board').click()
  await card(a.page, 'repos').click()
  await a.page.getByTestId('setup-dismiss').click()
  await expect(a.page.getByTestId('setup-cards')).toHaveCount(0)
  await b.page.clock.runFor(21_000)
  await expect(b.page.getByTestId('setup-cards')).toHaveCount(0)
  // Put away for good, still in the settings.
  await b.page.getByTestId('header-settings').click()
  await b.page.getByTestId('settings-nav-bot').click()
  await expect(b.page.getByTestId('work-rules')).toBeVisible()
  expect([...a.errors, ...b.errors]).toEqual([])
  await Promise.all([first.close(), second.close()])
})

test('phone: a new box without chats opens on the column with the cards', async ({ context }) => {
  const { page } = await device(context, newBox())
  await page.setViewportSize(FORMS.phone)
  await page.goto('/')
  await expect(card(page, 'soul')).toBeInViewport()
  await expect(page.getByRole('tab', { name: /^New Task/ })).toHaveAttribute('aria-selected', 'true')
  // A column the owner picked stays.
  await page.getByRole('tab', { name: /^Done/ }).click()
  await expect(page.getByRole('tab', { name: /^Done/ })).toHaveAttribute('aria-selected', 'true')
  await expect(card(page, 'soul')).not.toBeInViewport()
  await page.reload()
  await expect(page.getByRole('tab', { name: /^New Task 2/ })).toBeVisible()
  await expect(page.getByRole('tab', { name: /^Done/ })).toHaveAttribute('aria-selected', 'true')
})

test('a page opens by its address and leads back to the board', async ({ context }) => {
  const { page } = await device(context, newBox())
  await page.goto('/step/soul')
  await expect(page.getByTestId('setup-page-soul')).toBeVisible()
  await page.getByTestId('settings-back').click()
  await expect(page.getByTestId('board-columns')).toBeVisible()
  await page.goto('/step/something')
  await expect(page.getByTestId('board-columns')).toBeVisible()
})

test('the page does not jump when the step has loaded', async ({ context }) => {
  const { page } = await device(context, newBox())
  let answer = () => {}
  const held = new Promise<void>((resolve) => { answer = resolve })
  await context.route('**/api/box/clis/status*', async (route) => { await held; await route.fallback() })
  await page.goto('/step/repos')
  const question = page.getByRole('button', { name: 'Wir nutzen mehr als einen Dienst' })
  await expect(question).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  const before = (await question.boundingBox())!.y
  answer()
  await expect(page.getByTestId('git-github')).toBeVisible()
  expect(Math.abs((await question.boundingBox())!.y - before)).toBeLessThan(2)
})

for (const old of ['all', 'steps'] as const) {
  test(`a box from before this (${old === 'all' ? 'no setup at all' : 'a setup without the steps'}): no cards, no errors`, async ({ context }) => {
    const { page, errors } = await device(context, newBox(old))
    await page.goto('/')
    await expect(page.getByTestId('header-settings')).toBeVisible()
    await page.waitForTimeout(800)
    await expect(page.getByTestId('setup-cards')).toHaveCount(0)
    await page.goto('/step/soul')
    await page.waitForURL('/')
    await expect(page.getByTestId('header-settings')).toBeVisible()
    await page.getByTestId('header-settings').click()
    for (const id of ['ai', 'code', 'apps', 'skills', 'browser']) {
      await page.getByTestId(`settings-nav-${id}`).click()
      await expect(page.getByTestId(`settings-section-${id}`)).toContainText('Auf deiner Agentbox')
      await expect(page.getByRole('alert')).toHaveCount(0)
    }
    expect(errors).toEqual([])
  })
}
