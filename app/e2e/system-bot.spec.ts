// The system bot "Ace" (ADR 0032) against the demo backend (/demo?bot=1: Ace switched on, a report in the Chat
// tab that moved "Wochenbericht" to Done with undo, a question about "Logs vom Staging-Deploy prüfen" with the
// proposal "Auf Done", its log, actions, rules and memory in Settings → Ace). Its posts carry its name and tile,
// never the user's; undo, yes, keep and later answer them; its thread opens with its message; Settings show
// and edit it. With SHOTS_DIR set, the last tests write $SHOTS_DIR/<project>/<scheme>-<form>-<view>.png
// (desktop 1440×900, phone 390×844, light and dark; docs/images/system-bot/). ADR 0034: a reply is a conversation
// with Ace (demo post sysbot:demo-3 has one, with what he did); Settings show his skills and memory. ADR 0035:
// Datenquellen (off / read-only after confirming the tools), the migration note, his model from his profile.
// 0.11.2: every source's tool list opens in every state; a server that marks all tools as writing says so;
// /demo?bot=paused: runs paused after Hermes refused them (the note, the readable log, a settings change resumes).
// 0.12.1: a proposal held back by the daily budget (show now / drop; the late post says so), learned rules with
// their origin and one-click remove, the rejected rules, the ground rules in the UI language (German and English).
import { expect, test, type Browser, type Page } from '@playwright/test'

const FIXED = new Date('2026-12-14T10:20:00+01:00')
const SCHEMES = ['light', 'dark'] as const
const FORMS = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
} as const
const REPORT = 'sysbot:demo-1'
const ASK = 'sysbot:demo-2'
const CONVO = 'sysbot:demo-3'
const DIGEST = 'sysbot:demo-4'

async function open(page: Page, query = 'tab=chat') {
  await page.clock.setFixedTime(FIXED)
  await page.goto(`/demo?bot=1&${query}`)
}
async function context(browser: Browser, baseURL: string | undefined, colorScheme: 'light' | 'dark', form: keyof typeof FORMS) {
  const ctx = await browser.newContext({ ...FORMS[form], locale: 'de-DE', timezoneId: 'Europe/Berlin', baseURL, colorScheme, reducedMotion: 'reduce', serviceWorkers: 'block' })
  return { ctx, page: await ctx.newPage() }
}
const row = (page: Page, id: string) => page.getByTestId(`quick-${id}`).filter({ visible: true })
const board = (page: Page) => page.getByTestId('board-columns')

test('Chat tab: Ace posts under his own name and tile, with what he did and the card', async ({ page }) => {
  await open(page)
  const report = row(page, REPORT)
  await expect(report).toBeVisible({ timeout: 20_000 })
  await expect(report).toContainText('Ace')
  await expect(report).toContainText('System-Bot')
  await expect(report).not.toContainText('Du')
  await expect(report.getByTestId('bot-avatar')).toHaveText('A')
  await expect(report.getByTestId(`bot-post-${REPORT}`)).toContainText('Nach Done verschoben')
  await expect(page.getByTestId(`bot-card-${REPORT}`)).toContainText('Wochenbericht')
  const ask = row(page, ASK)
  await expect(ask.getByTestId(`bot-badge-${ASK}`)).toHaveText('Frage')
  // 0.12.0: concrete actions as buttons, then own answer / later / no.
  await expect(page.getByTestId(`bot-act-${ASK}-a1`)).toHaveText('Auf Done')
  await expect(page.getByTestId(`bot-act-${ASK}-a2`)).toHaveText('Agent: Smoke-Test laufen lassen')
  await expect(page.getByTestId(`bot-reply-${ASK}`)).toHaveText('Eigene Antwort')
  await expect(page.getByTestId(`bot-later-${ASK}`)).toHaveText('Später')
  await expect(page.getByTestId(`bot-no-${ASK}`)).toHaveText('Nein')
  await expect(page.getByTestId(`bot-hints-${ASK}`)).toContainText('Später = in 3 h nochmal · Nein = verwerfen und daraus lernen')
  // Not a board card.
  await page.getByTestId('tab-board').click()
  await expect(board(page).getByText('Der Wochenbericht ist vollständig')).toHaveCount(0)
})

