// Connected boxes (docs/decisions/0055-connected-boxes.md) in the demo: without the switch nothing of them is there.
import { expect, test, type Page } from '@playwright/test'
import { violations } from './axe'
import { startBackend } from './live-backend.mjs'

const RIGHT = 'Andere Boxen verbinden'
const roles = async (page: Page, more = '') => {
  await page.goto(`/demo?backend=1.0.0&team=1&settings=roles${more}`)
  return page.getByTestId('fixed-roles')
}

test('switched off, the roles do not name the right', async ({ page }) => {
  const list = await roles(page)
  await expect(list).toContainText('Verbindungen')
  await expect(list).not.toContainText(RIGHT)
})

test('switched on, the roles name it', async ({ page }) => {
  await expect(await roles(page, '&boxes=empty')).toContainText(RIGHT)
})

test('the demo opens in every state without an error', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  for (const state of ['confirm', 'suggestion', 'answered', 'ended']) {
    await page.goto(`/demo?backend=1.0.0&team=1&boxes=${state}`)
    await expect(page.getByTestId('tab-chat')).toBeVisible()
  }
  expect(errors).toEqual([])
})

const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true }
const open = (page: Page, state: string, more = '') => page.goto(`/demo?backend=99.0.0&team=1&boxes=${state}${more}`)
const question = (page: Page) => page.locator('[data-testid^="question-demo-"]')
const CARD = 'Überwachung der Server einrichten'

for (const state of ['', '&boxes=empty', '&boxes=invited']) {
  test(`without a connection the chat, the board and the inbox show nothing of it (${state || 'off'})`, async ({ page }) => {
    await page.goto(`/demo?backend=99.0.0&team=1&tab=chat${state}`)
    await expect(page.getByTestId('tab-chat')).toBeVisible()
    await expect(page.getByTestId('box-switch')).toHaveCount(0)
    await page.getByTestId('tab-inbox').click()
    await expect(page.getByText('Alle Quellen')).toBeVisible()
    await expect(page.getByText('Andere Boxen')).toHaveCount(0)
    await page.getByTestId('tab-board').click()
    await expect(page.getByText(CARD)).toHaveCount(0)
  })
}

test('asking another box: the question is there at once, its answer comes in', async ({ page }) => {
  await open(page, 'connected', '&tab=chat')
  await page.getByTestId('chat-with-demo-box').click()
  await expect(page.getByTestId('box-empty')).toBeVisible()
  await page.getByPlaceholder('CFO box fragen …').fill('Wer gibt Reisen frei?')
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('box-chat').getByText('Wer gibt Reisen frei?')).toBeVisible()
  await expect(page.getByTestId('question-state')).toHaveText('Beantwortet', { timeout: 15_000 })
  // The notice says who answered and opens the thread.
  await page.getByRole('button', { name: 'Öffnen' }).click()
  await expect(page.getByTestId('box-thread')).toContainText('Freigegeben von Anna')
})

test('from the inbox: send what Ace suggests, and let him answer it from now on', async ({ page }) => {
  await open(page, 'suggestion', '&tab=inbox')
  const block = page.getByTestId('box-answer')
  await expect(block.getByTestId('box-suggestion')).toHaveText('Es ist 4210, IT Betrieb.')
  await block.getByRole('switch').click()
  await expect(block.getByTestId('box-fact')).toBeVisible()
  await block.getByRole('button', { name: 'Senden' }).click()
  await expect(page.getByText('Gesendet. Nächstes Mal antwortet Ace selbst.')).toBeVisible()
  await expect(block).toHaveCount(0)
})

test('a changed answer drops the sentence to release', async ({ page }) => {
  await open(page, 'suggestion', '&tab=inbox')
  const block = page.getByTestId('box-answer')
  await block.getByRole('button', { name: 'Ändern' }).click()
  await block.getByRole('textbox').fill('Es ist 4711.')
  await expect(block.getByRole('switch')).toHaveCount(0)
  await block.getByRole('button', { name: 'Senden' }).click()
  await expect(block).toHaveCount(0)
})

test('a decision: only the person in charge sees the note, and asks back', async ({ page }) => {
  await open(page, 'decision', '&tab=inbox')
  const block = page.getByTestId('box-answer')
  await expect(block).toContainText('Das siehst nur du.')
  await block.getByRole('button', { name: 'Rückfrage' }).click()
  await block.getByRole('textbox').fill('Wie lange läuft der Vertrag?')
  await block.getByRole('button', { name: 'Frage senden' }).click()
  await expect(block).toHaveCount(0)
})

test('a box\'s chat appears with all its questions: the one being tapped does not move away', async ({ page }) => {
  await open(page, 'decision', '&tab=chat')
  // The inbox knows only the open question; the answered one comes with the chat's page, above it.
  await page.evaluate(() => {
    const seen = new MutationObserver(() => {
      const n = document.querySelectorAll('[data-testid^="question-demo-"]').length
      if (n) { document.body.dataset.firstRows = String(n); seen.disconnect() }
    })
    seen.observe(document.body, { subtree: true, childList: true })
  })
  await page.getByTestId('chat-with-demo-box').click()
  await expect(question(page)).toHaveCount(2)
  await expect(page.locator('body')).toHaveAttribute('data-first-rows', '2')
})

