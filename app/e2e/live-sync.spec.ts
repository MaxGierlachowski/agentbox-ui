// The board must never silently keep a stale state (shared/live-stream.ts, lib/store.ts): a stream that
// stays open but delivers nothing is replaced and the board refetched; a backend restart refetches exactly
// once (not once for the reconnect and again for the new boot id). And the "new version" hint of plain
// web. The backend is a stand-in (live-backend.mjs) that serves the web export and a small API from
// `server` on one origin: the app talks plain HTTP to it (a saved `http` target), its event stream stays
// open after hello without ever sending a ping, until the test ends it. With SHOTS_DIR set it
// writes $SHOTS_DIR/port19-<engine>-<desktop|phone>.png of the hint.
import { expect, test, type Page } from '@playwright/test'
import { fakeSpeech } from './fake-speech'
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

test('car mode keeps the cached board locked if permission refresh fails on reconnect', async ({ page }) => {
  await page.setViewportSize({ width: 773, height: 601 })
  await page.addInitScript(() => localStorage.setItem('hk_car_mode', '1'))
  const server = await liveBoard(page)
  const reconnect = page.getByRole('button', { name: 'Erneut verbinden', exact: true })
  await expect(reconnect).toHaveCount(0)
  await page.route('**/api/inbox', (route) => route.fulfill({ status: 503, json: { error: 'unavailable' } }))
  const failed = page.waitForResponse((response) => response.url().endsWith('/api/inbox') && response.status() === 503)
  endStreams()
  await failed
  await expect(page.getByText(server.title).first()).toBeVisible()
  await expect(reconnect).toBeVisible()
  await page.getByRole('button', { name: 'Neuer Chat', exact: true }).click()
  const draft = page.getByRole('textbox', { name: 'Nachricht' })
  await expect(reconnect.last()).toBeVisible()
  await draft.fill('Prüfe den Bericht')
  await expect(page.getByRole('button', { name: 'Senden', exact: true })).toBeDisabled()
  await page.unroute('**/api/inbox')
  await reconnect.click()
  await expect(reconnect).toHaveCount(0)
  await expect(draft).toHaveValue('Prüfe den Bericht')
  await expect(page.getByRole('button', { name: 'Senden', exact: true })).toBeEnabled()
})

test('offline voice replies remain available for retry after reconnect', async ({ page }) => {
  await page.setViewportSize({ width: 773, height: 601 })
  await fakeSpeech(page, 'missing')
  await page.addInitScript(() => localStorage.setItem('hk_car_mode', '1'))
  const server = await liveBoard(page)
  await page.route('**/api/sessions/s1', (route) => route.fulfill({ json: {
    session: { id: 's1', title: server.title, column: 'waiting', pending: [], source: 'kanban', agents: [] }, messages: [],
  } }))
  await page.route('**/api/transcribe', (route) => route.fulfill({ status: 503, json: { error: 'unavailable' } }))
  await page.getByText(server.title).first().click()
  await page.getByRole('button', { name: 'Diktieren' }).click()
  await page.route('**/api/events', (route) => route.abort())
  endStreams()
  await page.getByRole('button', { name: 'Diktat beenden' }).click()
  const retry = page.getByRole('button', { name: 'Erneut senden' })
  await expect(retry).toBeDisabled()
  await page.unroute('**/api/events')
  await page.getByRole('button', { name: 'Erneut verbinden', exact: true }).click()
  await expect(retry).toBeEnabled()
})

