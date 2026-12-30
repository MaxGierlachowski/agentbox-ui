// Real-backend swipe rating (kanban t_8bf06f96 item 4): swipe-rate.spec.ts only exercises the
// `/demo?bot=1` fixture. This spins up the REAL server (server/test/helpers/server.mjs) with a fake
// Hermes gateway, lets a real system-bot post land through the production #publish path (ADR 0032),
// swipes it for real in a browser, and checks the reaction PERSISTED in the server's own data dir
// (data/system-bot.json) and in GET /api/feedback -- not just the in-page UI state. Also exercises a
// real vertical drag (scroll) over a post row against this real backend: must not rate, must move
// the feed (ported from the independent verification harness used for kanban t_23350b9e/t_8bf06f96).
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect, test, type Locator, type Page } from '@playwright/test'

const load = <T,>(rel: string): Promise<T> => import(pathToFileURL(path.resolve(__dirname, '../../server/test/helpers', rel)).href)
type ServerHelpers = typeof import('../../server/test/helpers/server.mjs')
type GatewayHelpers = typeof import('../../server/test/helpers/fake-gateway.mjs')
const DIST = path.resolve(__dirname, '..', 'dist-web')
const TOKEN = 'e2e-swipe-live-token-0123456789'

test.describe.configure({ mode: 'serial' })
test.use({ locale: 'en-GB' })

let srv: Awaited<ReturnType<ServerHelpers['startServer']>>
let gw: Awaited<ReturnType<GatewayHelpers['fakeGateway']>>
let reportId: string
let askId: string

/** A real horizontal/vertical mouse drag (desktop): held down, moved in `steps`, released -- no
 * synthetic events, exactly what a user's trackpad/mouse produces. */
async function drag(page: Page, target: Locator, dx: number, dy: number) {
  await target.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  let box = (await target.boundingBox())!
  const height = page.viewportSize()!.height
  for (let i = 0; i < 30; i++) {
    if (box.y < 0 || box.y + 30 > height) await target.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await page.waitForTimeout(100)
    const next = (await target.boundingBox())!
    const still = next.y === box.y && next.x === box.x
    box = next
    if (still && box.y >= 0 && box.y + 30 <= height) break
  }
  const x0 = box.x + box.width / 2
  const y0 = box.y + Math.min(24, box.height / 2)
  const steps = 12
  await page.mouse.move(x0, y0)
  await page.mouse.down()
  for (let i = 1; i <= steps; i++) await page.mouse.move(x0 + (dx * i) / steps, y0 + (dy * i) / steps)
  await page.mouse.up()
}

const row = (page: Page, id: string) => page.getByTestId(`quick-${id}`).filter({ visible: true })
const storeFile = () => JSON.parse(fs.readFileSync(path.join(srv.dataDir, 'system-bot.json'), 'utf8'))
const fileReaction = (id: string) => storeFile().reactions?.[id]?.reaction ?? null
async function waitFileReaction(id: string, want: string | null) {
  for (let i = 0; i < 80; i++) {
    if (fileReaction(id) === want) return
    await new Promise((r) => setTimeout(r, 100))
  }
}

