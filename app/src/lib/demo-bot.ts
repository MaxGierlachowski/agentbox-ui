// The system bot (Ace, ADR 0032) in demo mode: Settings → Ace with its log, actions and rules, and with
// /demo?bot=1 two posts in the Chat tab (a report with undo, a question with a proposal). Only DemoBackend
// uses this; the real bot runs in the backend (server/src/system-bot.mjs).
import type { BotActionEntry, BotBuiltinRule, BotConsult, BotPendingPost, BotRejectedRule, BotDataSource, BotLogEntry, BotMemoryEntry, BotPost, BotRule, BotSkill, BotSourceTool, BotSuggestion, BotSuggestions, HermesSettings, InboxItem, OpenItem, PendingPrompt, QuickChat, Session, SystemBotStatus, ThreadMessage } from '@shared/types'
import { lang } from './i18n'

const L = (en: string, de: string) => (lang === 'de' ? de : en)
const now = () => Math.floor(Date.now() / 1000)
// A short id per memory entry (the backend hashes the text the same way in spirit).
const memId = (s: string) => { let h = 0; for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h.toString(16).padStart(8, '0') }
type Reply = { status: number; body: unknown }

// The built-in rules (ADR 0037) as the backend sends them (server/src/ace-policy.mjs), shortened for the demo.
const DEMO_BUILTIN: BotBuiltinRule[] = [
  { id: 'post-policy', title: 'Posten nur, wenn du handeln oder entscheiden musst', titleEn: 'Post only when you must act or decide', text: 'Post only when the user must decide or act, for a concrete proposal with actions, or for a major release. Status and FYI are never a post.', textDe: 'Poste nur, wenn der Nutzer entscheiden oder handeln muss, für einen konkreten Vorschlag mit Aktionen oder bei einem großen Release. Status und FYI sind nie ein Post.' },
  { id: 'freshness', title: 'Vor dem Posten prüfen, danach selbst zurückziehen', titleEn: 'Check before posting, withdraw afterwards', text: 'Check the newest messages and the agent state before posting; an open post is withdrawn when the card is resolved.', textDe: 'Vor dem Posten die neuesten Nachrichten und den Stand des Agenten lesen; ein offener Post wird zurückgezogen, sobald sich die Karte erledigt.' },
  { id: 'format', title: 'Kurz, mit konkreten Aktionen', titleEn: 'Short, with concrete actions', text: '1-2 lines of context, then 1-3 concrete actions. The user can answer in their own words, say later or no.', textDe: '1–2 Zeilen Kontext, dann 1–3 konkrete Aktionen. Der Nutzer kann mit eigenen Worten antworten, „Später“ oder „Nein“ sagen.' },
  { id: 'aggregate', title: 'Berichte bündeln, höchstens 3 Vorschläge', titleEn: 'Bundle reports, at most 3 proposals', text: 'Never relay lists from reports; check what is in progress and compress the rest into at most 3 proposals.', textDe: 'Nie Listen aus Berichten weiterleiten; prüfen, was schon läuft, und den Rest zu höchstens 3 Vorschlägen bündeln.' },
  { id: 'root', title: 'Der Nutzer ist root', titleEn: 'The user is root', text: 'An explicit approval or instruction of the user counts: relay and execute it, never demand proof.', textDe: 'Eine ausdrückliche Freigabe oder Anweisung des Nutzers gilt: weitergeben und ausführen, nie einen Nachweis verlangen.' },
  { id: 'relay', title: 'Worte des Nutzers wörtlich weitergeben', titleEn: 'Relay the user\'s words verbatim', text: 'Quote the user\'s own words when relaying an instruction; never add approvals or facts the user did not say.', textDe: 'Beim Weitergeben einer Anweisung die Worte des Nutzers wörtlich zitieren; nie Freigaben oder Fakten dazuerfinden.' },
  { id: 'admin', title: 'Agentbox lokal verwalten', titleEn: 'Manage Agentbox locally', text: 'Cron jobs, config, plugins, MCP entries, Agentbox settings and plugins and the user\'s skills locally, logged with before/after and undo. Never write to external systems.', textDe: 'Cron-Jobs, Konfiguration, Plugins, MCP-Einträge, Einstellungen und Plugins von Agentbox und die Skills des Nutzers lokal, protokolliert mit vorher/nachher und Rückgängig. Nie in externe Systeme schreiben.' },
  { id: 'optional-done', title: 'Erledigt ist erledigt: nur Optionales offen, dann Done', titleEn: 'Done is done: only optional follow-ups left, then Done', text: 'A verified finished card with only optional follow-ups left goes to Done; ask about the optional step in the same run. Declining it keeps the card in Done.', textDe: 'Eine nachweislich fertige Karte mit nur optionalen Folgeschritten kommt auf Done; im selben Lauf nach dem optionalen Schritt fragen. Ablehnen lässt die Karte auf Done.' },
  { id: 'done-archive', title: 'Erledigte Chat-Tab-Einträge selbst archivieren', titleEn: 'Archive finished Chat-tab entries yourself', text: 'A verified finished Chat-tab entry has no columns, so it is archived instead, without a post; not while its agent runs, a question is open or the user just wrote.', textDe: 'Ein nachweislich fertiger Chat-Tab-Eintrag hat keine Spalten und wird deshalb archiviert, ohne Post; nicht, solange sein Agent läuft, eine Frage offen ist oder der Nutzer gerade geschrieben hat.' },
  { id: 'sources', title: 'Datenquellen nur lesend, aktiv zum Prüfen', titleEn: 'Data sources read-only, used to verify', text: 'Data sources are read-only; use them to verify outcomes before posting.', textDe: 'Datenquellen sind nur lesend; vor dem Posten damit Ergebnisse prüfen.' },
]

type Post = { id: string; createdAt: number; text: string; bot: Omit<BotPost, 'actions'> & { actions: string[] }; snoozedUntil?: number; archivedAt?: number }
type ConvoMsg = { id: string; role: 'user' | 'bot'; text: string; at: number; actions?: string[] }
type Board = { update: (id: string, patch: Partial<Session>) => void; title: (id: string) => string | null; emit?: (event: string, data: unknown) => void; later?: (ms: number, fn: () => void) => void }