test('a follow-up approval after an empty inbox needs an explicit next action', async ({ page }) => {
  await page.setViewportSize({ width: 773, height: 601 })
  await page.addInitScript(() => localStorage.setItem('hk_car_mode', '1'))
  await liveBoard(page)
  const request = (key: string) => ({
    source: 'hermes', key, title: 'Bericht', sessionId: 's1', at: Date.now(),
    prompt: { kind: 'approval', promptId: key, command: 'list', choices: ['once', 'deny'], at: Date.now() },
  })
  const update = (open: object[]) => backend?.send('inbox', { open, unread: 0 })
  // Opening the tab refreshes the inbox. Seed that response before sending live changes.
  await page.route('**/api/inbox', (route) => route.fulfill({ json: { open: [request('first')], items: [], unread: 0 } }))
  await page.getByRole('button', { name: /^Inbox/ }).click()
  const inbox = page.getByTestId('inbox-open')
  const allow = inbox.getByText('Einmal erlauben')
  await expect(allow).toBeVisible()
  update([])
  await expect(allow).toHaveCount(0)
  update([request('second')])
  await expect(inbox.getByText('Nächste Anfrage')).toBeVisible()
  await expect(allow).toHaveCount(0)
})

test('host playback uses one player and recovers from a blocked first play', async ({ page }) => {
  await page.setViewportSize({ width: 773, height: 601 })
  await page.addInitScript(() => {
    localStorage.setItem('hk_car_mode', '1')
    localStorage.setItem('hk_car_tts', '1')
    let players = 0
    let blocked = true
    class Player {
      onended?: () => void
      constructor() { document.documentElement.dataset.players = String(++players) }
      async play() {
        if (blocked) {
          blocked = false
          throw new DOMException('Tap to play', 'NotAllowedError')
        }
        setTimeout(() => this.onended?.(), 50)
      }
      pause() {}
    }
    Object.defineProperty(window, 'Audio', { value: Player })
  })
  await page.route('**/api/speech', (route) => route.fulfill({ json: { available: true } }))
  const server = await liveBoard(page)
  await page.route('**/api/sessions/s1', (route) => route.fulfill({ json: {
    session: { id: 's1', title: server.title, column: 'waiting', pending: [], source: 'kanban', agents: [] },
    messages: [{ id: 1, role: 'assistant', text: 'Der Bericht ist fertig. Alles ist geprüft.' }],
  } }))
  const chunks: number[] = []
  await page.route('**/api/sessions/s1/speech', async (route) => {
    chunks.push(route.request().postDataJSON().chunk)
    await route.fulfill({ contentType: 'audio/mpeg', body: 'ID3' })
  })
  await page.getByText(server.title).first().click()
  const read = page.getByText('Vorlesen', { exact: true })
  await read.click()
  await page.getByText('Audio abspielen', { exact: true }).click()
  await expect(read).toBeVisible()
  expect(chunks).toEqual([0, 1])
  await expect(page.locator('html')).toHaveAttribute('data-players', '1')
})

test('ordinary replies keep the final transcript when closing the thread during transcription', async ({ page }) => {
  await fakeSpeech(page, 'missing')
  const server = await liveBoard(page)
  const card = page.getByText(server.title, { exact: true }).first()
  await page.route('**/api/sessions/s1', (route) => route.fulfill({ json: {
    session: { id: 's1', title: server.title, column: 'waiting', pending: [], source: 'kanban', agents: [] }, messages: [],
  } }))
  let finish!: () => void
  const hold = new Promise<void>((resolve) => { finish = resolve })
  await page.route('**/api/transcribe', async (route) => {
    await hold
    await route.fulfill({ json: { text: 'Der Bericht ist fertig.' } })
  })
  await card.click()
  await page.getByRole('button', { name: 'Diktieren', exact: true }).click()
  const pending = page.waitForRequest('**/api/transcribe')
  await page.getByRole('button', { name: 'Diktat beenden', exact: true }).click()
  await pending
  await expect(page.getByRole('button', { name: 'Diktieren', exact: true })).toBeDisabled()
  const field = page.locator('textarea:visible')
  await page.keyboard.press('Escape')
  await expect(field).toHaveCount(0)
  const received = page.waitForResponse('**/api/transcribe', { timeout: 5000 }).catch(() => null)
  finish()
  await received
  await card.click()
  await expect(field).toHaveValue('Der Bericht ist fertig.')
})

