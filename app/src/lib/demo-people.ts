// Who did what in the demo with a team (/demo?team=1): authors and people in charge of the sample cards, their history,
// and the refusals of a box. Who the people are and what they may do is in demo-team.ts.
import { mayAnswer, mayAssign, mayChangeCard, can, MISSING_RIGHT, MISSING_RIGHT_TEXT, seesProject, type Actor, type Right } from '@shared/rights'
import { DEFAULT_PROJECT, type CardHistory, type InboxItem, type Session, type ThreadMessage } from '@shared/types'
import type { DemoTeam } from './demo-team'
import { DEMO_FILES_SESSION } from './demo-files'
import { lang } from './i18n'

const L = (en: string, de: string) => (lang === 'de' ? de : en)
const now = () => Math.floor(Date.now() / 1000)
type Reply = { status: number; body: unknown }
type Host = {
  sessions: Map<string, Session>
  messages: Map<string, ThreadMessage[]>
  items: InboxItem[]
  labelName: (id: string) => string | null
  update: (id: string, patch: Partial<Session>) => Session | null
}

/** [card, created by, in charge, who wrote its messages (in turn; default: the creator)] */
const CARDS: [string, string, string | null, string[]?][] = [
  ['demo-site', 'mara', 'diana', ['mara', 'diana']],
  ['demo-release', 'diana', 'jonas'],
  ['demo-research', 'mara', 'mara'],
  ['demo-logs', 'jonas', 'jonas'],
  ['demo-weekly', 'diana', 'mara'],
  ['demo-idea', 'jonas', null],
  ['demo-invoices', 'lea', 'diana'],
  [DEMO_FILES_SESSION, 'mara', 'mara'],
  ['demo-q-tokio', 'mara', 'mara'],
  ['demo-q-regex', 'diana', 'diana'],
  ['demo-q-branch', 'jonas', 'jonas', ['jonas', 'jonas', 'mara']],
  ['demo-q-summary', 'mara', 'mara'],
]
const refused: Reply = { status: 409, body: { error: MISSING_RIGHT_TEXT, code: MISSING_RIGHT } }

export class DemoPeople {
  private histories = new Map<string, CardHistory[]>()
  private notify: 'mine' | 'all'

  constructor(private readonly team: DemoTeam, private readonly host: Host) {
    this.notify = this.me().role === 'owner' ? 'all' : 'mine'
    const { sessions, messages } = host
    for (const [id, creator, assignee, writers = [creator]] of CARDS) {
      const card = sessions.get(id)
      if (!card) continue
      Object.assign(card, { createdBy: `person_${creator}`, assignee: assignee && `person_${assignee}` })
      const mine = (messages.get(id) ?? []).filter((m) => m.role === 'user')
      mine.forEach((m, i) => { m.by = `person_${writers[i % writers.length]}` })
      this.seed(id, creator, 'created', null, card.createdAt)
      if (assignee && assignee !== creator) this.seed(id, creator, 'assigned', `person_${assignee}`, card.createdAt + 60)
    }
    const site = sessions.get('demo-site')
    if (site) {
      const at = site.updatedAt - 2500
      this.seed('demo-site', 'diana', 'approved', 'once', at)
      host.items.push({
        id: 'demo-i-answered', kind: 'approval', source: 'hermes', sessionId: 'demo-site', title: site.title, text: 'npm install -D @astrojs/cloudflare', at, read: true,
        resolution: { at, by: 'ui', choice: 'once', person: 'person_diana' },
      })
      host.items.sort((a, b) => b.at - a.at)
    }
    host.items.unshift({ id: 'signin:demo', kind: 'signin', source: 'agentbox', people: [this.id()], sessionId: null, title: 'iPhone', text: L('Signed in on a new device', 'Neues Gerät angemeldet'), device: { id: 'demo-new-phone', name: 'iPhone' }, at: now() - 200, read: false })
    const daily = sessions.get('demo-daily')
    if (daily) this.histories.set(daily.id, [{ at: daily.createdAt, by: { kind: 'automation', id: null, name: L('Daily report', 'Tagesbericht') }, action: 'created', target: null }])
    this.seed('demo-invoices', 'diana', 'column', 'done', now() - 80_000)
  }

