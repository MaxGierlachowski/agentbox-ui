// The board must never silently keep a stale state (shared/live-stream.ts, lib/store.ts): a stream that
// stays open but delivers nothing is replaced and the board refetched; a backend restart refetches exactly
// once (not once for the reconnect and again for the new boot id). And the "new version" hint of plain
// web. The backend is a stand-in (live-backend.mjs) that serves the web export and a small API from
// `server` on one origin: the app talks plain HTTP to it (a saved `http` target), its event stream stays
// open after hello without ever sending a ping, until the test ends it. With SHOTS_DIR set it
// writes $SHOTS_DIR/port19-<engine>-<desktop|phone>.png of the hint.
import { expect, test, type Page } from '@playwright/test'
import { startBackend } from './live-backend.mjs'

type Server = { bootId: string; build: string | null; heartbeatMs: number; title: string; streams: number; sessionLoads: number }
type Backend = Awaited<ReturnType<typeof startBackend>>

let backend: Backend | null = null
const openStreams = () => backend?.openStreams() ?? 0
const endStreams = () => backend?.endStreams()
test.afterEach(async () => {
  await backend?.close()
  backend = null
})

async function liveBoard(page: Page, patch: Partial<Server> = {}) {
  const server: Server = { bootId: 'boot-1', build: null, heartbeatMs: 15000, title: 'Release-Notizen schreiben', streams: 0, sessionLoads: 0, ...patch }
  backend = await startBackend(server, test.info().project.testDir)
  // The backend that serves this UI, reached over plain HTTP on the same origin.
  await page.addInitScript(() => {
    localStorage.setItem('hermes-ui.target', JSON.stringify({ kind: 'http', baseUrl: location.origin, token: 'test-token' }))
  })
  await page.goto(`${backend.origin}/`)
  await expect(page.getByText(server.title).first()).toBeVisible({ timeout: 20_000 })
  await expect.poll(openStreams).toBe(1)
  return server
}

test('a stream that stays open but delivers nothing is replaced and the board resyncs', async ({ page }) => {
  // heartbeat 1 s: the connection stays open after hello, but no ping ever follows.
  const server = await liveBoard(page, { heartbeatMs: 1000 })
  const streams = server.streams
  // The change happens while no stream delivers it (no `session` event is ever sent).
  server.title = 'Release-Notizen geschrieben'
  await expect.poll(() => server.streams, { timeout: 8000 }).toBeGreaterThan(streams)
  await expect(page.getByText('Release-Notizen geschrieben').first()).toBeVisible({ timeout: 5000 })
})

test('a backend restart resyncs once, not once for the reconnect and again for the new boot id', async ({ page }) => {
  const server = await liveBoard(page)
  const loads = server.sessionLoads
  server.title = 'Release-Notizen geschrieben'
  server.bootId = 'boot-2'
  endStreams() // the backend went away; the app reconnects after its backoff and gets the new boot id
  await expect(page.getByText('Release-Notizen geschrieben').first()).toBeVisible({ timeout: 8000 })
  await expect.poll(() => server.streams).toBe(2)
  await page.waitForTimeout(1500)
  expect(server.sessionLoads - loads).toBe(1)
})

for (const form of ['desktop', 'phone'] as const) {
  test(`${form}: a newer UI build served by the backend offers a reload, once per build`, async ({ browser }, info) => {
    const ctx = await browser.newContext(form === 'phone'
      ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, locale: 'de-DE', timezoneId: 'Europe/Berlin' }
      : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, locale: 'de-DE', timezoneId: 'Europe/Berlin' })
    const page = await ctx.newPage()
    const server = await liveBoard(page, { build: 'a-newer-build' })
    const hint = page.getByTestId('new-version-hint').filter({ visible: true })
    await expect(hint).toBeVisible()
    await expect(hint).toContainText('Neue Version verfügbar')
    if (process.env.SHOTS_DIR) {
      if (form === 'desktop') await page.mouse.move(0, 0)
      await page.waitForTimeout(400)
      await page.screenshot({ path: `${process.env.SHOTS_DIR}/port19-${info.project.name}-${form}.png` })
    }
    // Later: gone, and the same build is not offered again after a reconnect.
    await page.getByTestId('new-version-later').filter({ visible: true }).click()
    await expect(hint).toHaveCount(0)
    const streams = server.streams
    endStreams()
    await expect.poll(() => server.streams, { timeout: 8000 }).toBeGreaterThan(streams)
    await page.waitForTimeout(500)
    await expect(hint).toHaveCount(0)
    await ctx.close()
  })
}

test('reloading for a new build keeps the text typed in a chat', async ({ page }) => {
  await liveBoard(page, { build: 'a-newer-build' })
  await page.getByText('Release-Notizen schreiben').first().click()
  const box = page.getByRole('textbox').filter({ visible: true }).last()
  await box.fill('Halb fertiger Gedanke')
  await page.evaluate(() => { (window as unknown as { beforeReload: boolean }).beforeReload = true })
  await page.getByTestId('new-version-reload').filter({ visible: true }).click()
  await page.waitForFunction(() => !(window as unknown as { beforeReload?: boolean }).beforeReload)
  await page.getByText('Release-Notizen schreiben').first().click()
  await expect(page.getByRole('textbox').filter({ visible: true }).last()).toHaveValue('Halb fertiger Gedanke')
  // Reloaded for that build: it is not offered again.
  await expect(page.getByTestId('new-version-hint')).toHaveCount(0)
})