/** Ace's questions to other profiles in the demo log: answered, timed out, refused; `waiting`: one more that waits for the user. */
function demoConsults(T: number, waiting: boolean): BotConsult[] {
  const base = { error: null, followUp: false, requests: [], questions: [], usage: null, project: 'Default', answer: null, outcome: null }
  return [
    ...(waiting ? [{ ...base, id: 'demo-c4', at: (T - 90) * 1000, profile: 'support', recipient: L('Support bot', 'Support-Bot'), question: L('Is the refund for order 1042 recorded in the billing data? If not, record it.', 'Ist die Erstattung für Bestellung 1042 in den Rechnungsdaten erfasst? Falls nicht, erfasse sie.'), status: 'waiting' as const, durationMs: null, requests: [{ text: 'record_refund {"order":1042}', state: 'open' }] }] : []),
    { ...base, id: 'demo-c1', at: (T - 700) * 1000, profile: 'support', recipient: L('Support bot', 'Support-Bot'), question: L('Is invoice 2026-118 paid, and since when is it due?', 'Ist die Rechnung 2026-118 bezahlt, und seit wann ist sie fällig?'), status: 'answered', durationMs: 42_000,
      answer: L('**Not paid.** Due since 1 December, one reminder was sent on 8 December.\n\nSource: billing data, `get_invoice`.', '**Nicht bezahlt.** Fällig seit 1. Dezember, eine Erinnerung ging am 8. Dezember raus.\n\nQuelle: Rechnungsdaten, `get_invoice`.'),
      usage: { input: 8420, output: 312, costUsd: 0.0214 },
      outcome: { at: (T - 650) * 1000, outcome: 'acted', text: L('second reminder prepared as a card', 'zweite Erinnerung als Karte vorbereitet'), actions: [{ kind: 'draft', title: L('Second reminder for invoice 2026-118', 'Zweite Erinnerung zu Rechnung 2026-118') }] } },
    { ...base, id: 'demo-c2', at: (T - 5400) * 1000, profile: 'research', recipient: L('Research bot', 'Recherche-Bot'), question: L('Which export format does the reporting tool accept?', 'Welches Exportformat nimmt das Berichtswerkzeug an?'), status: 'timeout', durationMs: 600_000, error: L('no answer within 10 min', 'keine Antwort innerhalb von 10 Min.'), project: 'Carrot Tracker',
      outcome: { at: (T - 4790) * 1000, outcome: 'posted', text: L('Which format should the export have: CSV or XLSX?', 'Welches Format soll der Export haben: CSV oder XLSX?'), postId: 'sysbot:demo-2', actions: [] } },
    { ...base, id: 'demo-c3', at: (T - 9000) * 1000, profile: 'ops', recipient: 'ops', question: L('Did last night\'s backup finish?', 'Ist das Backup der letzten Nacht durchgelaufen?'), status: 'refused', durationMs: 1200, error: L('read-only is not in place in ops: the plugin could not be enabled', 'Nur-Lesen ist in ops nicht eingerichtet: Das Plugin ließ sich nicht einschalten'),
      outcome: { at: (T - 8950) * 1000, outcome: 'silent', text: L('the nightly report covers it', 'der Nacht-Report deckt es ab'), actions: [] } },
  ]
}

/** The approval the waiting question needs (inbox). */
export const demoHelperRequest = (T: number): OpenItem => ({
  key: 'demo-o-helper', source: 'hermes', kind: 'approval', sessionId: 'demo-helper', title: L('Ace · helper (Support bot)', 'Ace · Helfer (Support-Bot)'), at: T - 60,
  helper: { recipient: L('Support bot', 'Support-Bot'), question: L('Is the refund for order 1042 recorded in the billing data? If not, record it.', 'Ist die Erstattung für Bestellung 1042 in den Rechnungsdaten erfasst? Falls nicht, erfasse sie.') },
  prompt: { kind: 'approval', promptId: 'demo-p-helper', at: (T - 60) * 1000, timeoutS: 300, choices: ['once', 'deny'], description: L('A helper of Ace wants to run record_refund', 'Ein Helfer von Ace möchte record_refund ausführen'), command: 'record_refund {"order":1042}' } as PendingPrompt,
})

/** An approval nobody answered in time (inbox history), and the new one after "ask again". */
export const demoLapsed = (T: number): InboxItem => ({
  id: 'demo-lapsed', kind: 'approval', source: 'hermes', sessionId: null, title: L('Ace · helper (Billing bot)', 'Ace · Helfer (Rechnungs-Bot)'), at: T - 1500, read: false,
  text: L('Approval ran out, not executed: billing: send_reminder {"invoice":"2026-121"}', 'Freigabe abgelaufen, nicht ausgeführt: billing: send_reminder {"invoice":"2026-121"}'),
  helper: { recipient: L('Billing bot', 'Rechnungs-Bot'), question: L('Did the reminder for invoice 2026-121 go out? If not, send it.', 'Ging die Erinnerung zu Rechnung 2026-121 raus? Falls nicht, schick sie.'), expired: { consultId: 'demo-c5', tool: 'billing: send_reminder', args: '{"invoice":"2026-121"}', asked: false } },
  resolution: { at: T - 1500, by: 'expired' },
})
export const demoAskedAgain = (item: InboxItem, T: number): OpenItem => ({
  key: 'demo-o-again', source: 'hermes', kind: 'approval', sessionId: 'demo-again', title: item.title || '', at: T, helper: { recipient: item.helper!.recipient, question: item.helper!.question },
  prompt: { kind: 'approval', promptId: 'demo-p-again', at: T * 1000, timeoutS: 300, choices: ['once', 'deny'], description: L('A helper of Ace wants to run send_reminder', 'Ein Helfer von Ace möchte send_reminder ausführen'), command: `send_reminder ${item.helper!.expired!.args}` } as PendingPrompt,
})

export class DemoBot {
  settings: HermesSettings
  private posts = new Map<string, Post>()
  private actions: BotActionEntry[] = []
  private log: BotLogEntry[] = []
  private rules: BotRule[] = []
  private rejected: BotRejectedRule[] = []
  private heldPush = false
  private pending: BotPendingPost[] = []
  private convos = new Map<string, { messages: ConvoMsg[]; running: boolean }>()
  private skills: (BotSkill & { text: string })[] = []
  private memory: string[] = []
  private migrationNote = false
  // Questions to hidden helpers (ADR 0043); /demo?bot=helper: one waits for an approval, the chosen project is gone.
  private consults: BotConsult[] = []
  private projectMissing = false
  // Data sources (ADR 0035): the MCP servers of the demo profile, off or read-only for Ace.
  private sources: BotDataSource[] = []
  private probe: Record<string, BotSourceTool[]> = {}
  // The classification before an override (demo only).
  private base: Record<string, { read: boolean; reason: string }> = {}
  // Runs paused after gateway refusals (0.11.2), with /demo?bot=paused.
  private paused: SystemBotStatus['paused'] = null