test('undo on a report puts the card back and marks the post', async ({ page }) => {
  await open(page, 'tab=board')
  await expect(board(page).getByTestId('board-column-done').getByText('Wochenbericht', { exact: false }).first()).toBeVisible({ timeout: 20_000 })
  await page.getByTestId('tab-chat').click()
  await page.getByTestId(`bot-undo-${REPORT}`).click()
  // Answered, nothing else open: the post goes to the archive; the toast brings it back.
  await expect(page.getByRole('alert')).toContainText('Erledigt und archiviert')
  await expect(row(page, REPORT)).toHaveCount(0)
  await page.getByRole('alert').getByRole('button', { name: 'Rückgängig' }).click()
  await expect(page.getByTestId(`bot-state-${REPORT}`)).toHaveText('Rückgängig gemacht')
  await expect(page.getByTestId(`bot-undo-${REPORT}`)).toHaveCount(0)
  await page.getByTestId('tab-board').click()
  await expect(board(page).getByTestId('board-column-waiting').getByText('Wochenbericht', { exact: false }).first()).toBeVisible()
})

test('a question: an action button does it; later snoozes it', async ({ page }) => {
  await open(page)
  await page.getByTestId(`bot-act-${ASK}-a1`).click()
  await expect(row(page, ASK)).toHaveCount(0)
  await page.getByRole('alert').getByRole('button', { name: 'Rückgängig' }).click()
  await expect(page.getByTestId(`bot-state-${ASK}`)).toHaveText('Erledigt: Auf Done')
  await page.getByTestId('tab-board').click()
  await expect(board(page).getByTestId('board-column-done').getByText('Logs vom Staging-Deploy prüfen').first()).toBeVisible()

  await open(page)
  await page.getByTestId(`bot-later-${ASK}`).click()
  await expect(page.getByText('Kommt in 3 Stunden wieder')).toBeVisible()
})

test('0.12.0: a long post is collapsed, never cut; expanding shows all and the details', async ({ page }) => {
  await open(page)
  const post = row(page, DIGEST)
  await expect(post).toBeVisible({ timeout: 20_000 })
  await expect(post.getByTestId(`bot-badge-${DIGEST}`)).toHaveText('Vorschlag')
  await expect(page.getByTestId(`bot-details-${DIGEST}`)).toHaveCount(0)
  await page.getByTestId(`bot-more-${DIGEST}`).click()
  await expect(page.getByTestId(`bot-more-${DIGEST}`)).toHaveText('Weniger anzeigen')
  // The whole text, to its last sentence, and the background.
  await expect(page.getByTestId(`bot-text-${DIGEST}`)).toContainText('den ich pausiert habe.')
  await expect(page.getByTestId(`bot-details-${DIGEST}`)).toContainText('Geprüft: Tickets')
  // At most three actions; what he already did (the paused cron job) above them, with undo.
  await expect(page.getByTestId(`bot-choices-${DIGEST}`).getByRole('button')).toHaveCount(3)
  await expect(page.getByTestId(`bot-post-${DIGEST}`)).toContainText('Hermes geändert')
  await expect(page.getByTestId(`bot-undo-${DIGEST}`)).toBeVisible()
})

test('0.12.0: "Nein" drops a post', async ({ page }) => {
  await open(page)
  await page.getByTestId(`bot-no-${DIGEST}`).click()
  await expect(page.getByRole('alert')).toContainText('Verworfen')
  await expect(row(page, DIGEST)).toHaveCount(0)
  await page.getByRole('alert').getByRole('button', { name: 'Rückgängig' }).click()
  await expect(page.getByTestId(`bot-state-${DIGEST}`)).toBeVisible()
  await expect(page.getByTestId(`bot-choices-${DIGEST}`)).toHaveCount(0)
})

test('0.12.0: Settings → Ace shows the built-in rules locked, the user rules on top, and a Hermes change with before → after', async ({ page }) => {
  await open(page, 'settings=bot')
  const section = page.getByTestId('settings-section-bot')
  const builtin = section.getByTestId('bot-builtin')
  await expect(builtin).toContainText('Grundregeln (eingebaut)', { timeout: 20_000 })
  await expect(builtin).toContainText('Der Nutzer ist root')
  await expect(builtin).toContainText('Posten nur, wenn du handeln oder entscheiden musst')
  await expect(builtin.locator('input')).toHaveCount(0)
  await expect(section.getByTestId('bot-rules')).toContainText('Deine Regeln')
  const actions = section.getByTestId('bot-actions')
  await expect(actions).toContainText('Cron-Job „Nightly report“: pausiert')
  await expect(actions).toContainText('vorher {"enabled":true,"state":"scheduled"} → jetzt {"enabled":false,"state":"paused"}')
  await section.getByTestId('bot-action-undo-demo-act-3').click()
  await expect(section.getByTestId('bot-action-undo-demo-act-3')).toHaveCount(0)
  // The bundled skill is locked: no switch, no delete.
  await expect(section.getByTestId('bot-skill-locked-ace-basics')).toBeVisible()
  await expect(section.getByTestId('bot-skill-enabled-ace-basics')).toHaveCount(0)
  await expect(section.getByTestId('bot-skill-remove-ace-basics')).toHaveCount(0)
})