test('car mode reconnects after the open thread was deleted', async ({ page }) => {
  await page.setViewportSize({ width: 773, height: 601 })
  await page.addInitScript(() => localStorage.setItem('hk_car_mode', '1'))
  const server = await liveBoard(page)
  let deleted = false
  await page.route('**/api/sessions/s1', (route) => deleted ? route.fulfill({ status: 404, json: { error: 'gone' } }) : route.fulfill({ json: {
    session: { id: 's1', title: server.title, column: 'waiting', pending: [], source: 'kanban', agents: [] }, messages: [],
  } }))
  await page.getByText(server.title).first().click()
  await expect(page.getByRole('button', { name: 'Diktieren' })).toBeVisible()
  await page.route('**/api/sessions?**', (route) => route.fulfill({ json: { sessions: [], nextCursor: null, gateway: true } }))
  deleted = true
  const gone = page.waitForResponse((response) => response.url().endsWith('/api/sessions/s1') && response.status() === 404)
  endStreams()
  await gone
  await expect(page.getByRole('button', { name: 'Erneut verbinden' })).toHaveCount(0)
})

test('a browser update restores the previous new chat draft for the active account', async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem('hermes-ui.drafts', JSON.stringify({ 'new-chat': 'Bitte prüfen' })))
  await liveBoard(page)
  await page.getByText('Neuer Chat', { exact: true }).first().click()
  await expect(page.locator('textarea:visible')).toHaveValue('Bitte prüfen')
})

test('dictation offers the configured service only when available', async ({ page }) => {
  await fakeSpeech(page, 'works')
  let available = true
  await page.route('**/api/transcribe', (route) => route.fulfill({ json: { available } }))
  await liveBoard(page)
  const general = async () => {
    await page.getByTestId('header-settings').click()
    await page.getByTestId('settings-nav-general').click()
    await expect(page.getByTestId('setting-theme')).toBeVisible()
  }
  await general()
  const host = page.getByRole('tab', { name: 'Immer Agentbox' })
  await expect(page.getByRole('tab', { name: 'Zuerst Browser' })).toHaveAttribute('aria-selected', 'true')
  await host.click()
  await page.reload()
  await expect(host).toHaveAttribute('aria-selected', 'true')
  available = false
  const checked = page.waitForResponse('**/api/transcribe')
  await page.reload()
  await checked
  await expect(page.getByTestId('setting-theme')).toBeVisible()
  await expect(host).toHaveCount(0)
  // The chosen service disappeared. Switching back to the device takes an explicit tap.
  await page.getByRole('button', { name: 'Browser verwenden' }).click()
  expect(await page.evaluate(() => localStorage.getItem('hk_host_dictation'))).toBe('0')
})

test('read aloud keeps text local by default and falls back when host speech is unavailable', async ({ page }) => {
  await page.setViewportSize({ width: 773, height: 601 })
  await page.addInitScript(() => {
    localStorage.setItem('hk_car_mode', '1')
    const enabled = localStorage.getItem('hk_car_tts') === '1'
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: class {} })
    Object.defineProperty(window, 'speechSynthesis', { value: {
      getVoices: () => [{ lang: 'de-DE', localService: enabled }],
      speak: () => { document.title = 'local' },
      cancel: () => {},
    } })
  })
  await page.route('**/api/speech', (route) => route.fulfill({ json: { available: true } }))
  const server = await liveBoard(page)
  await page.route('**/api/sessions/s1', (route) => route.fulfill({ json: {
    session: { id: 's1', title: server.title, column: 'waiting', pending: [], source: 'kanban', agents: [] },
    messages: [{ id: 1, role: 'assistant', text: 'Der Bericht ist fertig.' }],
  } }))
  let attempts = 0
  await page.route('**/api/sessions/s1/speech', (route) => {
    attempts++
    return attempts === 1 ? route.fulfill({ status: 503 }) : route.fulfill({ contentType: 'audio/ogg', body: 'undecodable' })
  })
  const read = async () => {
    await page.getByText(server.title).first().click()
    await page.getByText('Vorlesen', { exact: true }).click()
  }
  await page.getByText(server.title).first().click()
  await expect(page.getByText('Der Bericht ist fertig.')).toBeVisible()
  const dialog = page.waitForEvent('dialog')
  const click = page.getByRole('button', { name: 'Vorlesen', exact: true }).click()
  const question = await dialog
  expect(question.message()).toContain('Cloud')
  await question.dismiss()
  await click
  expect(attempts).toBe(0)
  await page.evaluate(() => localStorage.setItem('hk_car_tts', '1'))
  await page.goto(backend!.origin)
  await read()
  await expect(page).toHaveTitle('local')
  expect(attempts).toBe(1)
  await page.goto(backend!.origin)
  await read()
  await expect(page).toHaveTitle('local')
  expect(attempts).toBe(2)
})