  /** on: the bot switched on, with its posts and history (/demo?bot=1). `move`: the board change of its report. */
  constructor(on: boolean, private board: Board, { paused = false, held = false, helper = false, suggest = false }: { paused?: boolean; held?: boolean; helper?: boolean; suggest?: boolean } = {}) {
    this.settings = {
      // His model in the background: the same value as his profile's row under Agents (lib/demo-agents.ts).
      models: { chat: null, systemBot: { model: 'claude-sonnet-5-5', provider: 'anthropic' } },
      systemBot: {
        enabled: on, name: 'Ace', autonomy: 'normal', events: { column: true, turn: true, agent: true, inbox: true, idle: true },
        limitPush: on, holdBusy: true, holdAway: true,
        idleHours: 24, debounceSeconds: 45, budgetPerDay: 10, pauseMinutes: 10, dedupeDays: 7, minConfidence: 70, quietHours: { from: '22:00', to: '07:00' },
        project: 'default', consult: { perDay: 10, parallel: 2, timeoutMinutes: 10, cooldownHours: 24, answerChars: 6000 },
      },
    }
    this.heldPush = on
    if (!on) return
    const T = now()
    const ms = (s: number) => s * 1000
    this.actions = [{ id: 'demo-act-1', at: ms(T - 1500), runId: 'r1', kind: 'move', cardId: 'demo-weekly', title: board.title('demo-weekly') || '', column: 'done', undoable: true, postId: 'sysbot:demo-1' }]
    this.rules = [
      { id: 'demo-rule-1', text: L('Nightly backup reports: only report failures.', 'Nächtliche Backup-Meldungen: nur Fehler melden.'), at: ms(T - 86400 * 3), by: 'bot', origin: { key: 'cron:Nightly backup', title: L('Nightly backup', 'Nächtliches Backup'), kind: 'feedback', at: ms(T - 86400 * 3) } },
      { id: 'demo-rule-2', text: L('Never move release cards to Done on my behalf.', 'Release-Karten nie für mich auf Done schieben.'), at: ms(T - 86400), by: 'user' },
    ]
    this.log = [
      { at: ms(T - 300), key: 'card:demo-logs', types: ['agent.done'], title: board.title('demo-logs') || '', outcome: 'posted', involve: 'ask', confidence: 64, reason: L('agent finished; no errors since 10:12, but no test run', 'Agent fertig; seit 10:12 keine Fehler, aber kein Testlauf'), postId: 'sysbot:demo-2' },
      { at: ms(T - 900), key: 'cron:Nightly backup', types: ['inbox'], title: L('Nightly backup', 'Nächtliches Backup'), outcome: 'silent', involve: 'silent', confidence: 95, reason: L('backup ok; rule: report failures only', 'Backup ok; Regel: nur Fehler melden') },
      { at: ms(T - 1500), key: 'card:demo-weekly', types: ['turn.done'], title: board.title('demo-weekly') || '', outcome: 'posted', involve: 'report', confidence: 91, reason: L('summary complete, nothing open', 'Bericht vollständig, nichts offen'), actions: 1, postId: 'sysbot:demo-1' },
      { at: ms(T - 2400), key: 'card:demo-research', types: ['column'], title: board.title('demo-research') || '', outcome: 'unchanged', reason: L('same state as last time: no model call', 'gleicher Stand wie zuletzt: kein Modell-Aufruf') },
      { at: ms(T - 3600), key: 'notify:shop', types: ['inbox'], title: L('New order', 'Neue Bestellung'), outcome: 'held', involve: 'propose', reason: L('daily budget reached: held back, shown once the budget allows', 'Tagesbudget erreicht: zurückgehalten, kommt, sobald das Budget es erlaubt') },
      { at: ms(T - 4000), key: 'card:demo-logs', title: board.title('demo-logs') || '', outcome: 'rule-rejected', reason: L('rule not kept (contradicts the built-in rule "root")', 'Regel nicht übernommen (widerspricht der Grundregel „root“)') },
    ]
    this.rejected = [
      { at: ms(T - 4000), text: L('Hold back production deploys until a second person approves, even when told to go on.', 'Prod-Deploys zurückhalten, bis eine zweite Person freigibt, auch wenn ich „weiter“ sage.'), kind: 'contradiction', rule: 'root', why: 'contradicts the built-in rule "root"', by: 'check' },
      { at: ms(T - 5000), text: L('Do not ask again about the flag new_checkout_v2.', 'Nicht noch einmal nach dem Flag new_checkout_v2 fragen.'), kind: 'specific', why: 'about one specific case (a single card, flag, ticket or job), not a generic rule', by: 'check' },
    ]
    this.pending = [
      { id: 'demo-pending-1', at: ms(T - 3600), involve: 'propose', message: L('3 cards have waited for a week without activity. Archive them?', '3 Karten warten seit einer Woche ohne Aktivität. Archivieren?'), title: L('Stale cards', 'Liegengebliebene Karten') },
    ]
    if (held) this.showHeld(this.pending[0])
    this.posts.set('sysbot:demo-1', {
      id: 'sysbot:demo-1', createdAt: T - 1500,
      text: L('The weekly summary is complete and in the thread; I moved the card to Done. Next: share it in the team channel.', 'Der Wochenbericht ist vollständig und steht im Thread; ich habe die Karte auf Done geschoben. Als Nächstes: im Team-Channel teilen.'),
      bot: { name: 'Ace', involve: 'report', cardId: 'demo-weekly', cardTitle: board.title('demo-weekly'), proposal: null, actions: ['demo-act-1'], state: null },
    })
    this.posts.set('sysbot:demo-2', {
      id: 'sysbot:demo-2', createdAt: T - 300,
      text: L('The staging logs agent is done: no errors since 10:12, but nobody ran the smoke test again. Move the card to Done, or keep it until the test ran?', 'Der Agent für die Staging-Logs ist fertig: seit 10:12 keine Fehler, aber den Smoke-Test hat niemand erneut laufen lassen. Karte auf Done, oder behalten, bis der Test lief?'),
      bot: { name: 'Ace', involve: 'ask', cardId: 'demo-logs', cardTitle: board.title('demo-logs'), proposal: { action: 'move', column: 'done' }, actions: [], state: null, laterMinutes: 180,
        choices: [
          { id: 'a1', label: L('Move to Done', 'Auf Done'), do: 'move', cardId: 'demo-logs', column: 'done' },
          { id: 'a2', label: L('Tell the agent: run the smoke test', 'Agent: Smoke-Test laufen lassen'), do: 'send', cardId: 'demo-logs', text: 'Run the smoke test against staging and report the result.' },
        ] },
    })
    // A digest aggregated into one post with three proposals (0.12.0): long text, collapsed until expanded.
    this.posts.set('sysbot:demo-4', {
      id: 'sysbot:demo-4', createdAt: T - 60,
      text: L(
        'Ops digest: 7 open items. The certificate rotation and the search ranking bug are already in progress on the board, the backup retention is done (checked in the tickets). Four items have not been started: the expired staging token, the slow export endpoint, the outdated onboarding docs and the failing nightly report. I suggest starting the two that block other work now and parking the docs until next week; the report is covered by its own cron job, which I paused.',
        'Ops-Digest: 7 offene Punkte. Zertifikat-Rotation und Search-Ranking-Bug laufen schon auf dem Board, die Backup-Aufbewahrung ist erledigt (in den Tickets geprüft). Vier Punkte sind noch nicht gestartet: das abgelaufene Staging-Token, der langsame Export-Endpunkt, die veraltete Onboarding-Doku und der fehlschlagende Nacht-Report. Ich schlage vor, die zwei, die andere Arbeit blockieren, jetzt zu starten und die Doku bis nächste Woche zu parken; den Report deckt sein eigener Cron-Job ab, den ich pausiert habe.'),
      bot: { name: 'Ace', involve: 'propose', proposal: null, actions: ['demo-act-3'], state: null, laterMinutes: 180,
        details: L('Checked: tickets (3 read tools), board (12 cards). Already in progress: certificate rotation (Doing), search ranking (Waiting). Done: backup retention (ticket closed yesterday).',
          'Geprüft: Tickets (3 Lese-Tools), Board (12 Karten). Läuft schon: Zertifikat-Rotation (Doing), Search-Ranking (Waiting). Erledigt: Backup-Aufbewahrung (Ticket gestern geschlossen).'),
        choices: [
          { id: 'a1', label: L('Start card: renew the staging token', 'Karte starten: Staging-Token erneuern'), do: 'create', title: L('Renew the staging token', 'Staging-Token erneuern'), prompt: 'Renew the expired staging token.' },
          { id: 'a2', label: L('Start card: speed up the export endpoint', 'Karte starten: Export-Endpunkt beschleunigen'), do: 'create', title: L('Speed up the export endpoint', 'Export-Endpunkt beschleunigen'), prompt: 'Profile and speed up the slow export endpoint.' },
          { id: 'a3', label: L('Snooze the docs for a week', 'Doku eine Woche parken'), do: 'snooze', minutes: 7 * 24 * 60 },
        ] },
    })
    this.actions.push({ id: 'demo-act-3', at: ms(T - 60), runId: 'r4', kind: 'hermes', cardId: null, title: L('Cron job "Nightly report": paused', 'Cron-Job „Nightly report“: pausiert'), undoable: true, postId: 'sysbot:demo-4',
      detail: 'cron pause', before: { op: 'pause', target: 'cron:nightly-report', was: { enabled: true, state: 'scheduled' }, now: { enabled: false, state: 'paused' } } })
    this.log.push(
      { at: ms(T - 60), key: 'inbox:ops-digest', types: ['inbox'], title: L('Ops digest', 'Ops-Digest'), outcome: 'posted', involve: 'propose', confidence: 82, reason: L('7 items, 2 in progress, 1 done; 3 proposals', '7 Punkte, 2 laufen, 1 erledigt; 3 Vorschläge'), actions: 1, postId: 'sysbot:demo-4' },
      { at: ms(T - 1200), key: 'card:demo-ci', types: ['agent.done'], title: L('CI fix', 'CI-Fix'), outcome: 'silent', involve: 'report', downgraded: 'FYI/status ("no action needed") is never a post', confidence: 90, reason: L('pipeline green, merged: status, not a post', 'Pipeline grün, gemergt: Status, kein Post') },
    )
    // A conversation (ADR 0034): the user answered a question; Ace acted, and Hermes' review taught him.
    this.actions.push({ id: 'demo-act-2', at: ms(T - 6600), runId: 'r3', kind: 'move', cardId: 'demo-invoices', title: board.title('demo-invoices') || '', column: 'done', undoable: true, postId: 'sysbot:demo-3' })
    this.posts.set('sysbot:demo-3', {
      id: 'sysbot:demo-3', createdAt: T - 7200,
      text: L('The invoice export ran through without errors and the file is in the thread. Move the card to Done?', 'Der Rechnungs-Export lief ohne Fehler durch, die Datei steht im Thread. Karte auf Done?'),
      bot: { name: 'Ace', involve: 'ask', cardId: 'demo-invoices', cardTitle: board.title('demo-invoices'), proposal: { action: 'move', column: 'done' }, actions: [], state: null },
    })
    this.convos.set('sysbot:demo-3', { running: false, messages: [
      { id: 'c1', role: 'user', at: T - 6700, text: L('Don\'t ask me about exports like this. If it ran without errors, just put it on Done and tell me.', 'Sowas musst du nicht fragen. Wenn ein Export ohne Fehler durchläuft, schieb ihn einfach auf Done und sag mir Bescheid.') },
      { id: 'c2', role: 'bot', at: T - 6600, actions: ['demo-act-2'], text: L('Done, the card is on Done. From now on I move error-free exports to Done myself and only report it. I have noted this in my memory and in my skill "judging-board-events".', 'Erledigt, die Karte steht auf Done. Fehlerfreie Exporte schiebe ich ab jetzt selbst auf Done und melde es nur noch. Das habe ich mir gemerkt und in meinem Skill „judging-board-events“ festgehalten.') },
    ] })
    this.log.unshift(
      { at: ms(T - 6590), key: 'review:conversation', title: this.posts.get('sysbot:demo-3')!.text.slice(0, 80), outcome: 'review', reason: L('Review: memory +1, skill judging-board-events created', 'Rückblick: Gedächtnis +1, Skill judging-board-events angelegt') },
      { at: ms(T - 6600), key: 'convo:sysbot:demo-3', title: board.title('demo-invoices') || '', outcome: 'conversation', reason: L('answered a reply (1 action)', 'Antwort beantwortet (1 Aktion)'), actions: 1, postId: 'sysbot:demo-3' },
    )
    this.log.sort((a, b) => b.at - a.at)
    this.skills = [
      { name: 'judging-board-events', description: L('How Ace judges board events: when to act and report, when to ask', 'Wie Ace Board-Ereignisse beurteilt: wann handeln und melden, wann fragen'), origin: 'created', enabled: true, patches: 1, at: new Date(ms(T - 6590)).toISOString(),
        text: L('---\nname: judging-board-events\ndescription: How I judge board events\n---\n\n# Judging board events\n\n- **Exports and reports without errors:** move the card to Done myself, report it in one sentence.\n- **Release cards:** never move them to Done for the user; ask.\n- **Backups:** only failures are worth a message.\n',
          '---\nname: judging-board-events\ndescription: Wie ich Board-Ereignisse beurteile\n---\n\n# Board-Ereignisse beurteilen\n\n- **Exporte und Berichte ohne Fehler:** Karte selbst auf Done, in einem Satz melden.\n- **Release-Karten:** nie für den Nutzer auf Done, fragen.\n- **Backups:** nur Fehler sind eine Meldung wert.\n') },
      { name: 'ace-basics', description: L('How Ace works: events, board tools, read-only data sources, the decision and his guardrails', 'Wie Ace arbeitet: Ereignisse, Board-Tools, Datenquellen nur lesend, die Entscheidung und seine Grenzen'), origin: 'bundled', enabled: true, patches: 0, at: null,
        text: '---\nname: ace-basics\ndescription: How Ace works\n---\n\n# Ace basics\n\n- Board tools to look and act, as far as the autonomy allows.\n- Data sources: only the granted read tools.\n- No terminal, browser, file writes, web or messages.\n' },
      { name: 'when-to-ask-the-user', description: L('Which decisions stay with the user', 'Welche Entscheidungen beim Nutzer bleiben'), origin: 'patched', enabled: true, patches: 2, at: new Date(ms(T - 86400)).toISOString(),
        text: L('---\nname: when-to-ask-the-user\ndescription: Which decisions stay with the user\n---\n\n# When to ask\n\n- Anything that leaves the board (mails, deploys): ask.\n- A card that waits for the user: remind once, then leave it.\n', '---\nname: when-to-ask-the-user\ndescription: Welche Entscheidungen beim Nutzer bleiben\n---\n\n# Wann fragen\n\n- Alles, was das Board verlässt (Mails, Deploys): fragen.\n- Eine Karte, die auf den Nutzer wartet: einmal erinnern, dann liegen lassen.\n') },
    ]
    this.memory = [
      L('Exports that ran without errors: move to Done myself and report; never ask.', 'Fehlerfreie Exporte: selbst auf Done schieben und melden, nicht fragen.'),
      L('Deploy cards get a manual check before they go to Done.', 'Deploy-Karten werden von Hand geprüft, bevor sie auf Done gehen.'),
      L('Backup reports matter only when they fail.', 'Backup-Meldungen zählen nur, wenn sie fehlschlagen.'),
    ]
    this.migrationNote = true
    this.consults = demoConsults(T, helper)
    this.projectMissing = helper
    if (helper) this.settings.systemBot.project = 'demo-p-gone'
    const tool = (name: string, read: boolean, reason: string, description = ''): BotSourceTool => ({ name, read, reason, description })
    this.sources = [
      { name: 'tickets', transport: 'http', enabledForUser: true, level: 'read', granted: ['get_issue', 'list_issues', 'search_issues'], toolsAt: new Date(ms(T - 86400)).toISOString(), toolsFrom: 'cache',
        tools: [tool('get_issue', true, 'annotated read-only'), tool('list_issues', true, 'annotated read-only'), tool('search_issues', true, 'annotated read-only'), tool('create_issue', false, 'name suggests a write'), tool('update_issue', false, 'name suggests a write'), tool('delete_issue', false, 'destructive')], overrides: { allow: [], deny: [], readOnlyServer: false },
        // A grant from before 0.20.1, all tools annotated read-only: `untrusted` until you click (its calls are refused).
        trust: 'untrusted', trustChoice: null },
      { name: 'database', transport: 'stdio', enabledForUser: true, level: 'off', granted: [], toolsAt: new Date(ms(T - 3600)).toISOString(), toolsFrom: 'cache',
        tools: [tool('list_schemas', true, 'read tool by name'), tool('describe_table', true, 'read tool by name'), tool('execute_sql', false, 'runs code or queries; only with a read-only annotation'), tool('drop_table', false, 'destructive')] },
      { name: 'secrets', transport: 'stdio', enabledForUser: true, level: 'off', granted: [], toolsAt: new Date(ms(T - 7200)).toISOString(), toolsFrom: 'cache',
        tools: [tool('list_projects', true, 'annotated read-only'), tool('get_secret', false, 'handles secrets'), tool('create_secret', false, 'handles secrets')] },
      { name: 'mail', transport: 'http', enabledForUser: true, login: 'signed-out', level: 'off', granted: [], tools: null, toolsAt: null, toolsFrom: null },
      // A server that annotates every tool as writing (readOnlyHint: false), even its reads: nothing can be granted.
      { name: 'warehouse', transport: 'stdio', enabledForUser: true, level: 'off', granted: [], toolsAt: new Date(ms(T - 5400)).toISOString(), toolsFrom: 'cache',
        tools: [tool('list_tables', false, 'server marks it as not read-only'), tool('describe_table', false, 'server marks it as not read-only'), tool('query', false, 'server marks it as not read-only')] },
    ]
    for (const x of this.sources) this.retier(x)
    this.probe = { mail: [tool('search_threads', true, 'annotated read-only'), tool('get_thread', true, 'annotated read-only'), tool('create_draft', false, 'name suggests a write'), tool('send_message', false, 'name suggests a write')] }
    board.update('demo-weekly', { column: 'done', override: true })
    if (suggest) this.addSuggestion(T)
    if (paused) {
      const refusal = { code: 'permission_denied' }
      this.paused = { ...refusal, at: ms(T - 120), until: ms(T + 780), count: 3, backoff: 900e3 }
      this.log = [
        { at: ms(T - 120), key: '*', outcome: 'paused', refusal, reason: 'runs paused for 15 min after 3 refusals in a row (permission_denied)' },
        ...[120, 180, 240].map((s, i): BotLogEntry => ({ at: ms(T - s), key: `card:demo-${i}`, types: ['column'], title: board.title(['demo-logs', 'demo-weekly', 'demo-research'][i]) || '', outcome: 'error', refusal, reason: "Agentbox refused the run (permission_denied) – the gateway connection may not act on the bot's session" })),
        ...this.log,
      ]
    }
  }

