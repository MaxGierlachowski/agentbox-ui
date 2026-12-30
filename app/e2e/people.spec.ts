// Several people on one box (/demo?backend=…&team=1, &as=admin|member|viewer): who created a card and who is in charge
// of it, names in chats and on approvals, the filter "Meine", and what somebody without a right does not see.
import { expect, test, type Page } from '@playwright/test'
import { selfHosted } from './self-hosted'

const SITE = 'Landingpage-Build reparieren und deployen'
const RELEASE = 'Release 1.4 vorbereiten'
const RESEARCH = 'Drei Vektordatenbanken vergleichen'
const IDEA = 'Idee: Onboarding-Mail testen'
const WEEKLY = 'Wochenbericht für das Team zusammenfassen'
const visible = (page: Page, id: string) => page.getByTestId(id).filter({ visible: true })
const card = (page: Page, title: string) => page.getByTestId('board-columns').or(page.getByTestId('board-pager')).getByText(title, { exact: true }).filter({ visible: true })

async function open(page: Page, query = '') {
  await page.goto(`/demo?tab=board&backend=99.0.0&team=1${query}`)
  await expect(visible(page, 'person-filter')).toBeVisible()
}
async function openSite(page: Page) {
  await visible(page, 'project-switcher').click()
  await page.getByRole('menuitem', { name: /^Bunny Zip/ }).click()
  await card(page, SITE).click()
}

test('a card shows who is in charge; its panel changes that and keeps the history', async ({ page }) => {
  await open(page)
  await expect(page.getByRole('img', { name: 'Erstellt von Diana, zuständig Jonas' })).toBeVisible()
  await card(page, RELEASE).click()
  await expect(visible(page, 'thread-people')).toHaveText('Erstellt von Diana, zuständig Jonas')
  await visible(page, 'thread-person').click()
  await expect(page.getByTestId('assign-person_lea')).toHaveCount(0)
  await page.getByTestId('assign-person_mara').click()
  await expect(page.getByTestId('card-history-entry').first()).toContainText('Mara hat die Karte übernommen')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('card-people')).toHaveCount(0)
  await expect(visible(page, 'thread-people')).toHaveText('Erstellt von Diana, zuständig Mara')
})

test('the filter shows my cards or somebody else\'s', async ({ page }) => {
  await open(page)
  await visible(page, 'person-filter').click()
  await page.getByRole('menuitem', { name: 'Meine' }).click()
  await expect(card(page, RESEARCH)).toBeVisible()
  await expect(card(page, RELEASE)).toHaveCount(0)
  await visible(page, 'person-filter').click()
  await page.getByRole('menuitem', { name: 'Jonas' }).click()
  await expect(card(page, RELEASE)).toBeVisible()
  await expect(card(page, RESEARCH)).toHaveCount(0)
})

test('a chat names the others, not me, and says who allowed something', async ({ page }) => {
  await open(page)
  await openSite(page)
  await expect(visible(page, 'message-author')).toHaveText(['Diana'])
  await expect(visible(page, 'answer-line')).toHaveText(/^Erlaubt von Diana, \d\d:\d\d$/)
  await page.getByRole('button', { name: 'Einmal erlauben' }).click()
  await expect(visible(page, 'answer-line').filter({ hasText: /^Erlaubt von Mara, \d\d:\d\d$/ })).toHaveCount(1)
})

test('a member answers and moves only own cards and may take a free one', async ({ page }) => {
  await open(page, '&as=member')
  await expect(page.getByTestId('tab-library')).toHaveCount(0)
  await card(page, RESEARCH).click({ button: 'right' })
  await expect(page.getByRole('menuitem', { name: 'Zuständig und Verlauf' })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: /Verschieben nach/ })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await card(page, RELEASE).click()
  await expect(page.getByRole('button', { name: /Ja, rebasen/ })).toBeVisible()
  await openSite(page)
  await expect(visible(page, 'prompt-waits')).toHaveText('Darauf antwortet Diana.')
  await expect(page.getByRole('button', { name: 'Einmal erlauben' })).toHaveCount(0)
})

test('somebody in charge of nothing takes a card nobody has', async ({ page }) => {
  await open(page, '&as=member')
  await card(page, IDEA).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Zuständig und Verlauf' }).click()
  await page.getByTestId('assign-take').click()
  await expect(page.getByRole('img', { name: 'Erstellt von Jonas, zuständig Jonas' })).toBeVisible()
})

test('a viewer only watches', async ({ page }) => {
  await open(page, '&as=viewer')
  await expect(page.getByRole('button', { name: 'Neuer Chat' })).toHaveCount(0)
  await card(page, WEEKLY).click()
  await expect(visible(page, 'watching')).toHaveText('Du siehst hier zu')
  await expect(page.getByPlaceholder('Antworten …')).toHaveCount(0)
  await page.keyboard.press('Meta+i')
  await expect(visible(page, 'inbox-others')).toContainText('Darauf antwortet Jonas.')
  await expect(page.getByRole('button', { name: 'Einmal erlauben' })).toHaveCount(0)
  await page.goto('/new')
  await expect(page.getByRole('button', { name: 'Senden' })).toHaveCount(0)
})