test.beforeAll(async () => {
  test.setTimeout(90_000)
  test.skip(!fs.existsSync(path.join(DIST, 'index.html')), 'no web export (npm run web:export)')
  const { startServer, fakeHermesSchema } = await load<ServerHelpers>('server.mjs')
  const { fakeGateway } = await load<GatewayHelpers>('fake-gateway.mjs')
  const answers: Array<() => Promise<string>> = []
  let started: Promise<typeof gw> | undefined
  srv = await startServer({ AGENTBOX_UI_DIR: DIST, AGENTBOX_UI_LANG: 'en', AGENTBOX_UI_TOKEN: TOKEN }, {
    home: (dir: string) => {
      const hermesHome = path.join(dir, 'hermes')
      fs.mkdirSync(hermesHome, { recursive: true })
      started = fakeGateway(hermesHome, {
        handlers: {
          'reload.mcp': () => ({ status: 'reloaded' }),
          'profiles.create': (params: { name: string; soul?: string }) => {
            const home = path.join(hermesHome, 'profiles', params.name)
            fs.mkdirSync(home, { recursive: true })
            fs.writeFileSync(path.join(home, 'SOUL.md'), params.soul || '')
            return { ok: true, name: params.name, path: home, soul_written: !!params.soul, model_set: false, mirrored: {}, warnings: [] }
          },
          'session.create': (params: { profile?: string }) => ({ session_id: params.profile ? `ace-${Math.random().toString(36).slice(2)}` : `chat-${Math.random().toString(36).slice(2)}` }),
          'prompt.submit': (params: { session_id: string }) => {
            const answer = answers.shift() ?? (async () => JSON.stringify({ involve: 'silent', confidence: 90, reason: 'nothing' }))
            setTimeout(async () => {
              const reply = await answer()
              gw.emit({ type: 'message.delta', session_id: params.session_id, payload: { text: reply } })
              gw.emit({ type: 'message.complete', session_id: params.session_id, payload: {} })
            }, 20)
            return { status: 'streaming' }
          },
        },
      })
    },
    stateDb: async (file: string) => {
      const db = await fakeHermesSchema(file)
      const now = Date.now() / 1000
      db.prepare('INSERT INTO sessions (id, source, title, started_at, last_activity_at, message_count) VALUES (?, ?, ?, ?, ?, ?)').run('s-deploy', 'cli', 'Deploy the alpha service', now - 3600, now - 600, 2)
      db.prepare('INSERT INTO sessions (id, source, title, started_at, last_activity_at, message_count) VALUES (?, ?, ?, ?, ?, ?)').run('s-review', 'cli', 'Old card up for review', now - 7200, now - 7000, 1)
      db.close()
    },
  })
  gw = await started!
  for (let i = 0; i < 200; i++) {
    const h = await (await fetch(`${srv.base}/api/health`, { headers: { Authorization: `Bearer ${TOKEN}` } })).json()
    if (h.gateway) break
    await new Promise((r) => setTimeout(r, 50))
  }
  const api = (p: string, opts: RequestInit = {}) => fetch(`${srv.base}${p}`, { ...opts, headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json', ...(opts.headers as Record<string, string> | undefined) } })
  const untilQuick = async (pred: (x: any) => boolean) => {
    for (let i = 0; i < 300; i++) {
      const items = (await (await api('/api/quick')).json()).items as any[]
      const hit = items.find(pred)
      if (hit) return hit
      await new Promise((r) => setTimeout(r, 100))
    }
    const sbLog = await (await api('/api/system-bot')).json().catch(() => null)
    throw new Error('post did not land: ' + srv.log().slice(-6000) + '\n\nsystem-bot: ' + JSON.stringify(sbLog))
  }
  // Two real posts through the production #publish path (ADR 0032/0037): 'ask' is the involve type the
  // built-in post policy actually posts (status/FYI and pure acting never reach the feed) -- both get the
  // same up/down rating controls as any other post, independent of their involve type.
  await api('/api/settings', { method: 'PUT', body: JSON.stringify({ systemBot: { enabled: true, debounceSeconds: 0, quietHours: null } }) })
  answers.push(async () => JSON.stringify({ involve: 'ask', message: 'Deploy checked, all green. Archive the card?', cardId: 's-deploy', proposal: { action: 'archive' }, confidence: 90, reason: 'finished' }))
  await api('/api/notify', { method: 'POST', body: JSON.stringify({ title: 'Deploy finished', group: 'deploys', sessionId: 's-deploy', text: 'check it' }) })
  const report = await untilQuick((x) => !!x.bot)
  reportId = report.id
  answers.push(async () => JSON.stringify({ involve: 'ask', message: 'Nothing happened here for a while. Archive it?', cardId: 's-review', proposal: { action: 'snooze' }, confidence: 60, reason: 'idle' }))
  await api('/api/notify', { method: 'POST', body: JSON.stringify({ title: 'Weekly review', group: 'review', sessionId: 's-review', text: 'look at old cards' }) })
  const ask = await untilQuick((x) => !!x.bot && x.id !== reportId)
  askId = ask.id
})
test.afterAll(async () => { await gw?.close(); await srv?.stop() })
test.beforeEach(({ page }) => page.addInitScript(() => localStorage.setItem('hk_onboarded', '1')))

async function signInAndOpenChat(page: Page) {
  await page.goto(`${srv.base}/`)
  await page.getByPlaceholder(/AGENTBOX_UI_TOKEN/).fill(TOKEN)
  await page.getByRole('button', { name: 'Sign in' }).click()
  const chatTab = page.getByRole('tab', { name: 'Chat' }).filter({ visible: true })
  await expect(chatTab).toHaveCount(1, { timeout: 10_000 })
  await chatTab.first().click()
}

test('swipe right on a real backend post rates it useful, persisted in the data dir and GET /api/feedback', async ({ page }) => {
  await signInAndOpenChat(page)
  const report = row(page, reportId)
  await expect(report).toBeVisible({ timeout: 20_000 })
  await drag(page, report, 170, 0)
  await expect(page.getByTestId(`bot-up-${reportId}`)).toHaveAttribute('aria-selected', 'true')
  await waitFileReaction(reportId, 'up')
  expect(fileReaction(reportId)).toBe('up')
  const exported = (await (await fetch(`${srv.base}/api/feedback`, { headers: { Authorization: `Bearer ${TOKEN}` } })).json()).reactions
  expect(exported.find((r: any) => r.postId === reportId)?.reaction).toBe('up')
})

test('a real vertical drag over a post scrolls the feed and does not rate it', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 260 }) // forces the 2-post feed to overflow, so the drag has something real to scroll
  await signInAndOpenChat(page)
  const ask = row(page, askId)
  await expect(ask).toBeVisible({ timeout: 20_000 })
  const before = (await ask.boundingBox())!.y
  await drag(page, ask, 4, -260)
  await page.waitForTimeout(500)
  const after = (await ask.boundingBox().catch(() => null))?.y ?? null
  expect(after).not.toBeNull()
  expect(Math.abs((after as number) - before)).toBeGreaterThan(20)
  expect(fileReaction(askId)).toBeNull()
  await expect(page.getByTestId(`bot-up-${askId}`)).toHaveAttribute('aria-selected', 'false')
  await expect(page.getByTestId(`bot-down-${askId}`)).toHaveAttribute('aria-selected', 'false')
})

test('a script proposal offers an explicit No alongside the answers and Later', async ({ page }) => {
  const posts = `${srv.base}/api/system-bot/posts`
  const headers = { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' }
  const body = JSON.stringify({ key: 'report:weekly', message: 'Which report should I prepare?', choices: ['Summary', 'Full report', 'Charts'] })
  const { id } = await (await fetch(posts, { method: 'POST', headers, body })).json()
  await signInAndOpenChat(page)
  await expect(page.getByTestId(`bot-act-${id}-a2`)).toHaveText('Full report')
  await expect(page.getByTestId(`bot-later-${id}`)).toBeVisible()
  await expect(page.getByTestId(`bot-reply-${id}`)).toBeVisible()
  await page.getByTestId(`bot-no-${id}`).click()
  await expect(row(page, id)).toHaveCount(0)
  expect((await (await fetch(`${posts}/${encodeURIComponent(id)}`, { headers })).json()).answer).toEqual({ rejected: true })
})