  /** /demo?bot=suggest: the first two weeks (ADR 0050), his introduction and one suggestion. */
  private suggestions?: BotSuggestions
  private addSuggestion(T: number) {
    const post = (id: string, createdAt: number, text: string, suggestion: BotSuggestion) => this.posts.set(id, { id, createdAt, text, bot: { name: 'Ace', involve: 'propose', proposal: null, actions: [], state: null, suggestion } })
    this.settings.systemBot.suggest = true
    this.suggestions = {
      until: (T + 11 * 86400) * 1000, lastLook: { at: (T - 3600) * 1000, outcome: 'suggested', tasks: 14 },
      made: [{ id: 'mcp.sentry', name: 'Sentry', at: (T - 3600) * 1000, state: null }],
    }
    post('sysbot:demo-intro', T - 7200, L('For the next two weeks I look once a day at what you work on with me: your tasks, projects, rules and routines. If an app or a skill would save you work, I suggest it here, twice a week at most. I never set anything up myself, and only your own AI reads along.', 'In den nächsten zwei Wochen schaue ich einmal am Tag, woran du mit mir arbeitest: deine Aufgaben, Projekte, Regeln und Routinen. Würde dir eine App oder eine Fähigkeit Arbeit sparen, schlage ich sie hier vor, höchstens zweimal pro Woche. Ich richte nie selbst etwas ein, und mitlesen kann nur deine eigene KI.'), { kind: 'intro' })
    post('sysbot:demo-suggest', T - 60, L('You asked me twice this week to look for errors in your logs. With Sentry I would see them by myself, with the place where they happen.', 'Du hast mich diese Woche zweimal nach Fehlern in deinen Protokollen suchen lassen. Mit Sentry sehe ich sie von selbst, mit der Stelle, an der sie passieren.'), {
      kind: 'mcp', id: 'mcp.sentry', name: 'Sentry', summary: L('Errors of your apps, with cause and place', 'Fehler deiner Apps, mit Ursache und Stelle'),
      seen: ['demo-logs', 'demo-weekly'].map((id) => ({ id, title: this.board.title(id) || '' })),
    })
  }
  private answerSuggestion(post: Post, choice: string): Reply {
    const { suggestion } = post.bot
    post.bot.state = choice as BotPost['state']
    if (suggestion!.kind !== 'intro') this.suggestions!.made[0].state = choice as 'yes' | 'no' | 'later'
    else if (choice === 'no') this.settings.systemBot.suggest = false
    if (choice === 'later') post.snoozedUntil = now() + 3 * 86400
    else { post.archivedAt = now(); delete post.snoozedUntil }
    return { status: 200, body: { item: this.item(post.id) } }
  }