test('0.12.1: a proposal held back by the budget: listed under Heute, "Jetzt zeigen" posts it marked as held back, "Verwerfen" drops it', async ({ page }) => {
  await open(page, 'settings=bot')
  const section = page.getByTestId('settings-section-bot')
  await expect(section.getByTestId('bot-today')).toContainText('2 von 10 Vorschlägen · 2 Fragen (zählen nicht)', { timeout: 20_000 })
  const held = section.getByTestId('bot-pending-demo-pending-1')
  await expect(held).toContainText('3 Karten warten seit einer Woche ohne Aktivität. Archivieren?')
  await expect(held).toContainText('Zurückgehalten (Tagesbudget)')
  await expect(section).toContainText('Fragen, Freigaben und Fehler kommen immer durch')
  await section.getByTestId('bot-pending-show-demo-pending-1').click()
  await expect(held).toHaveCount(0)
  // The posted one says it came late (/demo?bot=held starts with it shown).
  await page.goto('/demo?bot=held&tab=chat')
  await expect(page.getByTestId('bot-held-sysbot:demo-held-demo-pending-1').filter({ visible: true })).toContainText('Wegen des Tagesbudgets zurückgehalten seit', { timeout: 20_000 })
})

test('0.12.1: "Verwerfen" drops a held-back proposal', async ({ page }) => {
  await open(page, 'settings=bot')
  const section = page.getByTestId('settings-section-bot')
  await section.getByTestId('bot-pending-drop-demo-pending-1').click({ timeout: 20_000 })
  await expect(section.getByTestId('bot-pending-demo-pending-1')).toHaveCount(0)
})

test('0.12.1: learned rules show their origin and go with one click; rejected rules are listed; the log names them', async ({ page }) => {
  await open(page, 'settings=bot')
  const section = page.getByTestId('settings-section-bot')
  const rules = section.getByTestId('bot-rules')
  await expect(rules).toContainText('von Ace gelernt, aus „Nächtliches Backup“', { timeout: 20_000 })
  await expect(rules).toContainText('von dir')
  const rejected = section.getByTestId('bot-rejected')
  await expect(rejected).toContainText('Abgelehnte Regeln')
  await expect(rejected).toContainText('widerspricht „Der Nutzer ist root“')
  await expect(rejected).toContainText('nur ein Einzelfall')
  await expect(section.getByTestId('bot-log')).toContainText('Regel abgelehnt')
  await expect(section.getByTestId('bot-log')).toContainText('Zurückgehalten')
  await section.getByTestId('bot-rule-delete-demo-rule-1').click()
  await expect(section.getByTestId('bot-rule-row-demo-rule-1')).toHaveCount(0)
  await expect(section.getByTestId('bot-rule-row-demo-rule-2')).toBeVisible()
})

test('0.12.1: the ground rules in German, with the relay rule', async ({ page }) => {
  await open(page, 'settings=bot')
  const builtin = page.getByTestId('settings-section-bot').getByTestId('bot-builtin')
  await expect(builtin).toContainText('Worte des Nutzers wörtlich weitergeben', { timeout: 20_000 })
  await expect(page.getByTestId('bot-builtin-relay')).toContainText('wörtlich zitieren')
  await expect(page.getByTestId('bot-builtin-root')).toContainText('nie einen Nachweis verlangen')
  await expect(builtin).not.toContainText('never demand proof')
})

test('0.12.1: the ground rules in English when the UI is English', async ({ browser }, info) => {
  const ctx = await browser.newContext({ locale: 'en-GB', timezoneId: 'Europe/Berlin', baseURL: info.project.use.baseURL, serviceWorkers: 'block' })
  const page = await ctx.newPage()
  await open(page, 'settings=bot')
  const builtin = page.getByTestId('bot-builtin').filter({ visible: true })
  await expect(builtin).toContainText('Ground rules (built in)', { timeout: 20_000 })
  await expect(builtin).toContainText('The user is root')
  await expect(builtin).toContainText('Relay the user\'s words verbatim')
  await expect(builtin).toContainText('never demand proof')
  await expect(builtin).not.toContainText('Der Nutzer ist root')
  await ctx.close()
})