test('a new device that was not me goes, and a new password is next', async ({ page }) => {
  await open(page, '&as=member')
  await page.keyboard.press('Meta+i')
  await expect(visible(page, 'inbox-device-signin:demo')).toContainText('Neues Gerät: iPhone')
  await page.getByTestId('new-device-not-me').click()
  await expect(visible(page, 'password-open')).toBeVisible()
  await expect(page.getByText('iPhone ist abgemeldet. Leg jetzt ein neues Passwort fest.')).toBeVisible()
  await page.keyboard.press('Meta+i')
  await expect(page.getByTestId('inbox-device-signin:demo')).toHaveCount(0)
})

test('phone: the panel is a sheet, a viewer has no button for a new chat', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page)
  await visible(page, 'person-filter').click()
  await page.getByTestId('person-filter-me').click()
  await expect(card(page, RELEASE)).toHaveCount(0)
  await card(page, WEEKLY).click()
  await visible(page, 'thread-person').click()
  await expect(page.getByTestId('card-people')).toContainText('Mara (du)')
  await open(page, '&as=viewer')
  await expect(page.getByRole('button', { name: 'Neuer Chat' }).filter({ visible: true })).toHaveCount(0)
})

test('phone: the people stand under the header, the title keeps its room', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/demo?backend=99.0.0&team=1&thread=demo-site')
  await expect(visible(page, 'thread-person')).toContainText(/Erstellt von .+, zuständig .+/)
  const title = await page.getByText(SITE, { exact: true }).filter({ visible: true }).first().boundingBox()
  expect(title!.width).toBeGreaterThan(30)
})

test('introduction for a viewer: ends without offering a task', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/demo?onboarding=1&bot=1&backend=99.0.0&team=1&as=viewer')
  for (const step of ['welcome', 'how', 'ace', 'labels', 'notifications']) {
    await expect(page.getByTestId(`onboarding-${step}`)).toBeVisible({ timeout: 20_000 })
    await page.getByTestId('onb-next').click()
  }
  await expect(card(page, RELEASE)).toBeVisible()
})

test('settings of a member: no word about the technology underneath', async ({ page }) => {
  for (const section of ['connection', 'devices', 'about', 'notifications']) {
    await page.goto(`/demo?backend=99.0.0&team=1&as=member&settings=${section}`)
    const shown = visible(page, `settings-section-${section}`)
    await expect(shown).toBeVisible()
    expect.soft(await shown.innerText(), section).not.toMatch(/iroh|wasm|react-native|\/api\/|level error/i)
  }
})

test('one person: no names, no circles, no filter', async ({ page }) => {
  await page.goto('/demo?tab=board&backend=99.0.0')
  await expect(card(page, RELEASE)).toBeVisible()
  for (const id of ['person-filter', 'card-person', 'thread-person']) await expect(page.getByTestId(id)).toHaveCount(0)
})

// The demo knows me from the first frame, a real box says it later: what was drawn before has to follow.
test('a box that says late who I am: a viewer ends up without a message field', async ({ page }) => {
  await selfHosted(page)
  const session = { id: 's1', title: IDEA, column: 'doing', running: true, updatedAt: Date.now() / 1000, createdAt: Date.now() / 1000, createdBy: 'mia', assignee: 'mia', messageCount: 1 }
  const person = { id: 'jonas', name: 'Jonas', color: 'blue' }
  let say = () => {}
  const asked = new Promise<void>((resolve) => { say = resolve })
  await page.route('**/api/sessions/s1*', (route) => route.fulfill({ json: { session, messages: [], hasMore: false } }))
  await page.route('**/api/box/members/directory', (route) => route.fulfill({ json: { json: [{ ...person, gone: false }] } }))
  await page.route('**/api/box/members/me', async (route) => {
    await asked
    await route.fulfill({ json: { json: { ...person, role: 'viewer', rights: ['board.view', 'files.view'], projects: null, team: { name: 'Team', people: 2, cloud: null } } } })
  })
  await page.goto('/thread/s1')
  await expect(page.getByPlaceholder('Antworten …')).toBeVisible()
  say()
  await expect(visible(page, 'watching')).toBeVisible()
  await expect(page.getByPlaceholder('Antworten …')).toHaveCount(0)
})

test('without a mouse: filter by person, then see who is in charge of a card', async ({ page }) => {
  await open(page)
  const filter = visible(page, 'person-filter')
  await filter.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('menuitem', { name: 'Alle' })).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('menuitem', { name: 'Meine' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(filter).toHaveText(/Meine/)
  await expect(filter).toBeFocused()

  await card(page, WEEKLY).click()
  const button = visible(page, 'thread-person')
  await button.focus()
  await page.keyboard.press('Enter')
  const panel = page.getByTestId('card-people')
  for (let i = 0; i < 12; i++) {
    await expect(panel.locator(':focus')).toHaveCount(1)
    await page.keyboard.press('Tab')
  }
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  await expect(button).toBeFocused()
})

// From then on their devices do not reach the box, so without a word the board would stay there and "reconnect" forever.
test('somebody who was suspended or removed is told at once, the board is gone', async ({ page }) => {
  await selfHosted(page)
  let say = () => {}
  const out = new Promise<void>((resolve) => { say = resolve })
  await page.route('**/api/events', async (route) => {
    await out
    await route.fulfill({ contentType: 'text/event-stream', body: 'event: signed-out\ndata: {}\n\n' })
  })
  await page.goto('/')
  await expect(visible(page, 'header-settings')).toBeVisible()
  say()
  await expect(page.getByRole('heading', { name: 'Anmelden' })).toBeVisible()
  await expect(visible(page, 'header-settings')).toHaveCount(0)
})
