/// <reference types="node" />
// The board tools for chats (ADR 0031) as the user sees them: the real backend (dist-web, a fake Hermes gateway)
// registers `agentbox-ui mcp` in Hermes' config.yaml; an MCP client started from that entry creates a card, a
// draft and moves a card to Done, and the open board shows each change live (same SSE path as UI actions).
// Needs the backend's dependencies (npm ci at the repository root) and a web export (npm run web:export).
// SHOTS_DIR=<dir>: also saves a screenshot per engine.
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect, test } from '@playwright/test'

const DIST = path.resolve(__dirname, '..', 'dist-web')
const load = <T,>(rel: string): Promise<T> => import(pathToFileURL(path.resolve(__dirname, '../../server/test/helpers', rel)).href)
type ServerHelpers = typeof import('../../server/test/helpers/server.mjs')
type GatewayHelpers = typeof import('../../server/test/helpers/fake-gateway.mjs')
type McpHelpers = typeof import('../../server/test/helpers/mcp-client.mjs')
const TOKEN = 'e2e-board-tools-token-0123456789'

test.describe.configure({ mode: 'serial' })
test.use({ locale: 'en-GB' })

let srv: Awaited<ReturnType<ServerHelpers['startServer']>>
let gw: Awaited<ReturnType<GatewayHelpers['fakeGateway']>>
let mcp: Awaited<ReturnType<McpHelpers['mcpClient']>>

test.beforeAll(async () => {
  test.skip(!fs.existsSync(path.join(DIST, 'index.html')), 'no web export (npm run web:export)')
  const { startServer, fakeHermesSchema } = await load<ServerHelpers>('server.mjs')
  const { fakeGateway } = await load<GatewayHelpers>('fake-gateway.mjs')
  const { mcpClient } = await load<McpHelpers>('mcp-client.mjs')
  let started: Promise<typeof gw> | undefined
  srv = await startServer({ AGENTBOX_UI_DIR: DIST, AGENTBOX_UI_LANG: 'en', AGENTBOX_UI_AUTOMATIONS: 'off', AGENTBOX_UI_TOKEN: TOKEN }, {
    home: (dir: string) => {
      fs.mkdirSync(path.join(dir, 'hermes'), { recursive: true })
      fs.writeFileSync(path.join(dir, 'hermes', 'config.yaml'), '# Hermes\nmodel:\n  default: some-model\n')
      started = fakeGateway(path.join(dir, 'hermes'))
    },
    stateDb: async (file: string) => {
      const db = await fakeHermesSchema(file)
      const at = Date.now() / 1000 - 3600
      db.prepare('INSERT INTO sessions (id, source, title, started_at, last_activity_at, message_count) VALUES (?, ?, ?, ?, ?, ?)').run('20261216_090000_notes', 'cli', 'Release notes for 2.4', at, at + 60, 2)
      db.prepare('INSERT INTO messages (session_id, role, content, timestamp) VALUES (?, ?, ?, ?)').run('20261216_090000_notes', 'user', 'Draft the release notes for 2.4.', at)
      db.prepare('INSERT INTO messages (session_id, role, content, timestamp) VALUES (?, ?, ?, ?)').run('20261216_090000_notes', 'assistant', 'Here is a draft grouped by area.', at + 60)
      db.close()
    },
  })
  gw = await started!
  for (let i = 0; i < 200; i++) {
    const h = await (await fetch(`${srv.base}/api/health`, { headers: { Authorization: `Bearer ${TOKEN}` } })).json()
    if (h.gateway) break
    await new Promise((r) => setTimeout(r, 50))
  }
  mcp = await mcpClient(path.join(srv.home, 'hermes'))
})
test.afterAll(async () => { await mcp?.close(); await gw?.close(); await srv?.stop() })
// The first-start onboarding after a sign-in is onboarding.spec.ts' subject; here the board right away.
test.beforeEach(({ page }) => page.addInitScript(() => localStorage.setItem('hk_onboarded', '1')))

test('cards created and moved through the MCP tools show up on the open board, live', async ({ page }, info) => {
  await page.goto(`${srv.base}/`)
  await page.getByPlaceholder(/AGENTBOX_UI_TOKEN/).fill(TOKEN)
  await page.getByRole('button', { name: 'Sign in' }).click()
  const col = (c: string) => page.getByTestId(`board-column-${c}`)
  await expect(col('waiting').getByText('Release notes for 2.4', { exact: true })).toBeVisible()

  // The page stays open: every change below reaches it without a reload.
  await mcp.call('card_move', { session_id: '20261216_090000_notes', column: 'done' })
  await expect(col('done').getByText('Release notes for 2.4', { exact: true })).toBeVisible()
  await expect(col('waiting').getByText('Release notes for 2.4', { exact: true })).toHaveCount(0)

  await mcp.call('card_create', { prompt: 'Plan the office move for January', title: 'Office move plan', draft: true })
  await expect(col('new').getByText('Office move plan', { exact: true })).toBeVisible()

  const created = await mcp.call('card_create', { prompt: 'Summarise the quarterly numbers', title: 'Quarterly summary' })
  const id = created.match(/started: (\S+) \|/)![1]
  await expect(page.getByText('Quarterly summary', { exact: true }).first()).toBeVisible()
  await expect.poll(() => gw.submitted().some((p: { session_id: string }) => p.session_id === id)).toBe(true)

  if (process.env.SHOTS_DIR) {
    fs.mkdirSync(process.env.SHOTS_DIR, { recursive: true })
    await page.waitForTimeout(400)
    await page.screenshot({ path: path.join(process.env.SHOTS_DIR, `board-tools-${info.project.name}.png`) })
  }
})

test('Skills & MCPs: agentbox-ui is built in and locked (no switch, no edit, no remove)', async ({ page }, info) => {
  await page.goto(`${srv.base}/`)
  await page.getByPlaceholder(/AGENTBOX_UI_TOKEN/).fill(TOKEN)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.getByTestId('tab-library').click()
  await page.getByRole('tab', { name: /MCP servers/ }).click()
  const card = page.getByTestId('library-card').filter({ hasText: 'agentbox-ui' })
  await expect(card.getByTestId('builtin-badge')).toBeVisible()
  await expect(card.getByRole('switch')).toHaveCount(0)
  await card.click()
  const detail = page.getByTestId('library-detail')
  await expect(detail.getByTestId('builtin-notice')).toBeVisible()
  await expect(detail.getByTestId('edit-mcp')).toHaveCount(0)
  await expect(detail.getByTestId('delete')).toHaveCount(0)
  await expect(detail.getByTestId('managed-switch')).toHaveCount(0)
  await expect(detail.getByRole('switch')).toHaveCount(0)
  if (process.env.SHOTS_DIR) {
    await page.waitForTimeout(400)
    await page.screenshot({ path: path.join(process.env.SHOTS_DIR, `library-builtin-${info.project.name}.png`) })
  }
})