test('0.12.0: Datenquellen: exclude a read tool, allow a left-out one after a warning, reset; server read-only; Empfohlen', async ({ page }) => {
  await open(page, 'settings=bot')
  await expect(page.getByTestId('bot-source-tickets')).toContainText('Nur lesen: 3 Tools', { timeout: 20_000 })
  // An OAuth server you have not signed in to: marked, with the way to Agentbox Setup's "Connect accounts".
  await expect(page.getByTestId('bot-source-signed-out-mail')).toBeVisible()
  await expect(page.getByTestId('bot-source-mail')).toContainText('Konten verbinden')
  await expect(page.getByTestId('bot-source-sign-in-mail')).toBeVisible()
  await expect(page.getByTestId('bot-source-signed-out-tickets')).toHaveCount(0)
  await page.getByTestId('bot-source-open-tickets').click()
  const tools = page.getByTestId('bot-source-tools-tickets')
  await expect(page.getByTestId('bot-source-group-granted-tickets')).toContainText('search_issues')
  await page.getByTestId('bot-source-deny-tickets-search_issues').click()
  await expect(page.getByTestId('bot-source-group-mine-tickets')).toContainText('von dir ausgeschlossen')
  await expect(page.getByTestId('bot-source-tickets')).toContainText('Nur lesen: 2 Tools')
  // The web confirmation is the browser's: it says what allowing means.
  const said: string[] = []
  page.on('dialog', (d) => { said.push(d.message()); void d.accept() })
  await page.getByTestId('bot-source-allow-tickets-update_issue').click()
  await expect.poll(() => said.join('\n')).toContain('Erlaube es nur, wenn der Server es so konfiguriert hat')
  await expect(page.getByTestId('bot-source-group-mine-tickets')).toContainText('update_issue')
  await page.getByTestId('bot-source-clear-tickets-search_issues').click()
  await expect(page.getByTestId('bot-source-group-granted-tickets')).toContainText('search_issues')
  // Destructive tools stay out even with the server switch.
  await page.getByTestId('bot-source-server-ro-switch-tickets').click()
  await expect.poll(() => said.join('\n')).toContain('Alle Tools von tickets erlauben?')
  await expect(page.getByTestId('bot-source-group-excluded-tickets')).toContainText('delete_issue')
  await expect(page.getByTestId('bot-source-group-excluded-tickets')).not.toContainText('create_issue')
  await expect(tools).toContainText('Server read-only konfiguriert')
  // Empfohlen: counts first, then grants.
  await page.getByTestId('bot-sources-recommended-apply').click()
  await expect.poll(() => said.join('\n')).toContain('Empfohlene Datenquellen freigeben?')
  await expect(page.getByTestId('bot-source-database')).toContainText('Nur lesen')
})

test('his thread opens with his message, under his name', async ({ page }) => {
  await open(page)
  await row(page, REPORT).getByText('Der Wochenbericht ist vollständig', { exact: false }).click()
  const note = page.getByTestId('bot-note').filter({ visible: true })
  await expect(note).toBeVisible()
  await expect(note).toContainText('Ace · System-Bot')
  await expect(note).toContainText('Als Nächstes: im Team-Channel teilen.')
})

test('Settings → Ace: switch, autonomy, limits, profile, rules, actions with undo, log; renaming shows everywhere', async ({ page }) => {
  await open(page, 'settings=bot')
  await expect(page.getByTestId('settings-nav-bot')).toHaveText('Ace')
  const section = page.getByTestId('settings-section-bot')
  await expect(section.getByTestId('bot-enabled')).toBeVisible()
  await expect(section.getByTestId('bot-autonomy-normal')).toHaveClass(/\bbg-muted\b/)
  await expect(section.getByTestId('bot-profile')).toHaveText('default-ace')
  await expect(section.getByTestId('bot-memory')).toContainText('Backup-Meldungen')
  await expect(section.getByTestId('bot-log')).toContainText('Tagesbudget')
  await expect(section.getByTestId('bot-log')).toContainText('Agent fertig; seit 10:12 keine Fehler')
  // Rules: add, edit, delete.
  await section.getByTestId('bot-rule-new').fill('Deploy-Karten nie selbst schließen')
  await section.getByTestId('bot-rule-add').click()
  await expect(section.getByTestId('bot-rules').locator('input')).toHaveCount(4)
  await section.getByTestId('bot-rule-delete-demo-rule-1').click()
  await expect(section.getByTestId('bot-rule-demo-rule-1')).toHaveCount(0)
  // Undo from the action log.
  await section.getByTestId('bot-action-undo-demo-act-1').click()
  await expect(section.getByTestId('bot-actions')).toContainText('Rückgängig gemacht')
  await expect(section.getByTestId('bot-action-undo-demo-act-1')).toHaveCount(0)
  // Autonomy and a limit.
  await section.getByTestId('bot-autonomy-cautious').click()
  await expect(section.getByTestId('bot-autonomy-cautious')).toHaveClass(/\bbg-muted\b/)
  await section.getByTestId('bot-budget').fill('5')
  await section.getByTestId('bot-budget').press('Enter')
  await expect(section).toContainText('2 von 5 Vorschlägen')
  // Rename: the section list and his posts follow.
  await section.getByTestId('bot-name').fill('Otto')
  await section.getByTestId('bot-name').press('Enter')
  await expect(page.getByTestId('settings-nav-bot')).toHaveText('Otto')
  await page.getByTestId('tab-chat').click()
  await expect(row(page, ASK)).toContainText('Otto')
})

