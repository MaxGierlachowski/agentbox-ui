// The system bot (Mat, ADR 0032) in demo mode: Settings → Mat with its log, actions and rules, and with
// /demo?bot=1 two posts in the Chat tab (a report with undo, a question with a proposal). Only DemoBackend
// uses this; the real bot runs in the backend (server/src/system-bot.mjs).
import type { BotActionEntry, BotLogEntry, BotPost, BotRule, HermesSettings, QuickChat, Session, SystemBotStatus, ThreadMessage } from '@shared/types'
import { lang } from './i18n'

const L = (en: string, de: string) => (lang === 'de' ? de : en)
const now = () => Math.floor(Date.now() / 1000)
type Reply = { status: number; body: unknown }

type Post = { id: string; createdAt: number; text: string; bot: Omit<BotPost, 'actions'> & { actions: string[] }; snoozedUntil?: number; archivedAt?: number }

export class DemoBot {
  settings: HermesSettings
  private posts = new Map<string, Post>()
  private actions: BotActionEntry[] = []
  private log: BotLogEntry[] = []
  private rules: BotRule[] = []

  /** on: the bot switched on, with its posts and history (/demo?bot=1). `move`: the board change of its report. */
  constructor(on: boolean, private board: { update: (id: string, patch: Partial<Session>) => void; title: (id: string) => string | null }) {
    this.settings = {
      models: { chat: null, systemBot: null },
      systemBot: {
        enabled: on, name: 'Mat', autonomy: 'normal', events: { column: true, turn: true, agent: true, inbox: true, idle: true },
        idleHours: 24, debounceSeconds: 45, budgetPerDay: 10, pauseMinutes: 10, dedupeDays: 7, minConfidence: 70, quietHours: { from: '22:00', to: '07:00' },
      },
    }
    if (!on) return
    const T = now()
    const ms = (s: number) => s * 1000
    this.actions = [{ id: 'demo-act-1', at: ms(T - 1500), runId: 'r1', kind: 'move', cardId: 'demo-weekly', title: board.title('demo-weekly') || '', column: 'done', undoable: true, postId: 'sysbot:demo-1' }]
    this.rules = [
      { id: 'demo-rule-1', text: L('Nightly backup reports: only report failures.', 'Nächtliche Backup-Meldungen: nur Fehler melden.'), at: ms(T - 86400 * 3), by: 'bot' },
      { id: 'demo-rule-2', text: L('Never move release cards to Done on my behalf.', 'Release-Karten nie für mich auf Done schieben.'), at: ms(T - 86400), by: 'user' },
    ]
    this.log = [
      { at: ms(T - 300), key: 'card:demo-logs', types: ['agent.done'], title: board.title('demo-logs') || '', outcome: 'posted', involve: 'ask', confidence: 64, reason: L('agent finished; no errors since 10:12, but no test run', 'Agent fertig; seit 10:12 keine Fehler, aber kein Testlauf'), postId: 'sysbot:demo-2' },
      { at: ms(T - 900), key: 'cron:Nightly backup', types: ['inbox'], title: L('Nightly backup', 'Nächtliches Backup'), outcome: 'silent', involve: 'silent', confidence: 95, reason: L('backup ok; rule: report failures only', 'Backup ok; Regel: nur Fehler melden') },
      { at: ms(T - 1500), key: 'card:demo-weekly', types: ['turn.done'], title: board.title('demo-weekly') || '', outcome: 'posted', involve: 'report', confidence: 91, reason: L('summary complete, nothing open', 'Bericht vollständig, nichts offen'), actions: 1, postId: 'sysbot:demo-1' },
      { at: ms(T - 2400), key: 'card:demo-research', types: ['column'], title: board.title('demo-research') || '', outcome: 'unchanged', reason: L('same state as last time: no model call', 'gleicher Stand wie zuletzt: kein Modell-Aufruf') },
      { at: ms(T - 3600), key: 'notify:shop', types: ['inbox'], title: L('New order', 'Neue Bestellung'), outcome: 'budget', involve: 'report', reason: L('daily budget reached', 'Tagesbudget erreicht') },
    ]
    this.posts.set('sysbot:demo-1', {
      id: 'sysbot:demo-1', createdAt: T - 1500,
      text: L('The weekly summary is complete and in the thread; I moved the card to Done. Next: share it in the team channel.', 'Der Wochenbericht ist vollständig und steht im Thread; ich habe die Karte auf Done geschoben. Als Nächstes: im Team-Channel teilen.'),
      bot: { name: 'Mat', involve: 'report', cardId: 'demo-weekly', cardTitle: board.title('demo-weekly'), proposal: null, actions: ['demo-act-1'], state: null },
    })
    this.posts.set('sysbot:demo-2', {
      id: 'sysbot:demo-2', createdAt: T - 300,
      text: L('The staging logs agent is done: no errors since 10:12, but nobody ran the smoke test again. Move the card to Done, or keep it until the test ran?', 'Der Agent für die Staging-Logs ist fertig: seit 10:12 keine Fehler, aber den Smoke-Test hat niemand erneut laufen lassen. Karte auf Done, oder behalten, bis der Test lief?'),
      bot: { name: 'Mat', involve: 'ask', cardId: 'demo-logs', cardTitle: board.title('demo-logs'), proposal: { action: 'move', column: 'done' }, actions: [], state: null },
    })
    board.update('demo-weekly', { column: 'done', override: true })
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
      id, title: p.text.slice(0, 70), source: 'chat', system: false, column: 'done', autoColumn: 'done', override: false, running: false, activity: '',
      initialPrompt: p.text, createdAt: p.createdAt, updatedAt: p.createdAt, messageCount: 0, test: false, pending: [], agents: [], agentNote: '',
      ...(p.snoozedUntil ? { snoozedUntil: p.snoozedUntil } : {}), ...(p.archivedAt ? { archivedAt: p.archivedAt } : {}),
      quick: true, message: { text: p.text, ts: p.createdAt, attachments: [], author: 'system-bot' }, bot: this.view(p), replies: 0, lastReplyAt: null, participants: [],
    }
  }
  items() { return [...this.posts.keys()].map((id) => this.item(id)!) }
  has(id: string) { return this.posts.has(id) }
  thread(id: string): ThreadMessage[] {
    const p = this.posts.get(id)!
    return [{ key: 'system-bot', role: 'event', text: p.text, ts: p.createdAt, event: { source: 'system-bot', title: this.settings.systemBot.name } }]
  }

  status(): SystemBotStatus {
    const s = this.settings.systemBot
    return {
      enabled: s.enabled, name: s.name, running: false, queued: 0, postsToday: s.enabled ? 2 : 0, log: this.log, actions: this.actions, rules: this.rules,
      profile: { name: 'default-mat', mode: s.enabled ? 'profile' : 'off', error: null },
      memory: s.enabled ? L('- Deploy cards get a manual check before they go to Done.\n- Backup reports matter only when they fail.', '- Deploy-Karten werden von Hand geprüft, bevor sie auf Done gehen.\n- Backup-Meldungen zählen nur, wenn sie fehlschlagen.') : null,
    }
  }

  /** The bot's routes of the demo backend; null when the path is not one of them. */
  handle(method: string, p: string, body: Record<string, unknown>): Reply | null {
    let m: RegExpMatchArray | null
    if (p === '/api/settings' && method === 'GET') return { status: 200, body: { settings: this.settings, systemBot: this.status() } }
    if (p === '/api/settings' && method === 'PUT') {
      const b = body as Partial<HermesSettings>
      this.settings = { models: { ...this.settings.models, ...(b.models || {}) }, systemBot: { ...this.settings.systemBot, ...(b.systemBot || {}), events: { ...this.settings.systemBot.events, ...(b.systemBot?.events || {}) } } }
      return { status: 200, body: { settings: this.settings, systemBot: this.status() } }
    }
    if (p === '/api/system-bot' && method === 'GET') return { status: 200, body: this.status() }
    if (p === '/api/system-bot/rules' && method === 'PUT') {
      const list = Array.isArray(body.rules) ? body.rules as (string | { id?: string; text: string })[] : []
      this.rules = list.map((r, i) => (typeof r === 'string' ? { id: `demo-rule-u${i}-${now()}`, text: r, at: Date.now(), by: 'user' as const } : this.rules.find((x) => x.id === r.id && x.text === r.text) || { id: r.id || `demo-rule-u${i}-${now()}`, text: r.text, at: Date.now(), by: 'user' as const })).filter((r) => r.text.trim())
      return { status: 200, body: this.status() }
    }
    if ((m = p.match(/^\/api\/system-bot\/actions\/([^/]+)\/undo$/)) && method === 'POST') {
      const a = this.actions.find((x) => x.id === m![1])
      if (!a || a.undone || !a.undoable) return { status: 409, body: { error: 'cannot undo' } }
      this.undo(a)
      return { status: 200, body: this.status() }
    }
    if ((m = p.match(/^\/api\/system-bot\/posts\/([^/]+)\/([a-z]+)$/)) && method === 'POST') {
      const post = this.posts.get(decodeURIComponent(m[1]))
      if (!post) return { status: 404, body: { error: 'not found' } }
      const choice = m[2]
      if (choice === 'undo') { for (const id of post.bot.actions) { const a = this.actions.find((x) => x.id === id); if (a && !a.undone) this.undo(a) } post.bot.state = 'undone' }
      else if (choice === 'yes') { if (post.bot.cardId && post.bot.proposal?.action === 'move') this.board.update(post.bot.cardId, { column: post.bot.proposal.column, override: true }); post.bot.state = 'yes' }
      else if (choice === 'no') post.bot.state = 'no'
      else if (choice === 'later') post.snoozedUntil = now() + 3 * 3600
      else return { status: 400, body: { error: 'bad choice' } }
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