test('always using Agentbox never starts browser recognition during a slow status check', async ({ page }) => {
  await fakeSpeech(page, 'works')
  await page.addInitScript(() => localStorage.setItem('hk_host_dictation', '1'))
  let finish!: () => void
  const hold = new Promise<void>((resolve) => { finish = resolve })
  await page.route('**/api/transcribe', async (route) => {
    if (route.request().method() === 'GET') {
      await hold
      return route.fulfill({ json: { available: true } })
    }
    await route.fulfill({ json: { text: 'Bericht prüfen' } })
  })
  const server = await liveBoard(page)
  await page.route('**/api/sessions/s1', (route) => route.fulfill({ json: {
    session: { id: 's1', title: server.title, column: 'waiting', pending: [], source: 'kanban', agents: [] }, messages: [],
  } }))
  await page.getByText(server.title).first().click()
  await page.getByRole('button', { name: 'Diktieren', exact: true }).click()
  finish()
  await page.getByRole('button', { name: 'Diktat beenden', exact: true }).click()
  expect(await page.evaluate(() => '__starts' in window)).toBe(false)
  await expect(page.locator('textarea:visible')).toHaveValue('Bericht prüfen')
  backend!.send('gateway', { connected: false })
  await expect(page.getByTestId('connection-text').first()).toBeVisible()
  await page.getByRole('button', { name: 'Diktieren', exact: true }).click()
  await expect(page.getByText('Diktat über die Agentbox ist nicht verfügbar. Prüfe die Einstellungen unter Allgemein.')).toBeVisible()
  expect(await page.evaluate(() => '__starts' in window)).toBe(false)
})

test('dictation recovers from a temporary provider status failure', async ({ page }) => {
  let checks = 0
  await page.route('**/api/transcribe', (route) => ++checks === 1
    ? route.fulfill({ status: 503 })
    : route.fulfill({ json: { available: true } }))
  await liveBoard(page)
  await page.getByTestId('header-settings').click()
  await page.getByTestId('settings-nav-general').click()
  await expect(page.getByRole('tab', { name: 'Immer Agentbox' })).toBeVisible()
  expect(checks).toBe(2)
})

