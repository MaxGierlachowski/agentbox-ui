// Mails: a thread's own chat (ADR 0046) in demo mode (fake Gmail, a stand-in for Hermes that answers with an update
// block). The whole flow without leaving the view: feedback on an action → Go → the answer → "change the draft" →
// the draft changes (marked, undo) → Senden with the confirmation → Done. Unsent ticks and feedback survive the
// revisions the chat brings; a hand edit Hermes overwrites meanwhile is a conflict the user decides. The chat is on
// no list (board, Chat tab); its inbox entry opens the mail. With SHOTS_DIR set it writes screenshots.
import { expect, test, type Page } from '@playwright/test'

const SUBJECT = 'Termin für das Projekt-Kickoff'
const detail = (page: Page) => page.getByTestId('plugin-detail')
const ctx = (page: Page) => page.getByTestId('item-context')
const thread = (page: Page) => page.getByTestId('item-chat-thread')
const box = (page: Page, name: string) => ctx(page).getByRole('checkbox', { name })
const shot = async (page: Page, name: string, project: string) => {
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/${project}/${name}.png` })
}
const toTab = (page: Page, name: string | RegExp) => expect(async () => {
  await page.getByRole('tab', { name }).click()
  await expect(page.getByRole('tab', { name })).toHaveClass(/dark:bg-input\/30/, { timeout: 1000 })
}).toPass({ timeout: 10_000 })

async function open(page: Page) {
  await page.goto('/demo?tab=plugin:mails&open=kickoff')
  await expect(page.getByTestId('item-go')).toBeVisible({ timeout: 20_000 })
}
/** The composer of the item's chat (the empty one before the first message, the thread's after). */
const composer = (page: Page) => detail(page).getByRole('textbox', { name: /Nachricht/ }).last()
async function say(page: Page, text: string) {
  await composer(page).fill(text)
  await composer(page).press('Enter')
}

test('the whole flow in the mail: feedback → Go → answer → change the draft → Senden → Done', async ({ page }, info) => {
  await open(page)
  // Open at first: actions with their feedback, Go under them, the draft; the chat empty with a hint.
  await expect(page.getByTestId('item-chat-hint')).toContainText('Go oder deine erste Nachricht')
  await expect(detail(page).getByTestId('plugin-action-chat')).toHaveCount(0) // no "Mit Hermes erledigen" any more
  await expect(detail(page).getByTestId('plugin-checklist-note')).toHaveCount(0)
  await expect(page.getByTestId('item-quick').getByTestId('plugin-action-send')).toBeVisible()
  await shot(page, 'mail-open', info.project.name)
  await ctx(page).getByTestId('plugin-feedback-open-a0').click()
  await ctx(page).getByTestId('plugin-feedback-a0').fill('Nur bis 12 Uhr.')
  await box(page, 'Termin im Kalender eintragen').click()

  await page.getByTestId('item-go').click()
  // The user sees what they did, not the context; the context area folds away.
  await expect(thread(page).getByText('Go: 2 Aktionen')).toBeVisible({ timeout: 10_000 })
  await expect(ctx(page)).toHaveCount(0)
  await expect(page.getByTestId('item-context-summary')).toContainText('3 Aktionen')
  await shot(page, 'mail-running', info.project.name)
  await expect(thread(page).getByText(/Erledigt: 2 der Aktionen/)).toBeVisible({ timeout: 10_000 })
  // The context sent along, on demand: the ticks with their feedback, the unticked one as "do NOT".
  await thread(page).getByTestId('message-context-toggle').first().click()
  const sent = thread(page).getByTestId('message-context-text').first()
  await expect(sent).toContainText("- [x] a0: Mittwoch vormittag zusagen")
  await expect(sent).toContainText("The user's feedback: Nur bis 12 Uhr.")
  await expect(sent).toContainText('- [ ] a1: Termin im Kalender eintragen')
  await expect(sent).toContainText('MAIL_THREAD_UNTRUSTED')
  await shot(page, 'mail-collapsed', info.project.name)

  // Unsent ticks and feedback survived the revisions the chat brought; the actions show their result.
  await page.getByTestId('item-context-toggle').click()
  await expect(box(page, 'Termin im Kalender eintragen')).not.toBeChecked()
  await expect(ctx(page).getByTestId('plugin-feedback-a0')).toHaveValue('Nur bis 12 Uhr.')
  await expect(ctx(page).getByTestId('plugin-item-status-done')).toHaveCount(2)

  // "Change the draft": a new version in the draft fields, marked, with undo; the raw block is never shown.
  await say(page, 'Bitte ändere den Entwurf: kürzer und mit Ort.')
  await expect(thread(page).getByText(/Ich habe den Antwortentwurf geändert/)).toBeVisible({ timeout: 10_000 })
  await expect(ctx(page).getByTestId('plugin-draft-body')).toHaveValue(/Freitag um zwölf passt mir/)
  await expect(ctx(page).getByTestId('plugin-draft-changed')).toContainText('Von Hermes geändert')
  // (The context sent along quotes the block's format in its rules: folded again for this check.)
  await thread(page).getByTestId('message-context-toggle').first().click()
  await expect(thread(page).getByText(/agentbox-update/)).toHaveCount(0)
  await shot(page, 'mail-draft-changed', info.project.name)

  // Senden: only after the confirmation; then Done, without having left the view.
  await page.getByTestId('item-quick').getByTestId('plugin-action-send').click()
  await expect(page.getByTestId('plugin-confirm')).toContainText(/Freitag um zwölf/)
  await page.getByTestId('plugin-confirm-ok').click()
  await expect(page.getByTestId('plugin-card').filter({ hasText: SUBJECT })).toContainText('Gesendet', { timeout: 10_000 })
  await expect(detail(page)).toBeVisible()
  await expect(thread(page)).toBeVisible()

  // Hidden: on neither the board nor the Chat tab; its inbox entry opens the mail.
  await toTab(page, /^Board/)
  await expect(page.getByText(`Mail: ${SUBJECT}`)).toHaveCount(0)
  await toTab(page, /^Chat/)
  await expect(page.getByText(`Mail: ${SUBJECT}`)).toHaveCount(0)
  await toTab(page, /^Inbox/)
  await page.getByText(`Mail: ${SUBJECT}`).first().click()
  await expect(detail(page)).toBeVisible()
  await expect(detail(page)).toContainText(SUBJECT)
  await expect(thread(page)).toBeVisible()
})

test('a hand edit Hermes changes meanwhile is a conflict: mine stays until the user takes the new one', async ({ page }) => {
  await open(page)
  await say(page, 'Bitte ändere den Entwurf.')
  // The thread's composer replaces the empty chat's: it starts empty, not with the sent text.
  await expect(thread(page).getByText('Bitte ändere den Entwurf.').and(page.locator(':not(textarea)'))).toBeVisible({ timeout: 10_000 })
  await expect(composer(page)).toHaveValue('')
  // The first message folded the details; the user opens them again and edits the body while Hermes works.
  await expect(ctx(page)).toHaveCount(0)
  await page.getByTestId('item-context-toggle').click()
  await ctx(page).getByTestId('plugin-draft-body').fill('Meine eigene Fassung.')
  await expect(thread(page).getByText(/Ich habe den Antwortentwurf geändert/)).toBeVisible({ timeout: 10_000 })
  await expect(ctx(page).getByTestId('item-conflict')).toContainText('Text')
  await expect(ctx(page).getByTestId('plugin-draft-body')).toHaveValue('Meine eigene Fassung.')
  await ctx(page).getByTestId('item-conflict-theirs').click()
  await expect(ctx(page).getByTestId('plugin-draft-body')).toHaveValue(/Freitag um zwölf/)
  await expect(ctx(page).getByTestId('item-conflicts')).toHaveCount(0)
  // Undo: the version before Hermes' change.
  await ctx(page).getByTestId('plugin-draft-changed').getByRole('button').click()
  await expect(ctx(page).getByTestId('plugin-draft-body')).not.toHaveValue(/Freitag um zwölf/)
  await expect(ctx(page).getByTestId('plugin-draft-changed')).toHaveCount(0)
})

test('switching to another mail and back keeps unsent ticks, feedback and composer text', async ({ page }) => {
  await open(page)
  await box(page, 'Termin im Kalender eintragen').click()
  await ctx(page).getByTestId('plugin-feedback-open-a0').click()
  await ctx(page).getByTestId('plugin-feedback-a0').fill('Halb zwölf geht auch.')
  await composer(page).fill('Noch nicht senden')
  await page.getByTestId('plugin-card').filter({ hasText: 'Feedback zum Entwurf der Website' }).click()
  await expect(detail(page)).toContainText('Feedback zum Entwurf der Website')
  await page.getByTestId('plugin-card').filter({ hasText: SUBJECT }).click()
  await expect(box(page, 'Termin im Kalender eintragen')).not.toBeChecked()
  await expect(ctx(page).getByTestId('plugin-feedback-a0')).toHaveValue('Halb zwölf geht auch.')
  await expect(composer(page)).toHaveValue('Noch nicht senden')
  // Folding the details and opening them again: still there.
  await page.getByTestId('item-context-toggle').click()
  await page.getByTestId('item-context-toggle').click()
  await expect(ctx(page).getByTestId('plugin-feedback-a0')).toHaveValue('Halb zwölf geht auch.')
})

test('phone 390×844: the same view; the chat keeps its room under the folded details', async ({ browser }, info) => {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, locale: 'de-DE', timezoneId: 'Europe/Berlin', baseURL: info.project.use.baseURL })
  const page = await c.newPage()
  await open(page)
  await shot(page, 'phone-mail-open', info.project.name)
  await page.getByTestId('item-go').tap()
  await expect(thread(page).getByText(/Erledigt: 3 der Aktionen/)).toBeVisible({ timeout: 10_000 })
  const t = await thread(page).boundingBox()
  expect(t!.height).toBeGreaterThan(500)
  const comp = await composer(page).boundingBox()
  expect(comp!.y + comp!.height).toBeLessThanOrEqual(844)
  await shot(page, 'phone-mail-chat', info.project.name)
  await c.close()
})