test('who may not answer sees no suggestion and no note', async ({ page }) => {
  for (const [state, secret] of [['suggestion', '4210'], ['decision', '1.800']]) {
    await open(page, state, '&as=viewer&tab=chat')
    await page.getByTestId('chat-with-demo-box').click()
    await question(page).first().click()
    await expect(page.getByTestId('box-thread')).toBeVisible()
    await expect(page.getByTestId('box-answer')).toHaveCount(0)
    await expect(page.locator('body')).not.toContainText(secret)
  }
})

test('a card says whom it waits for, and its question leads to the thread and back', async ({ page }) => {
  await open(page, 'waiting', '&tab=board')
  await expect(page.getByTestId('card-asks')).toHaveText('Wartet auf Anna')
  await page.getByText(CARD).first().click()
  await page.getByTestId('card-question').click()
  await expect(page.getByTestId('box-thread')).toContainText('Anna wurde benachrichtigt')
  await page.getByTestId('question-card').click()
  await expect(page.getByTestId('card-question')).toBeVisible()
})

test('the gear of the chat opens the settings of this connection', async ({ page }) => {
  await open(page, 'answered', '&tab=chat')
  await page.getByTestId('chat-with-demo-box').click()
  await page.getByTestId('box-settings').click()
  await expect(page.getByTestId('settings-section-boxes')).toContainText('CFO box')
})

test('taking a question back asks first', async ({ page }) => {
  await open(page, 'waiting', '&tab=chat')
  await page.getByTestId('chat-with-demo-box').click()
  await question(page).first().click()
  page.once('dialog', (d) => d.dismiss())
  await page.getByTestId('question-withdraw').click()
  await expect(page.getByTestId('question-state').last()).toHaveText('Wartet auf Anna')
  page.once('dialog', (d) => d.accept())
  await page.getByTestId('question-withdraw').click()
  await expect(page.getByTestId('box-line')).toHaveText('Die Frage wurde zurückgezogen')
})

test('an ended connection stays to read, without a field', async ({ page }) => {
  await open(page, 'ended', '&tab=chat')
  await page.getByTestId('chat-with-demo-box').click()
  await expect(page.getByTestId('box-closed')).toContainText('Diese Verbindung ist beendet.')
  await expect(page.getByPlaceholder('CFO box fragen …')).toHaveCount(0)
})

test.describe('phone', () => {
  test.use(PHONE)
  test('a question opens as a screen, what to touch is big enough, back leads to the chat', async ({ page }) => {
    await open(page, 'suggestion', '&tab=chat')
    await page.getByTestId('chat-with-demo-box').click()
    await question(page).first().click()
    const thread = page.getByTestId('box-thread')
    const buttons = thread.getByRole('button').filter({ visible: true })
    await expect(thread.getByTestId('box-answer')).toBeVisible()
    for (const b of await buttons.all()) expect((await b.boundingBox())!.height, await b.innerText()).toBeGreaterThanOrEqual(44)
    await page.getByRole('button', { name: 'Zurück' }).click()
    await expect(page.getByTestId('box-chat')).toBeVisible()
  })
})

for (const colorScheme of ['light', 'dark'] as const) {
  test(`${colorScheme}: chat, thread and inbox read well for a screen reader`, async ({ page }) => {
    await page.emulateMedia({ colorScheme })
    for (const state of ['suggestion', 'decision', 'answered', 'ended']) {
      await open(page, state, '&tab=chat')
      await page.getByTestId('chat-with-demo-box').click()
      await question(page).first().click()
      await expect(page.getByTestId('box-thread')).toBeVisible()
      expect(await violations(page), state).toEqual([])
    }
    await open(page, 'suggestion', '&tab=inbox')
    await expect(page.getByTestId('box-answer')).toBeVisible()
    expect(await violations(page), 'inbox').toEqual([])
  })
}