  /** The user answered the helper's request: the question goes on and is answered. */
  answerHelper(state: 'allowed' | 'denied') {
    this.consults = this.consults.map((c) => (c.id !== 'demo-c4' ? c : { ...c, status: 'answered', durationMs: 95_000, requests: c.requests.map((r) => ({ ...r, state })),
      answer: state === 'allowed' ? L('It was missing; I recorded it.', 'Sie fehlte; ich habe sie erfasst.') : L('It is missing, and I was not allowed to record it.', 'Sie fehlt, und ich durfte sie nicht erfassen.') }))
  }

  /** Like the backend (system-bot-sources.mjs): no tier while not granted; a grant the user confirms gets their
   *  trust choice, else `full`; an override regrant keeps the tier it has. */
  private retier(src: BotDataSource, confirmed = false) {
    if (src.trustChoice === undefined) src.trustChoice = null
    if (src.level !== 'read') { src.trust = null; return }
    src.trust = src.trustChoice || (confirmed ? null : src.trust) || 'full'
  }

  private sourcesView() { for (const x of this.sources) this.retier(x); return { profile: 'default-ace', own: this.settings.systemBot.enabled, sources: this.sources } }

  /** A reply to a post: the conversation with Ace (ADR 0034), answered after a moment; `handoff` needs a real backend. */
  reply(id: string, body: { text?: string; handoff?: boolean }): Reply {
    const text = String(body.text || '').trim()
    if (body.handoff) return { status: 409, body: { error: L('Continuing as a normal chat needs a real backend.', 'Als normalen Chat fortsetzen braucht ein echtes Backend.') } }
    if (!text) return { status: 400, body: { error: 'text required' } }
    const c = this.convos.get(id) || { messages: [], running: false }
    if (c.running) return { status: 409, body: { error: L('Ace is still answering', 'Ace antwortet noch') } }
    this.convos.set(id, c)
    delete this.posts.get(id)?.archivedAt
    c.messages.push({ id: `u${Date.now()}`, role: 'user', text, at: now() })
    c.running = true
    const later = this.board.later || ((ms: number, fn: () => void) => setTimeout(fn, ms))
    later(900, () => {
      c.messages.push({ id: `b${Date.now()}`, role: 'bot', at: now(), text: L('Understood. I will handle it like that from now on and have noted it in my memory.', 'Verstanden. So mache ich das ab jetzt und habe es mir gemerkt.') })
      c.running = false
      this.memory.unshift(text.slice(0, 200))
      this.board.emit?.('quick', this.item(id))
      this.board.emit?.('reload', { id, final: true })
    })
    return { status: 200, body: { session: this.item(id), messages: this.thread(id), hasMore: false } }
  }