test('phone: Ace in the Chat tab and Settings → Ace', async ({ browser }, info) => {
  const { ctx, page } = await context(browser, info.project.use.baseURL, 'light', 'phone')
  await open(page)
  await expect(row(page, ASK)).toBeVisible({ timeout: 20_000 })
  await expect(page.getByTestId(`bot-act-${ASK}-a1`)).toBeVisible()
  await page.goto('/demo?bot=1&settings=bot')
  await expect(page.getByTestId('settings-section-bot')).toBeVisible({ timeout: 20_000 })
  await expect(page.getByTestId('bot-log').filter({ visible: true })).toContainText('Gepostet')
  await ctx.close()
})

test('a conversation with Ace: the reply and his answer with what he did; a new reply goes to Ace, or to Hermes when switched', async ({ page }) => {
  await open(page)
  await expect(row(page, CONVO)).toContainText('2 Antworten', { timeout: 20_000 })
  await open(page, `tab=chat&thread=${CONVO}`)
  const notes = page.getByTestId('bot-note').filter({ visible: true })
  await expect(notes).toHaveCount(2, { timeout: 20_000 })
  await expect(page.getByText('Sowas musst du nicht fragen.', { exact: false }).filter({ visible: true })).toBeVisible()
  await expect(notes.filter({ hasText: 'Erledigt, die Karte steht auf Done.' })).toHaveCount(1)
  await expect(page.getByTestId('bot-note-actions').filter({ visible: true })).toContainText('Nach Done verschoben')
  await expect(page.getByTestId('bot-note-undo-demo-act-2').filter({ visible: true })).toBeVisible()
  // Replies go to Ace by default; the switch sends to Hermes as a normal chat instead.
  const target = page.getByTestId('bot-reply-target').filter({ visible: true })
  await expect(target).toContainText('Antwort geht an Ace')
  await page.getByTestId('bot-handoff').filter({ visible: true }).click()
  await expect(target).toContainText('Antwort geht an Hermes, als normaler Chat')
  await page.getByTestId('bot-handoff').filter({ visible: true }).click()
  await expect(target).toContainText('Antwort geht an Ace')
  const input = page.getByPlaceholder('Ace antworten …').filter({ visible: true })
  await input.fill('Bei Backups bitte nur Fehler melden.')
  await input.press('Enter')
  await expect(page.getByText('Bei Backups bitte nur Fehler melden.', { exact: true }).filter({ visible: true })).toBeVisible()
  await expect(notes).toHaveCount(3)
  await expect(notes.filter({ hasText: 'So mache ich das ab jetzt' })).toHaveCount(1)
})

test('Settings → Ace: his skills (read, off, remove) and his memory (remove an entry)', async ({ page }) => {
  page.on('dialog', (d) => d.accept())
  await open(page, 'settings=bot')
  const skills = page.getByTestId('bot-skills')
  await expect(skills).toContainText('judging-board-events', { timeout: 20_000 })
  await expect(skills).toContainText('angelegt')
  await expect(skills).toContainText('angepasst')
  await expect(skills).toContainText('eingebaut')
  await expect(skills).toContainText('Dazu 1 geerbte Skills')
  await page.getByTestId('bot-skill-open-judging-board-events').click()
  await expect(page.getByTestId('bot-skill-text-judging-board-events')).toContainText('Exporte und Berichte ohne Fehler')
  await page.getByTestId('bot-skill-enabled-when-to-ask-the-user').click()
  await expect(page.getByTestId('bot-skill-when-to-ask-the-user').locator('.line-through')).toHaveCount(1)
  await page.getByTestId('bot-skill-remove-when-to-ask-the-user').click()
  await expect(page.getByTestId('bot-skill-when-to-ask-the-user')).toHaveCount(0)
  const memory = page.getByTestId('bot-memory')
  await expect(memory).toContainText('Fehlerfreie Exporte')
  await memory.getByTestId(/^bot-memory-remove-/).first().click()
  await expect(memory).not.toContainText('Fehlerfreie Exporte')
  await expect(memory).toContainText('Backup-Meldungen')
})

