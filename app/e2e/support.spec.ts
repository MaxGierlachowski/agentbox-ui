// Support chat (app/support.tsx) against a fake Chatwoot inbox: nothing is sent before the first message, a reply
// shows in the chat, and after a restart as a toast. Reachable without a backend (pairing screen). With SHOTS_DIR
// set, the test also writes $SHOTS_DIR/support-<form>-<project>.png.
import { expect, test, type Page } from '@playwright/test'

const SHOTS = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env.SHOTS_DIR

type Message = { id: number; content: string; message_type: number; created_at: number; sender?: { name: string } }

async function fakeChatwoot(page: Page) {
  const messages: Message[] = []
  const requests: string[] = []
  const contacts: unknown[] = []
  const add = (content: string, message_type: number, sender?: { name: string }) => messages.push({ id: messages.length + 1, content, message_type, created_at: Date.now() / 1000, sender })
  await page.route('**/public/api/v1/inboxes/**', (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname.replace(/^.*\/inboxes\/[^/]+/, '')
    const post = request.method() === 'POST'
    requests.push(`${request.method()} ${path}`)
    if (path === '/contacts') { contacts.push(request.postDataJSON()); return route.fulfill({ json: { source_id: 'device-1' } }) }
    if (path === '/contacts/device-1/conversations') return route.fulfill({ json: post ? { id: 1, status: 'open' } : messages.length ? [{ id: 1, status: 'open' }] : [] })
    if (post) add(request.postDataJSON().content, 0)
    return route.fulfill({ json: post ? {} : messages })
  })
  return { requests, contacts, reply: (text: string) => add(text, 1, { name: 'Max' }) }
}

for (const [form, viewport] of [['desktop', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844 }]] as const) {
  test(`${form}: from the pairing screen, write, get a reply`, async ({ page }, info) => {
    await page.setViewportSize(viewport)
    const chatwoot = await fakeChatwoot(page)
    await page.goto('/pair')
    await page.getByTestId('pair-support').click()
    const input = page.getByTestId('support-input')
    await expect(input).toBeVisible()
    expect(chatwoot.requests).toEqual([])

    await input.fill('Der QR Code wird nicht erkannt.')
    await page.getByTestId('support-send').click()
    await expect(page.getByTestId('support-own')).toContainText('Der QR Code wird nicht erkannt.')
    await expect(input).toHaveValue('')
    expect(chatwoot.contacts).toEqual([{ name: 'Agentbox UI', custom_attributes: { app_version: expect.any(String), platform: 'web' } }])

    chatwoot.reply('Hilft ein neuer Code mit agentbox-ui pair?')
    await expect(page.getByTestId('support-reply').last()).toContainText('Hilft ein neuer Code', { timeout: 10_000 })
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/support-${form}-${info.project.name}.png` })
  })
}

test('a reply that came in meanwhile shows as a toast until the chat was opened', async ({ page }) => {
  const chatwoot = await fakeChatwoot(page)
  await page.goto('/support')
  await page.getByTestId('support-input').fill('Hallo')
  await page.getByTestId('support-send').click()
  await expect(page.getByTestId('support-own')).toBeVisible()
  await page.goto('/pair')
  await expect(page.getByTestId('pair-support')).toBeVisible()

  chatwoot.reply('Hallo zurück')
  await page.reload()
  await page.getByText('Öffnen', { exact: true }).click()
  await expect(page.getByTestId('support-reply').last()).toContainText('Hallo zurück')

  await page.goto('/pair')
  await expect(page.getByTestId('pair-support')).toBeVisible()
  await expect(page.getByText('Neue Antwort vom Support')).toHaveCount(0)
})

test('Settings → About opens the chat', async ({ page }) => {
  await page.goto('/demo?settings=about')
  await page.getByTestId('settings-support').click()
  await expect(page.getByTestId('support-screen')).toBeVisible()
})