  private view(p: Post): BotPost {
    const actions = p.bot.actions.map((id) => this.actions.find((a) => a.id === id)).filter((a): a is BotActionEntry => !!a)
      .map((a) => ({ id: a.id, kind: a.kind, ...(a.column ? { column: a.column } : {}), title: a.title, undoable: a.undoable, undone: !!a.undone }))
    return { ...p.bot, name: this.settings.systemBot.name, actions }
  }

  /** A post as a feed entry (like the backend's botPostItem). */
  item(id: string): QuickChat | null {
    const p = this.posts.get(id)
    if (!p) return null
    return {
      id, title: p.text.slice(0, 70), source: 'chat', system: false, column: 'done', autoColumn: 'done', override: false, activity: '',
      initialPrompt: p.text, createdAt: p.createdAt, updatedAt: p.createdAt, test: false, pending: [], agents: [], agentNote: '',
      ...(p.snoozedUntil ? { snoozedUntil: p.snoozedUntil } : {}), ...(p.archivedAt ? { archivedAt: p.archivedAt } : {}),
      quick: true, message: { text: p.text, ts: p.createdAt, attachments: [], author: 'system-bot' }, bot: this.view(p), ...this.convoFields(id),
    }
  }

  private convoFields(id: string) {
    const c = this.convos.get(id)
    const msgs = c?.messages || []
    return { replies: msgs.length, lastReplyAt: msgs.at(-1)?.at ?? null, participants: [...new Set(msgs.map((m) => (m.role === 'bot' ? 'bot' as const : 'user' as const)))], running: !!c?.running, messageCount: msgs.length }
  }
  items() { return [...this.posts.keys()].map((id) => this.item(id)!) }
  has(id: string) { return this.posts.has(id) }
  thread(id: string): ThreadMessage[] {
    const p = this.posts.get(id)!
    const name = this.settings.systemBot.name
    const out: ThreadMessage[] = [{ key: 'system-bot', role: 'event', text: p.text, ts: p.createdAt, event: { source: 'system-bot', title: name } }]
    for (const m of this.convos.get(id)?.messages || []) {
      if (m.role === 'user') { out.push({ key: `sysbot-msg:${m.id}`, role: 'user', text: m.text, ts: m.at }); continue }
      const actions = (m.actions || []).map((a) => this.actions.find((x) => x.id === a)).filter((a): a is BotActionEntry => !!a)
        .map((a) => ({ id: a.id, kind: a.kind, ...(a.column ? { column: a.column } : {}), title: a.title, undoable: a.undoable, undone: !!a.undone }))
      out.push({ key: `sysbot-msg:${m.id}`, role: 'event', text: m.text, ts: m.at, event: { source: 'system-bot', title: name, ...(actions.length ? { actions } : {}) } })
    }
    return out
  }

