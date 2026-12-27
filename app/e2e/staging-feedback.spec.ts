// What the first test on staging found, against a stand-in backend (live-backend.mjs): the connection dot says what is
// going on (ConnectionDot), Settings with many projects (ProjectPick), wide tables and agent notices in a chat.
import { expect, test, type Page } from '@playwright/test'
import { startBackend } from './live-backend.mjs'

declare const process: { env: Record<string, string | undefined> }
const WIDTHS = { desktop: 1440, small: 1024, tablet: 820, phone: 390 }
const T = Math.floor(Date.now() / 1000)
const shot = async (page: Page, name: string) => { if (process.env.SHOTS_DIR) { await page.waitForTimeout(400); await page.screenshot({ path: `${process.env.SHOTS_DIR}/p3-${name}.png` }) } }

const TABLE = `Der Stand:

| Paket | Version | Befehl | Hinweis | Quelle | Stand |
|---|---|---|---|---|---|
| **adapter** | \`5.1.0\` | \`npm install -D adapter\` und dann bauen | Läuft mit \`node 24\` | [Seite](https://example.com) | fertig |
| router | \`58.0.2\` | \`npx expo install router\` | Keiner | Doku | offen |`
const CHAT = [
  { id: 1, role: 'user', ts: T - 60, text: 'Wie ist der Stand?' },
  { id: 2, role: 'event', ts: T - 50, text: 'Alle 214 Tests laufen.', event: { source: 'paseo', title: 'Agent "Login reparieren" finished its turn.', agents: [{ title: 'Login reparieren', state: 'finished' }, { title: 'Deploy', state: 'permission', detail: 'run shell command' }] } },
  { id: 3, role: 'assistant', ts: T - 40, text: TABLE },
]
const projects = (n: number) => [{ id: 'default', name: 'Default', color: null, folder: null },
  ...Array.from({ length: n - 1 }, (_, i) => ({ id: `p${i + 1}`, name: `Projekt mit langem Namen ${i + 1}`, color: null, folder: `/home/dev/work/github.com/acme-studio/projekt-${i + 1}` }))]

let backend: Awaited<ReturnType<typeof startBackend>> | null = null
test.afterEach(async () => { await backend?.close(); backend = null })

async function open(page: Page, { count = 1, path = '/' } = {}) {
  const session = { id: 's1', title: 'Stand der Pakete', source: 'kanban', system: false, column: 'waiting', autoColumn: 'waiting', override: false, running: false, activity: '', initialPrompt: '', createdAt: T - 3600, updatedAt: T - 40, messageCount: 3, test: false, pending: [], paseo: [], paseoNote: '' }
  const server = { bootId: 'b', build: null, heartbeatMs: 60_000, title: session.title, streams: 0, sessionLoads: 0, sessions: [session], route: (p: string, _q: URLSearchParams, json: (body: unknown) => void) => {
    if (p === '/api/projects') json({ supported: true, projects: projects(count), labels: [], profiles: [], handoff: { status: 'ok' } })
    else if (p === '/api/sessions/s1') json({ session, messages: CHAT, hasMore: false })
    else return false
    return true
  } }
  backend = await startBackend(server, test.info().project.testDir)
  await page.addInitScript(() => {
    localStorage.setItem('hk_onboarded', '1')
    localStorage.setItem('hermes-ui.target', JSON.stringify({ kind: 'http', baseUrl: location.origin, token: 'test-token' }))
  })
  await page.goto(`${backend.origin}${path}`)
  await expect.poll(() => backend!.openStreams()).toBe(1)
}

test('a restart of Ace: a short one changes nothing, a longer one says so next to the dot', async ({ page }) => {
  await open(page)
  const dot = page.getByTestId('connection-dot')
  await expect(dot).toHaveAccessibleName('Live mit Agentbox verbunden')
  backend!.send('gateway', { connected: false })
  await page.waitForTimeout(1000)
  await expect(dot).toHaveAccessibleName('Live mit Agentbox verbunden')
  backend!.send('gateway', { connected: true })
  await page.waitForTimeout(3000)
  await expect(page.getByTestId('connection-text')).toHaveCount(0)
  backend!.send('gateway', { connected: false })
  await expect(page.getByTestId('connection-text')).toHaveText('Ace startet neu …')
  await expect(dot).toHaveAccessibleName('Ace startet neu …')
  await shot(page, 'dot-restarting')
  backend!.send('gateway', { connected: true })
  await expect(page.getByTestId('connection-text')).toHaveCount(0)
  await expect(dot).toHaveAccessibleName('Live mit Agentbox verbunden')
})

for (const [form, width] of Object.entries(WIDTHS)) {
  for (const count of [5, 12]) {
    test(`${form}: labels with ${count} projects`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 })
      await open(page, { count, path: width >= 1024 ? '/#settings/projects' : '/settings?section=projects' })
      const group = page.getByTestId('labels-group').filter({ visible: true })
      const label = group.getByText('Projekt', { exact: true })
      await label.scrollIntoViewIfNeeded()
      const box = (await label.boundingBox())!
      expect(box.width).toBeGreaterThan(box.height)
      const last = group.getByTestId(`labels-project-Projekt mit langem Namen ${count - 1}`)
      if (count > 5) {
        await expect(last).toHaveCount(0)
        await group.getByTestId('labels-project').click()
        await group.getByTestId('labels-project-search').fill(`namen ${count - 1}`)
        await expect(group.getByTestId(/^labels-project-Projekt/)).toHaveCount(1)
        await group.getByTestId('labels-project-search').fill('')
      }
      await shot(page, `labels-${count}-${form}`)
      for (const p of await group.getByTestId(/^labels-project-/).all()) {
        const b = (await p.boundingBox())!
        expect(b.x).toBeGreaterThanOrEqual(0)
        expect(b.x + b.width).toBeLessThanOrEqual(width)
      }
      await last.click()
      if (count > 5) await expect(group.getByTestId('labels-project')).toContainText(`Projekt mit langem Namen ${count - 1}`)
      else await expect(last).toBeChecked()
    })
  }

  test(`${form}: a wide table scrolls, an agent notice has no ids`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await open(page)
    await page.getByText('Stand der Pakete').filter({ visible: true }).first().click()
    await expect(page.getByText('„Login reparieren“ ist fertig')).toBeVisible()
    await expect(page.getByText('„Deploy“ wartet auf eine Freigabe: run shell command')).toBeVisible()
    await expect(page.getByText('Zusammenfassen', { exact: true })).toBeVisible()
    const code = page.getByText('npm install -D adapter', { exact: true })
    // In the middle of its cell's sentence, not a block of its own.
    expect(await code.evaluate((e) => getComputedStyle(e as never).display)).toBe('inline')
    const end = page.getByText('fertig', { exact: true })
    await end.scrollIntoViewIfNeeded()
    const b = (await end.boundingBox())!
    expect(b.x + b.width).toBeLessThanOrEqual(width)
    await shot(page, `table-end-${form}`)
    await code.evaluate((e) => { let n = e as unknown as { scrollLeft: number; parentElement: never } | null; while (n) { n.scrollLeft = 0; n = n.parentElement } })
    await shot(page, `table-${form}`)
  })
}