for (const width of [1280, 390]) {
  test(`a new box invites to the first chat instead of showing empty columns (${width} px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 })
    const server = { bootId: 'boot-1', build: null, heartbeatMs: 15000, title: '', streams: 0, sessionLoads: 0, sessions: [] }
    backend = await startBackend(server, test.info().project.testDir)
    await page.addInitScript(() => localStorage.setItem('hermes-ui.target', JSON.stringify({ kind: 'http', baseUrl: location.origin, token: 'test-token' })))
    await page.goto(`${backend.origin}/`)
    const empty = page.getByTestId('board-empty')
    await expect(empty).toBeVisible({ timeout: 20_000 })
    if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/board-empty-${width}.png` })
    await empty.getByRole('button', { name: 'Neuer Chat' }).click()
    await expect(page.getByPlaceholder('Worum geht es?')).toBeVisible()
  })
}

test('a box whose setup was skipped says that Ace has no AI and leads to the setup', async ({ page }) => {
  let connected = false
  const server = {
    bootId: 'boot-1', build: null, heartbeatMs: 15000, title: '', streams: 0, sessionLoads: 0, sessions: [], install: 'agentbox',
    route: (p: string, _q: URLSearchParams, json: (body: unknown) => void) => { if (p !== '/api/box/ai') return false; json({ json: { connected } }); return true },
  }
  backend = await startBackend(server, test.info().project.testDir)
  await page.addInitScript(() => localStorage.setItem('hermes-ui.target', JSON.stringify({ kind: 'origin' })))
  await page.goto(`${backend.origin}/`)
  const banner = page.getByTestId('no-ai')
  await expect(banner).toBeVisible({ timeout: 20_000 })
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/no-ai.png` })
  await banner.getByRole('button', { name: 'KI verbinden' }).click()
  await expect(page.getByTestId('settings-section-ai')).toBeVisible()
  connected = true
  await page.goto(`${backend.origin}/`)
  await expect(page.getByTestId('board-empty')).toBeVisible({ timeout: 20_000 })
  await expect(banner).toHaveCount(0)
})

test('a message of a colleague shows their name, the owner\'s does not', async ({ page }) => {
  const text = (role: string, id: number, body: string, meta: object[] = []) => ({ id, role, text: body, ts: 1_766_640_000 + id, attachments: [], meta })
  await page.route('**/api/sessions/*', async (route) => {
    const id = decodeURIComponent(new URL(route.request().url()).pathname.split('/').pop()!)
    const { sessions } = await (await fetch(`${backend!.origin}/api/sessions`)).json()
    const messages = [text('user', 1, 'Is the report ready?', [{ kind: 'author', text: 'Zoë Berger' }]), text('assistant', 2, 'Yes, Zoë.'), text('user', 3, 'Send it to me too.')]
    await route.fulfill({ json: { session: sessions.find((s: { id: string }) => s.id === id), messages, hasMore: false } })
  })
  const server = await liveBoard(page)
  await page.getByText(server.title).first().click()
  await expect(page.getByText('Send it to me too.')).toBeVisible()
  await expect(page.getByTestId('message-author')).toHaveText(['Zoë Berger'])
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/message-author.png` })
})

test('the update agent gets one ordinary chat and its thread follows the backend restart', async ({ page }) => {
  const server = await liveBoard(page)
  const session = { id: 'update-chat', title: 'Backend aktualisieren', source: 'kanban', column: 'doing', running: true, pending: [], agents: [], updatedAt: Date.now() / 1000 }
  const requests: Record<string, unknown>[] = []
  await page.route('**/api/sessions', async (route) => {
    if (route.request().method() !== 'POST') return route.continue()
    requests.push(route.request().postDataJSON())
    if (requests.length === 1) return route.fulfill({ status: 503, json: { error: 'offline' } })
    return route.fulfill({ json: { session } })
  })
  await page.route('**/api/sessions/update-chat*', (route) => route.fulfill({ json: {
    session, messages: [{ role: 'assistant', text: server.bootId === 'boot-1' ? 'Update läuft' : 'Update abgeschlossen', ts: session.updatedAt }],
  } }))
  backend!.send('hello', { bootId: server.bootId, build: null, heartbeatMs: 15000, version: '0.17.1', install: 'git' })
  const start = page.getByTestId('backend-version-agent')
  await start.click()
  await expect(page.getByText(/Chatstart nicht bestätigt/)).toBeVisible()
  await expect(start).toBeEnabled()
  await start.click()
  await expect(page.getByText('Update läuft', { exact: true })).toBeVisible()
  expect(requests[1]).toEqual({ title: session.title, text: expect.stringContaining('agentbox-ui update --yes'), project: 'default', images: [], audio: null })
  server.bootId = 'boot-2'
  endStreams()
  await expect(page.getByText('Update abgeschlossen', { exact: true })).toBeVisible({ timeout: 10000 })
  expect(requests).toHaveLength(2)
})

test.describe('English backend hint', () => {
  test.use({ locale: 'en-US' })
  test('only a Git checkout offers the update agent', async ({ page }) => {
    const server = await liveBoard(page)
    const hello = { bootId: server.bootId, build: null, heartbeatMs: 15000, version: '0.17.1' }
    backend!.send('hello', { ...hello, install: 'other' })
    await expect(page.getByTestId('backend-version-release')).toBeVisible()
    await expect(page.getByTestId('backend-version-agent')).toHaveCount(0)
    backend!.send('hello', { ...hello, install: 'git' })
    await expect(page.getByRole('button', { name: 'Update with an agent' })).toBeVisible()
    await expect(page.getByTestId('backend-version-copy')).toHaveText('Copy command')
    await page.getByTestId('backend-version-later').click()
    await expect(page.getByTestId('backend-version-hint')).toHaveCount(0)
  })
})