  status(): SystemBotStatus {
    const s = this.settings.systemBot
    return {
      pushGate: { held: this.heldPush ? [{ id: 'demo', title: L('Backup complete', 'Sicherung abgeschlossen'), why: 'busy' }] : [] },
      enabled: s.enabled, name: s.name, running: false, queued: 0, postsToday: s.enabled ? 2 : 0, asksToday: s.enabled ? 2 : 0, pending: this.pending, rejected: this.rejected, log: this.log, actions: this.actions, rules: this.rules,
      profile: { name: 'default-ace', mode: s.enabled ? 'profile' : 'off', error: null },
      memory: this.memory.length ? this.memory.join('\n§\n') : null,
      memoryEntries: this.memory.map((text, index): BotMemoryEntry => ({ index, id: memId(text), text })),
      skills: this.skills.map(({ text: _t, ...sk }) => sk),
      inheritedSkills: s.enabled ? 1 : 0,
      builtin: DEMO_BUILTIN,
      paused: this.paused,
      consults: this.consults,
      projectMissing: this.projectMissing,
      suggestions: this.suggestions,
      migration: this.migrationNote ? { version: '0.11.1', at: new Date().toISOString(), memoryRemoved: 16, skillsMoved: 65, backup: 'backup-0.11.1' } : null,
    }
  }

  /** A held-back proposal posted (what "Jetzt zeigen" does; /demo?bot=held starts with it shown). */
  private showHeld(it: BotPendingPost) {
    this.pending = this.pending.filter((x) => x !== it)
    const id = `sysbot:demo-held-${it.id}`
    this.posts.set(id, { id, createdAt: now(), text: it.message, bot: { name: 'Ace', involve: 'propose', proposal: null, actions: [], state: null, heldAt: it.at,
      choices: [{ id: 'a1', label: L('Archive the 3 cards', 'Die 3 Karten archivieren'), do: 'archive', cardId: 'demo-research' }] } })
    return id
  }