  private me = (): Actor => this.team.actor()
  private name = (id: string) => this.team.directory().find((p) => p.id === id)?.name ?? '?'
  private seed(card: string, who: string, action: CardHistory['action'], target: string | null, at: number) {
    const id = `person_${who}`
    this.histories.set(card, [...this.histories.get(card) ?? [], { at, by: { kind: 'person', id, name: this.name(id) }, action, target }])
  }
  private note(card: string, action: CardHistory['action'], target: string | null = null) {
    const { id, name } = this.me()
    this.histories.set(card, [...this.histories.get(card) ?? [], { at: now(), by: { kind: 'person', id, name }, action, target }])
  }

  sees = (s: Session) => seesProject(this.me(), s.project ?? DEFAULT_PROJECT)
  /** For a message or an answer. */
  id = () => this.me().id
  /** For a new card. */
  newCard(id: string) {
    this.note(id, 'created')
    return { createdBy: this.me().id, assignee: this.me().id }
  }

  /** Its own routes and the refusals; null: go on as without a team. What a card's history keeps is noted here. */
  handle(method: string, path: string, body: Record<string, unknown>): Reply | null {
    const me = this.me()
    const needs = (right: Right) => (can(me, right) ? null : refused)
    if (path === '/api/people/prefs') {
      if (method === 'POST') this.notify = body.notify === 'mine' ? 'mine' : 'all'
      return { status: 200, body: { notify: this.notify } }
    }
    if ((path === '/api/sessions' || path === '/api/quick') && method === 'POST') return needs('cards.create')
    if (/^\/api\/(projects|labels)/.test(path) && method !== 'GET') return needs('projects.manage')
    if (path.startsWith('/api/automations') && method !== 'GET') return needs('automations.manage')
    if (path === '/api/board/archive' && method === 'POST') {
      body.ids = (body.ids as string[]).filter((id) => { const s = this.host.sessions.get(id); return s && mayChangeCard(me, s) })
      for (const id of body.ids as string[]) this.note(id, 'archived')
      return null
    }
    const [, id, action] = path.match(/^\/api\/(?:sessions|quick)\/([^/]+)\/([a-z]+)$/)?.map(decodeURIComponent) ?? []
    const card = this.host.sessions.get(id)
    if (!card) return null
    if (action === 'history') return { status: 200, body: { entries: this.histories.get(id) ?? [] } }
    if (method === 'GET') return null
    if (action === 'assign') {
      const person = body.person as string | null
      if (!mayAssign(me, card, person)) return refused
      this.note(id, 'assigned', person)
      return { status: 200, body: { session: this.host.update(id, { assignee: person }) } }
    }
    if (action === 'messages') return needs('cards.write')
    if (action === 'respond') {
      if (!mayAnswer(me, card)) return refused
      const clarify = card.pending.find((p) => p.promptId === body.promptId)?.kind === 'clarify'
      this.note(id, clarify ? 'answered' : body.choice === 'deny' ? 'denied' : 'approved', clarify ? null : String(body.choice))
      return null
    }
    const on = method !== 'DELETE'
    const noted: Record<string, [CardHistory['action'], string | null]> = {
      column: ['column', String(body.column)],
      archive: [on ? 'archived' : 'restored', null],
      snooze: [on ? 'snoozed' : 'woken', null],
      label: ['label', body.label ? this.host.labelName(String(body.label)) : null],
      interrupt: ['stopped', null],
    }
    if (!noted[action]) return null
    if (!mayChangeCard(me, card)) return refused
    this.note(id, ...noted[action])
    return null
  }
}