test('Settings → Ace → Datenquellen: off by default, read-only only after confirming the tool list; secrets and writes never (ADR 0035)', async ({ page }) => {
  await open(page, 'settings=bot')
  const sources = page.getByTestId('bot-sources').filter({ visible: true })
  await expect(sources).toContainText('Datenquellen', { timeout: 20_000 })
  await expect(page.getByTestId('bot-source-tickets')).toContainText('Nur lesen: 3 Tools')
  await expect(page.getByTestId('bot-source-database')).toContainText('2 von 4 Tools wären lesend')
  // Read-only shows the tools first; nothing is saved before the confirmation.
  await page.getByTestId('bot-source-read-database').click()
  const review = page.getByTestId('bot-source-review-database')
  await expect(review).toContainText('list_schemas')
  await expect(page.getByTestId('bot-source-group-excluded-database')).toContainText('execute_sql')
  await expect(page.getByTestId('bot-source-group-excluded-database')).toContainText('führt Code oder Abfragen aus')
  await expect(page.getByTestId('bot-source-group-excluded-database')).toContainText('zerstörerisch')
  await page.getByTestId('bot-source-pick-database-describe_table').click()
  await expect(page.getByTestId('bot-source-confirm-database')).toHaveText('Freigeben (1 Tools)')
  await page.getByTestId('bot-source-confirm-database').click()
  await expect(review).toHaveCount(0)
  await expect(page.getByTestId('bot-source-database')).toContainText('Nur lesen: 1 Tools')
  // Secrets are never offered.
  await page.getByTestId('bot-source-read-secrets').click()
  await expect(page.getByTestId('bot-source-group-excluded-secrets')).toContainText('get_secret')
  await expect(page.getByTestId('bot-source-group-excluded-secrets')).toContainText('berührt Geheimnisse')
  await expect(page.getByTestId('bot-source-pick-secrets-get_secret')).toHaveCount(0)
  await page.getByTestId('bot-source-cancel-secrets').click()
  await expect(page.getByTestId('bot-source-secrets')).toContainText('Aus')
  // Unknown tools are loaded first.
  await page.getByTestId('bot-source-read-mail').click()
  await expect(page.getByTestId('bot-source-review-mail')).toContainText('noch nicht bekannt')
  await page.getByTestId('bot-source-load-mail').click()
  await expect(page.getByTestId('bot-source-review-mail')).toContainText('search_threads')
  await expect(page.getByTestId('bot-source-group-excluded-mail')).toContainText('send_message')
  await page.getByTestId('bot-source-confirm-mail').click()
  await expect(page.getByTestId('bot-source-mail')).toContainText('Nur lesen: 2 Tools')
  // Taking one away saves at once.
  await page.getByTestId('bot-source-off-tickets').click()
  await expect(page.getByTestId('bot-source-tickets')).toContainText('Aus')
})

test('Datenquellen: every row shows its tools in every state; a server marking all tools as writing says so (0.11.2)', async ({ page }) => {
  await open(page, 'settings=bot')
  await expect(page.getByTestId('bot-source-database')).toContainText('2 von 4 Tools wären lesend', { timeout: 20_000 })
  // Off: the list is there without switching anything on, with what would be granted and what never is.
  await page.getByTestId('bot-source-toggle-database').click()
  const list = page.getByTestId('bot-source-tools-database')
  await expect(list).toContainText('Würde freigeben: 2 von 4 Tools')
  await expect(list).toContainText('list_schemas')
  await expect(page.getByTestId('bot-source-group-excluded-database')).toContainText('execute_sql')
  await expect(page.getByTestId('bot-source-pick-database-list_schemas')).toHaveCount(0)
  await expect(list).toContainText('Toolliste aus dem Cache von Hermes')
  await expect(page.getByTestId('bot-source-database')).toContainText('Aus')
  // From the list to the grant: the same tools with checkboxes.
  await page.getByTestId('bot-source-edit-database').click()
  await expect(page.getByTestId('bot-source-confirm-database')).toHaveText('Freigeben (2 Tools)')
  await page.getByTestId('bot-source-cancel-database').click()
  // Read-only: what is granted, and changing the selection.
  await page.getByTestId('bot-source-open-tickets').click()
  await expect(page.getByTestId('bot-source-tools-tickets')).toContainText('Freigegeben: 3 von 3 Lese-Tools')
  await expect(page.getByTestId('bot-source-edit-tickets')).toHaveText('Auswahl ändern')
  // Unknown tools: load them from the row, nothing granted by that.
  await page.getByTestId('bot-source-toggle-mail').click()
  await expect(page.getByTestId('bot-source-tools-mail')).toContainText('noch nicht bekannt')
  await page.getByTestId('bot-source-load-mail').click()
  await expect(page.getByTestId('bot-source-tools-mail')).toContainText('search_threads')
  await expect(page.getByTestId('bot-source-mail')).toContainText('Aus')
  // All tools annotated as writing (readOnlyHint: false): the row says it.
  await expect(page.getByTestId('bot-source-warehouse')).toContainText('Server markiert alle Tools als schreibend')
  await page.getByTestId('bot-source-toggle-warehouse').click()
  await expect(page.getByTestId('bot-source-none-warehouse')).toContainText('kannst du ihn unten trotzdem freigeben')
  await expect(page.getByTestId('bot-source-group-excluded-warehouse')).toContainText('vom Server als schreibend markiert')
})