  /** The bot's routes of the demo backend; null when the path is not one of them. */
  handle(method: string, p: string, body: Record<string, unknown>): Reply | null {
    let m: RegExpMatchArray | null
    if (p === '/api/settings' && method === 'GET') return { status: 200, body: { settings: this.settings, systemBot: this.status() } }
    if (p === '/api/settings' && method === 'PUT') {
      // Like the backend: a change of the settings ends a pause after refusals.
      if (this.paused) { this.paused = null; this.log.unshift({ at: Date.now(), key: '*', outcome: 'resumed', reason: 'runs resumed (settings changed)' }) }
      const b = body as Partial<HermesSettings>
      this.settings = { models: { ...this.settings.models, ...(b.models || {}) }, systemBot: { ...this.settings.systemBot, ...(b.systemBot || {}), events: { ...this.settings.systemBot.events, ...(b.systemBot?.events || {}) }, consult: { ...this.settings.systemBot.consult, ...(b.systemBot?.consult || {}) } } }
      if (b.systemBot?.project) this.projectMissing = false
      return { status: 200, body: { settings: this.settings, systemBot: this.status() } }
    }
    if (p === '/api/system-bot/pushes/demo' && method === 'POST') {
      this.heldPush = false
      return { status: 200, body: this.status() }
    }
    if (p === '/api/system-bot' && method === 'GET') return { status: 200, body: this.status() }
    if (p === '/api/system-bot/migration-note' && method === 'DELETE') { this.migrationNote = false; return { status: 200, body: this.status() } }
    if (p === '/api/system-bot/sources' && method === 'GET') return { status: 200, body: this.sourcesView() }
    if ((m = p.match(/^\/api\/system-bot\/sources\/([^/]+)(\/tools)?$/))) {
      const src = this.sources.find((x) => x.name === decodeURIComponent(m![1]))
      if (!src) return { status: 404, body: { error: 'not found' } }
      if (m[2] && method === 'POST') { src.tools = this.probe[src.name] || []; src.toolsFrom = 'probe'; src.toolsAt = new Date().toISOString(); return { status: 200, body: this.sourcesView() } }
      if (!m[2] && method === 'PUT') {
        if (body.level === 'off') { src.level = 'off'; src.granted = []; return { status: 200, body: this.sourcesView() } }
        const allowed = new Set((src.tools || []).filter((x) => x.read).map((x) => x.name))
        const want = Array.isArray(body.tools) ? (body.tools as string[]) : []
        const bad = want.filter((x) => !allowed.has(x))
        if (bad.length || !want.length) return { status: 400, body: { error: bad.length ? `not read tools: ${bad.join(', ')}` : 'no tools confirmed' } }
        src.level = 'read'; src.granted = [...want].sort(); this.retier(src, true)
        return { status: 200, body: this.sourcesView() }
      }
    }
    if ((m = p.match(/^\/api\/system-bot\/sources\/([^/]+)\/trust$/)) && method === 'PUT') {
      const src = this.sources.find((x) => x.name === decodeURIComponent(m![1]))
      if (!src) return { status: 404, body: { error: 'not found' } }
      if (!('trust' in body) || (body.trust !== null && body.trust !== 'full' && body.trust !== 'untrusted')) return { status: 400, body: { error: 'trust: full, untrusted or null' } }
      src.trustChoice = body.trust as BotDataSource['trustChoice']
      this.retier(src, true)
      return { status: 200, body: this.sourcesView() }
    }
    if ((m = p.match(/^\/api\/system-bot\/sources\/([^/]+)\/overrides$/)) && method === 'PUT') {
      const src = this.sources.find((x) => x.name === decodeURIComponent(m![1]))
      if (!src) return { status: 404, body: { error: 'not found' } }
      const o = { allow: (body.allow as string[]) || [], deny: (body.deny as string[]) || [], readOnlyServer: !!body.readOnlyServer }
      src.overrides = o
      for (const x of src.tools || []) {
        const base = this.base[`${src.name}/${x.name}`] ?? (this.base[`${src.name}/${x.name}`] = { read: x.read, reason: x.reason })
        x.override = o.deny.includes(x.name) ? 'deny' : o.allow.includes(x.name) ? 'allow' : o.readOnlyServer && x.reason !== 'destructive' ? 'server' : null
        x.read = x.override === 'deny' ? false : x.override ? true : base.read
        x.reason = x.override ? `override: ${x.override}` : base.reason
      }
      src.granted = src.level === 'read' ? (src.tools || []).filter((x) => x.read).map((x) => x.name).sort() : []
      return { status: 200, body: this.sourcesView() }
    }
    if (p === '/api/system-bot/sources-recommended' && (method === 'GET' || method === 'POST')) {
      const servers = this.sources.filter((x) => x.tools?.some((t) => t.read)).map((x) => ({ name: x.name, read: x.tools!.filter((t) => t.read).length, total: x.tools!.length }))
      const summary = { servers, read: servers.reduce((n, x) => n + x.read, 0), total: servers.reduce((n, x) => n + x.total, 0) }
      if (method === 'POST') for (const x of this.sources) if (x.tools?.some((t) => t.read)) { x.level = 'read'; x.granted = x.tools.filter((t) => t.read).map((t) => t.name).sort(); this.retier(x, true) }
      return { status: 200, body: { summary, ...this.sourcesView() } }
    }
    if ((m = p.match(/^\/api\/system-bot\/skills\/([^/]+)$/))) {
      const sk = this.skills.find((x) => x.name === decodeURIComponent(m![1]))
      if (!sk) return { status: 404, body: { error: 'not found' } }
      if (method === 'GET') return { status: 200, body: { name: sk.name, text: sk.text } }
      if (method === 'PUT') { sk.enabled = !!body.enabled; return { status: 200, body: this.status() } }
      if (method === 'DELETE') { this.skills = this.skills.filter((x) => x !== sk); return { status: 200, body: this.status() } }
    }
    if ((m = p.match(/^\/api\/system-bot\/memory\/([0-9a-f]+)$/)) && method === 'DELETE') {
      const before = this.memory.length
      this.memory = this.memory.filter((x) => memId(x) !== m![1])
      return this.memory.length < before ? { status: 200, body: this.status() } : { status: 404, body: { error: 'not found' } }
    }
    if (p === '/api/system-bot/rules' && method === 'PUT') {
      const list = Array.isArray(body.rules) ? body.rules as (string | { id?: string; text: string })[] : []
      this.rules = list.map((r, i) => (typeof r === 'string' ? { id: `demo-rule-u${i}-${now()}`, text: r, at: Date.now(), by: 'user' as const } : this.rules.find((x) => x.id === r.id && x.text === r.text) || { id: r.id || `demo-rule-u${i}-${now()}`, text: r.text, at: Date.now(), by: 'user' as const })).filter((r) => r.text.trim())
      return { status: 200, body: this.status() }
    }
    if ((m = p.match(/^\/api\/system-bot\/rules\/([^/]+)$/)) && method === 'DELETE') {
      const before = this.rules.length
      this.rules = this.rules.filter((r) => r.id !== decodeURIComponent(m![1]))
      return this.rules.length < before ? { status: 200, body: this.status() } : { status: 404, body: { error: 'not found' } }
    }
    if ((m = p.match(/^\/api\/system-bot\/pending\/([^/]+)$/)) && (method === 'POST' || method === 'DELETE')) {
      const it = this.pending.find((x) => x.id === decodeURIComponent(m![1]))
      if (!it) return { status: 404, body: { error: 'not found' } }
      if (method === 'POST') this.board.emit?.('quick', this.item(this.showHeld(it)))
      else this.pending = this.pending.filter((x) => x !== it)
      return { status: 200, body: this.status() }
    }
    if ((m = p.match(/^\/api\/system-bot\/actions\/([^/]+)\/undo$/)) && method === 'POST') {
      const a = this.actions.find((x) => x.id === m![1])
      if (!a || a.undone || !a.undoable) return { status: 409, body: { error: 'cannot undo' } }
      this.undo(a)
      return { status: 200, body: this.status() }
    }
    if ((m = p.match(/^\/api\/system-bot\/posts\/([^/]+)\/([a-z-]+)(?:\/([^/]+))?$/)) && method === 'POST') {
      const post = this.posts.get(decodeURIComponent(m[1]))
      if (!post) return { status: 404, body: { error: 'not found' } }
      const choice = m[2]
      if (post.bot.suggestion) return this.answerSuggestion(post, choice)
      if (choice === 'undo') { for (const id of post.bot.actions) { const a = this.actions.find((x) => x.id === id); if (a && !a.undone) this.undo(a) } post.bot.state = 'undone' }
      else if (choice === 'yes') { if (post.bot.cardId && post.bot.proposal?.action === 'move') this.board.update(post.bot.cardId, { column: post.bot.proposal.column, override: true }); post.bot.state = 'yes' }
      else if (choice === 'act') {
        const c = (post.bot.choices || []).find((x) => x.id === decodeURIComponent(m![3] || ''))
        if (!c) return { status: 404, body: { error: 'no such action' } }
        if (c.do === 'move' && c.cardId && c.column) this.board.update(c.cardId, { column: c.column as Session['column'], override: true })
        post.bot.state = 'yes'; post.bot.done = { id: c.id, label: c.label, at: Date.now() }
      }
      else if (choice === 'restore') { delete post.archivedAt; post.bot.state = null; delete post.bot.withdrawn }
      else if (choice === 'no') post.bot.state = 'no'
      else if (choice === 'later') post.snoozedUntil = now() + 3 * 3600
      else if (choice === 'up' || choice === 'down') post.bot.reaction = choice
      else if (choice === 'unrate') { if (!post.bot.reaction) return { status: 409, body: { error: 'no rating to take back' } }; post.bot.reaction = null }
      else return { status: 400, body: { error: 'bad choice' } }
      // Answered by a button and nothing else open: archived, like on a real box.
      const last = this.convos.get(post.id)?.messages.at(-1)
      const waits = this.convos.get(post.id)?.running || (last?.role === 'bot' && /\?\s*$/.test(last.text))
      if (['yes', 'act', 'no', 'undo'].includes(choice) && !waits) { post.archivedAt = now(); delete post.snoozedUntil }
      return { status: 200, body: { item: this.item(post.id) } }
    }
    return null
  }

  /** Snooze and archive of a post (the feed's own actions). */
  patch(id: string, patch: { snoozedUntil?: number; archivedAt?: number }) {
    const p = this.posts.get(id)
    if (p) Object.assign(p, patch)
    return this.item(id)
  }

  private undo(a: BotActionEntry) {
    a.undone = { at: Date.now(), by: 'Demo' }
    if (a.kind === 'move' && a.cardId) this.board.update(a.cardId, { column: 'waiting', override: false })
  }
}