test('with 200 questions the chat is there within a second, older ones load on the way up; a push opens its question', async ({ page }) => {
  const now = Date.now() / 1000
  const all = Array.from({ length: 200 }, (_, i) => ({
    id: `q${i}`, box: 'b1', direction: 'out', kind: 'question', state: 'answered', text: `Frage Nummer ${i}`, from: { kind: 'ace', name: 'Ace' }, card: null, at: now - i * 600, updatedAt: now - i * 600,
    expiresAt: null, waitsFor: null, forMe: false, may: { write: false, answer: false, cancel: false },
    messages: [{ id: `m${i}`, at: now - i * 600 + 60, side: 'there', from: { kind: 'person', name: 'Anna' }, type: 'answer', text: `Antwort ${i}` }],
  }))
  const box = { id: 'b1', name: 'CFO box', state: 'active', person: 'Anna', online: true, outdated: false, forMe: 0, left: { out: 20, in: 20 } }
  const backend = await startBackend({
    bootId: 'b', build: null, heartbeatMs: 60_000, title: 'Karte', streams: 0, sessionLoads: 0, boxes: true,
    route: (path, query, json) => {
      const before = Number(query.get('before')) || Infinity
      const rest = all.filter((q) => q.at < before)
      if (path === '/api/boxes') json({ boxes: [box] })
      else if (path === '/api/boxes/b1/questions') json({ questions: rest.slice(0, 50), more: rest.length > 50 })
      else if (path.startsWith('/api/boxes/questions/')) json({ question: all.find((q) => q.id === path.split('/').pop()) })
      else return false
      return true
    },
  }, __dirname)
  await page.addInitScript(() => localStorage.setItem('hermes-ui.target', JSON.stringify({ kind: 'http', baseUrl: location.origin, token: 'test-token' })))
  try {
    await page.goto(`${backend.origin}/#/boxes/b1/q3`)
    await expect(page.getByTestId('box-thread')).toContainText('Antwort 3')
    await page.getByTestId('chat-with-ace').click()
    const took = await page.evaluate(async () => {
      const from = performance.now()
      document.querySelector<HTMLElement>('[data-testid="chat-with-b1"]')!.click()
      while (!document.querySelector('[data-testid="question-q0"]')) await new Promise(requestAnimationFrame)
      return performance.now() - from
    })
    expect(took).toBeLessThan(1000)
    await page.getByTestId('question-q49').scrollIntoViewIfNeeded()
    await expect(page.getByTestId('question-q60')).toHaveCount(1)
  } finally { await backend.close() }
})

test('news of a box says who it is from, and leads to where one does something', async ({ page }) => {
  const at = Date.now() / 1000
  const max = { kind: 'person', name: 'Max' }
  const box = { id: 'b1', name: 'Development box', state: 'active', person: 'Max', contact: null, online: true, outdated: false, open: 0, forMe: 0, left: { out: 20, in: 20 } }
  const q = {
    id: 'q1', box: 'b1', direction: 'in', kind: 'decision', state: 'open', text: 'Dürfen wir buchen?', from: max, card: null, at, updatedAt: at, expiresAt: null,
    waitsFor: 'here', forMe: true, may: { write: true, answer: true, cancel: false }, messages: [] as object[],
  }
  const mine = { ...q, id: 'q2', direction: 'out', from: { kind: 'person', name: 'Anna' }, text: 'Geht das?', waitsFor: 'there', forMe: false }
  const backend = await startBackend({
    bootId: 'b', build: null, heartbeatMs: 60_000, title: 'Karte', streams: 0, sessionLoads: 0, boxes: true, install: 'agentbox',
    route: (path, _query, json) => {
      if (path === '/api/boxes') json({ boxes: [{ ...box, id: 'b0', state: 'ended' }, box] })
      else if (path === '/api/inbox') json({ open: [], items: [], unread: 0, boxes: { open: [], recent: [] } })
      else return false
      return true
    },
  }, __dirname)
  await page.addInitScript(() => localStorage.setItem('hermes-ui.target', JSON.stringify({ kind: 'http', baseUrl: location.origin, token: 'test-token' })))
  try {
    await page.goto(backend.origin)
    await page.getByTestId('tab-chat').click()
    // Connected again: the ended connection has the same name.
    await expect(page.getByTestId('box-switch').getByRole('tab')).toHaveText(['Ace', 'Development box', 'Development box · Getrennt'])
    backend.send('boxes', { question: q })
    await expect(page.getByText('Max auf Development box fragt')).toBeVisible()
    const said = { id: 'm1', at: at + 1, side: 'here', from: { kind: 'person', name: 'Anna' }, type: 'text', text: 'Monatlich kündbar?' }
    await page.getByTestId('tab-inbox').click()
    await expect(page.getByText('Alle Quellen')).toBeVisible()
    backend.send('boxes', { question: { ...q, updatedAt: at + 2, messages: [said, { id: 'm2', at: at + 2, side: 'there', from: max, type: 'text', text: 'Ja, jeden Monat.' }] } })
    await expect(page.getByTestId('inbox-question-q1')).toContainText('Ja, jeden Monat.')
    await expect(page.getByTestId('inbox-question-q1')).toContainText('Max zu: Dürfen wir buchen?')
    backend.send('boxes', { question: mine })
    backend.send('boxes', { question: { ...mine, updatedAt: at + 3, state: 'declined', waitsFor: null, messages: [{ id: 'm3', at: at + 3, side: 'there', from: max, type: 'decline' }] } })
    await expect(page.getByText('Max hat abgelehnt')).toBeVisible()
    backend.send('inbox-item', { id: 'notify:1', kind: 'automation', source: 'notify', group: 'Verbundene Boxen', section: 'boxes', status: 'ok', level: 'info', title: 'Max hat angenommen', text: 'Vergleiche den Code.', body: '', sessionId: null, at, read: false })
    // the entry opens in the inbox, and from there it leads to the page with the code
    await page.getByTestId('automation-group').filter({ hasText: 'Max hat angenommen' }).click()
    await page.getByTestId('automation-entry').click()
    await page.getByTestId('automation-section').click()
    await expect(page.getByTestId('settings-section-boxes')).toBeVisible()
  } finally { await backend.close() }
})