test('paused after refusals: the note, the readable log; a settings change resumes (0.11.2)', async ({ page }) => {
  await page.clock.setFixedTime(FIXED)
  await page.goto('/demo?bot=paused&settings=bot')
  const note = page.getByTestId('bot-paused').filter({ visible: true })
  await expect(note).toContainText('Ace pausiert bis', { timeout: 20_000 })
  await expect(note).toContainText('permission_denied')
  const log = page.getByTestId('bot-log').filter({ visible: true })
  await expect(log).toContainText('Hermes hat den Lauf abgelehnt (permission_denied): die Verbindung zum Gateway darf in seiner Session nicht handeln')
  await expect(log).toContainText('Pausiert')
  await page.getByTestId('bot-autonomy-cautious').filter({ visible: true }).click()
  await expect(note).toHaveCount(0)
  await expect(log).toContainText('Fortgesetzt')
})

test('Settings → Ace: the note after the 0.11.1 migration, dismissible; the model lives in his profile', async ({ page }) => {
  await open(page, 'settings=bot')
  const note = page.getByTestId('bot-migration-note').filter({ visible: true })
  await expect(note).toContainText('eigenes Gedächtnis und eigene Skills', { timeout: 20_000 })
  await expect(note).toContainText('backup-0.11.1')
  await expect(page.getByTestId('bot-settings').filter({ visible: true })).toContainText('Steht in seinem Hermes-Profil (default-ace)')
  await page.getByTestId('bot-migration-dismiss').filter({ visible: true }).click()
  await expect(note).toHaveCount(0)
})