test('finished answers show a speaker without hover and hide it when local voices disappear', async ({ page }) => {
  await page.addInitScript(() => {
    const engine = Object.assign(new EventTarget(), {
      getVoices: () => [{ lang: 'de-DE', localService: !document.documentElement.hasAttribute('data-muted') }],
      speak: () => { document.title = 'playing' }, cancel: () => { document.title = 'stopped' },
    })
    Object.defineProperty(window, 'speechSynthesis', { value: engine })
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: class {} })
  })
  const server = await liveBoard(page)
  await page.route('**/api/sessions/s1', (route) => route.fulfill({ json: {
    session: { id: 's1', title: server.title, column: 'waiting', pending: [], source: 'kanban', agents: [] },
    messages: [
      { id: 1, role: 'user', text: 'Prüfen' },
      { id: 2, role: 'assistant', text: 'Der Bericht ist fertig.' },
      { id: 3, role: 'assistant', text: 'Die Tabelle ist fertig.' },
      { id: 4, role: 'assistant', text: 'Noch in Arbeit', live: true },
    ],
  } }))
  await page.getByText(server.title).first().click()
  await page.mouse.move(0, 0)
  const read = page.getByRole('button', { name: 'Vorlesen', exact: true })
  await expect(read).toHaveCount(2)
  await expect(read.first()).toHaveCSS('opacity', '1')
  await expect(read.first()).toHaveText('')
  await read.first().click()
  await expect(page).toHaveTitle('playing')
  await page.getByRole('button', { name: 'Vorlesen stoppen' }).click()
  await expect(page).toHaveTitle('stopped')
  await page.evaluate(() => {
    document.documentElement.setAttribute('data-muted', '')
    speechSynthesis.dispatchEvent(new Event('voiceschanged'))
  })
  await expect(read).toHaveCount(0)
})

test('host playback is selectable outside car mode without a browser voice', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, 'speechSynthesis', { value: undefined }))
  await page.route('**/api/speech', (route) => route.fulfill({ json: { available: true } }))
  await liveBoard(page)
  await page.getByTestId('header-settings').click()
  await page.getByTestId('settings-nav-general').click()
  const toggle = page.getByTestId('host-speech')
  await expect(toggle).toHaveAttribute('aria-selected', 'false')
  await toggle.click()
  await page.reload()
  await expect(toggle).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByTestId('car-mode')).toHaveAttribute('aria-checked', 'false')
})

for (const transient of [true, false]) {
  test('read aloud asks before using a different language on the host' + (transient ? ' after retrying a failed check' : ''), async ({ page }) => {
    let checks = 0
    await page.addInitScript(() => {
      Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: class {} })
      Object.defineProperty(window, 'speechSynthesis', { value: { getVoices: () => [{ lang: 'de', localService: true }] } })
    })
    await page.route('**/api/speech', (route) => ++checks === 1 && transient
      ? route.fulfill({ status: 503 }) : route.fulfill({ json: { available: true } }))
    const server = await liveBoard(page)
    await page.route('**/api/sessions/s1', (route) => route.fulfill({ json: {
      session: { id: 's1', title: server.title, column: 'waiting', pending: [], source: 'kanban', agents: [] },
      messages: [{ id: 1, role: 'assistant', text: 'The report is ready.' }],
    } }))
    await page.getByText(server.title).first().click()
    await expect.poll(() => checks).toBe(transient ? 2 : 1)
    const question = page.waitForEvent('dialog')
    const click = page.getByRole('button', { name: 'Vorlesen', exact: true }).click()
    await (await question).dismiss()
    await click
  })
}

test('the speaker stays disabled until microphone input has settled', async ({ page }) => {
  await fakeSpeech(page, 'missing')
  await page.addInitScript(() => {
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: class {} })
    Object.defineProperty(window, 'speechSynthesis', { value: { getVoices: () => [{ lang: 'de', localService: true }] } })
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { value: () => new Promise((resolve) => {
      window.addEventListener('grant', () => resolve({ getTracks: () => [] }), { once: true })
    }) })
  })
  await page.goto('/demo?thread=demo-site')
  const speaker = page.getByRole('button', { name: 'Vorlesen', exact: true }).last()
  await expect(speaker).toBeEnabled()
  await page.getByRole('button', { name: 'Diktieren', exact: true }).click()
  await expect(speaker).toBeDisabled()
  await page.evaluate(() => window.dispatchEvent(new Event('grant')))
  await page.getByRole('button', { name: 'Diktat beenden', exact: true }).click()
  await expect(speaker).toBeEnabled()
})