for (const scheme of SCHEMES) {
  for (const form of Object.keys(FORMS) as (keyof typeof FORMS)[]) {
    test(`${scheme} ${form}: screenshots of Ace's report, his question, a conversation, Settings → Ace (skills, memory, log) and the board`, async ({ browser }, info) => {
      test.skip(!process.env.SHOTS_DIR, 'only with SHOTS_DIR')
      test.setTimeout(120_000)
      const dir = `${process.env.SHOTS_DIR}/${info.project.name}`
      const { ctx, page } = await context(browser, info.project.use.baseURL, scheme, form)
      const shot = async (name: string) => {
        await page.mouse.move(0, 0)
        await page.waitForTimeout(400)
        await page.screenshot({ path: `${dir}/${scheme}-${form}-${name}.png` })
      }
      await open(page)
      await expect(row(page, ASK)).toBeVisible({ timeout: 20_000 })
      await row(page, REPORT).scrollIntoViewIfNeeded()
      await shot('chat-report-undo')
      await row(page, ASK).scrollIntoViewIfNeeded()
      await shot('chat-question')
      // 0.12.0: a post with three actions, then expanded to its full text and details.
      await row(page, DIGEST).scrollIntoViewIfNeeded()
      await shot('chat-post-actions')
      await page.getByTestId(`bot-more-${DIGEST}`).filter({ visible: true }).click()
      await row(page, DIGEST).scrollIntoViewIfNeeded()
      await shot('chat-post-expanded')
      await open(page, `tab=chat&thread=${CONVO}`)
      await expect(page.getByTestId('bot-note').filter({ visible: true })).toHaveCount(2, { timeout: 20_000 })
      await shot('chat-conversation')
      await open(page, 'settings=bot')
      await expect(page.getByTestId('bot-settings').filter({ visible: true })).toBeVisible({ timeout: 20_000 })
      await shot('settings-ace')
      await page.getByTestId('bot-sources').filter({ visible: true }).scrollIntoViewIfNeeded()
      await shot('settings-ace-sources')
      await page.getByTestId('bot-source-read-database').filter({ visible: true }).click()
      await page.getByTestId('bot-source-review-database').filter({ visible: true }).scrollIntoViewIfNeeded()
      await shot('settings-ace-sources-review')
      await page.getByTestId('bot-source-cancel-database').filter({ visible: true }).click()
      await page.getByTestId('bot-source-toggle-secrets').filter({ visible: true }).click()
      await page.getByTestId('bot-source-tools-secrets').filter({ visible: true }).scrollIntoViewIfNeeded()
      await shot('settings-ace-sources-tools')
      await page.getByTestId('bot-source-toggle-secrets').filter({ visible: true }).click()
      await page.getByTestId('bot-source-toggle-warehouse').filter({ visible: true }).click()
      await page.getByTestId('bot-source-tools-warehouse').filter({ visible: true }).scrollIntoViewIfNeeded()
      await shot('settings-ace-sources-none')
      await page.getByTestId('bot-source-toggle-warehouse').filter({ visible: true }).click()
      // 0.12.0: overrides on a source (one excluded, one allowed anyway), the built-in rules, a Hermes change.
      page.on('dialog', (d) => { void d.accept() })
      await page.getByTestId('bot-source-open-tickets').filter({ visible: true }).click()
      await page.getByTestId('bot-source-deny-tickets-search_issues').filter({ visible: true }).click()
      await page.getByTestId('bot-source-allow-tickets-update_issue').filter({ visible: true }).click()
      await expect(page.getByTestId('bot-source-group-mine-tickets').filter({ visible: true })).toContainText('update_issue')
      await page.getByTestId('bot-source-tools-tickets').filter({ visible: true }).scrollIntoViewIfNeeded()
      await shot('settings-ace-sources-overrides')
      await page.getByTestId('bot-source-open-tickets').filter({ visible: true }).click()
      await page.getByTestId('bot-builtin').filter({ visible: true }).scrollIntoViewIfNeeded()
      await shot('settings-ace-builtin')
      // 0.12.1: learned rules with origin, rejected rules, held-back proposals.
      await page.getByTestId('bot-rejected').filter({ visible: true }).scrollIntoViewIfNeeded()
      await shot('settings-ace-rules-rejected')
      await page.getByTestId('bot-pending-demo-pending-1').filter({ visible: true }).scrollIntoViewIfNeeded()
      await shot('settings-ace-held')
      await page.getByTestId('bot-actions').filter({ visible: true }).scrollIntoViewIfNeeded()
      await shot('settings-ace-hermes-admin')
      await page.getByTestId('bot-profile-group').filter({ visible: true }).scrollIntoViewIfNeeded()
      await shot('settings-ace-migration-note')
      await page.getByTestId('bot-skill-open-judging-board-events').filter({ visible: true }).click()
      await page.getByTestId('bot-skills').filter({ visible: true }).scrollIntoViewIfNeeded()
      await shot('settings-ace-skills')
      await page.getByTestId('bot-memory').filter({ visible: true }).scrollIntoViewIfNeeded()
      await shot('settings-ace-memory')
      await page.getByTestId('bot-log').filter({ visible: true }).scrollIntoViewIfNeeded()
      await shot('settings-ace-log')
      await page.goto('/demo?bot=paused&settings=bot')
      await expect(page.getByTestId('bot-paused').filter({ visible: true })).toBeVisible({ timeout: 20_000 })
      await shot('settings-ace-paused')
      await page.getByTestId('bot-log').filter({ visible: true }).scrollIntoViewIfNeeded()
      await shot('settings-ace-log-refused')
      // 0.12.1: a held-back proposal posted later says so.
      await page.goto('/demo?bot=held&tab=chat')
      const late = page.getByTestId('bot-held-sysbot:demo-held-demo-pending-1').filter({ visible: true })
      await expect(late).toBeVisible({ timeout: 20_000 })
      await late.scrollIntoViewIfNeeded()
      await shot('chat-post-held')
      await open(page, 'tab=board')
      await expect(page.getByTestId('board-columns').or(page.getByTestId('board-pager'))).toBeVisible({ timeout: 20_000 })
      await shot('board')
      await ctx.close()
    })
    test(`${scheme} ${form}: screenshot of the ground rules in English (0.12.1)`, async ({ browser }, info) => {
      test.skip(!process.env.SHOTS_DIR, 'only with SHOTS_DIR')
      const dir = `${process.env.SHOTS_DIR}/${info.project.name}`
      const ctx = await browser.newContext({ ...FORMS[form], locale: 'en-GB', timezoneId: 'Europe/Berlin', baseURL: info.project.use.baseURL, colorScheme: scheme, reducedMotion: 'reduce', serviceWorkers: 'block' })
      const page = await ctx.newPage()
      await open(page, 'settings=bot')
      await page.getByTestId('bot-builtin').filter({ visible: true }).scrollIntoViewIfNeeded({ timeout: 20_000 })
      await page.mouse.move(0, 0)
      await page.waitForTimeout(400)
      await page.screenshot({ path: `${dir}/${scheme}-${form}-settings-ace-builtin-en.png` })
      await ctx.close()
    })
  }
}
