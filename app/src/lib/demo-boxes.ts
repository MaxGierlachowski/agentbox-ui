// Connected boxes in the demo (/demo?backend=…&boxes=<state>, also with &team=1&as=…). Answers `/api/box/boxes/*` with
// the rules of the box and `/api/boxes*` with those of the backend, kept in memory. The person here has the Development
// box and asks Anna's CFO box; in `suggestion`, `nothing` and `decision` it is the other way round.
import { can, MISSING_RIGHT, MISSING_RIGHT_TEXT, type Actor, type Right } from '@shared/rights'
import { isOver, PEER_LIMITS, readBoxLink, writeBoxLink } from '@shared/peer'
import type { Session, ThreadMessage } from '@shared/types'
import type { AnswerBox, AskBox, BoxDraft, BoxErrorCode, BoxesEvent, BoxMessage, BoxQuestion, ConnectedBox, InboxBoxes, ReleasedFact } from '@shared/boxes'
import type { BoxLink, BoxOffer, BoxRelation } from './boxes'
import { lang } from './i18n'

export const DEMO_BOX_STATES = ['empty', 'invited', 'confirm', 'accepted', 'connected', 'offline', 'waiting', 'back', 'suggestion', 'nothing', 'decision', 'answered', 'declined', 'expired', 'ended'] as const
export type DemoBoxState = (typeof DEMO_BOX_STATES)[number]

const L = (en: string, de: string) => (lang === 'de' ? de : en)
const HOUR = 3600
const DAY = 24 * HOUR
const now = () => Date.now() / 1000
const iso = (s: number) => new Date(s * 1000).toISOString()
const CODE = '482913'
const APP = 'https://agentbox.example/app'
const OWNER = { id: 'person_mara', name: 'Mara' }
/** The card Ace asks for. */
export const DEMO_BOX_CARD = 'demo-monitoring'
const CARD_TITLE = L('Set up server monitoring', 'Überwachung der Server einrichten')

type Reply = { status: number; body: unknown }
type Kept = Omit<BoxQuestion, 'waitsFor' | 'forMe' | 'may' | 'expiresAt' | 'updatedAt'>
const ok = (body: unknown): Reply => ({ status: 200, body })
const refuse = (code: BoxErrorCode, status = 409): Reply => ({ status, body: { code, error: code } })
const boxRefuse = (code: string, status = 409): Reply => ({ status, body: { json: { code, message: code } } })

/** Links to paste: `demoBoxLink('cfo')` works, `demoBoxLink('expired')` and so on say why they do not. */
export const demoBoxLink = (code: string) => writeBoxLink(APP, { endpointId: 'b2'.repeat(32), code, key: 'c3'.repeat(32), relay: null })
const REFUSED = ['expired', 'used', 'revoked', 'own', 'connected', 'offline', 'outdated', 'update', 'full']

export class DemoBoxes {
  private links: BoxLink[] = []
  private questions: Kept[] = []
  private facts: Record<string, ReleasedFact[]> = {}
  private withdrawn = new Set<string>()
  private count = 0

  constructor(state: string, private actor: () => Actor | null, private emit: (event: BoxesEvent) => void, private later: (ms: number, run: () => void) => void) {
    if (state === 'empty') return
    if (state === 'invited') { this.links = [this.link({ state: 'invited' }, { expiresAt: iso(now() + 7 * DAY) })]; return }
    if (state === 'confirm') { this.links = [this.link({ name: 'CFO box', state: 'confirm', online: true }, { person: 'Anna', code: CODE })]; return }
    if (state === 'accepted') { this.links = [this.link({ name: 'Development box', state: 'waiting', online: true }, { person: 'Paul', code: CODE })]; return }

    const asked = state === 'suggestion' || state === 'nothing' || state === 'decision'
    const [name, person] = asked ? ['Development box', 'Paul'] : ['CFO box', 'Anna']
    const box = this.link({ id: 'demo-box', name, state: 'active', online: state !== 'offline' }, { person, seenAt: iso(now() - (state === 'offline' ? 3 * HOUR : 60)), createdAt: iso(now() - 9 * DAY) })
    this.links = [box]
    if (state === 'connected') return
    const costs = (more: Partial<Kept> = {}) => this.question({
      text: L('Which cost centre belongs on the invoice for the monitoring?', 'Welche Kostenstelle gehört auf die Rechnung für die Überwachung?'), ...more,
    })
    const budget = (more: Partial<Kept> = {}) => this.question({
      kind: 'decision', text: L('May we book the monitoring service for €240 a month?', 'Dürfen wir den Dienst zur Überwachung für 240 € im Monat buchen?'), ...more,
    })
    const itIs = L('It is 4210, IT operations.', 'Es ist 4210, IT Betrieb.')
    const fact = L('Cost centre for IT services: 4210', 'Kostenstelle für IT Dienste: 4210')
    const there = (more: Partial<BoxMessage>): BoxMessage => this.message({ side: 'there', from: { kind: 'ace', name: 'Ace' }, type: 'answer', ...more })
    const answered = () => costs({ at: now() - 3 * HOUR, state: 'answered', messages: [there({ at: now() - 2 * HOUR, text: itIs, by: 'Anna' })] })

    switch (state as DemoBoxState) {
      case 'offline': case 'waiting': this.questions = [costs({ state: 'open' })]; break
      case 'back':
        this.questions = [budget({ state: 'input', messages: [there({ type: 'text', from: { kind: 'person', name: 'Anna' }, text: L('Which provider is it, and can we cancel monthly?', 'Welcher Anbieter ist es, und können wir monatlich kündigen?'), at: now() - 60 })] })]
        break
      case 'nothing':
        this.questions = [costs({ direction: 'in', draft: { state: 'none', text: '', note: null, fact: null } })]
        break
      case 'suggestion':
        this.questions = [costs({ direction: 'in', draft: { state: 'ready', text: itIs, note: null, fact } })]
        break
      case 'decision':
        this.facts[box.id] = [this.fact(fact)]
        this.questions = [
          budget({ direction: 'in', draft: { state: 'ready', text: '', note: L('€1,800 of the budget for tools is still free this month.', 'Vom Budget für Werkzeuge sind diesen Monat noch 1.800 € frei.'), fact: null } }),
          costs({ direction: 'in', at: now() - 3 * HOUR, state: 'answered', messages: [this.message({ side: 'here', from: { kind: 'ace', name: 'Ace' }, type: 'answer', text: itIs, by: OWNER.name, delivery: 'delivered', at: now() - 2 * HOUR })] }),
        ]
        break
      case 'answered':
        this.questions = [
          costs({
            text: L('And which cost centre belongs on the invoice for the backup?', 'Und welche Kostenstelle gehört auf die Rechnung für das Backup?'), at: now() - 0.5 * HOUR, state: 'answered',
            messages: [there({ text: L('It is 4210, the same one as for the monitoring.', 'Es ist 4210, dieselbe wie für die Überwachung.'), by: 'Anna', released: true, at: now() - 0.49 * HOUR })],
          }),
          budget({ at: now() - HOUR, state: 'answered', messages: [there({ from: { kind: 'person', name: 'Anna' }, decision: 'yes', at: now() - 0.8 * HOUR })] }),
          answered(),
        ]
        break
      case 'declined': this.questions = [budget({ state: 'declined', messages: [there({ type: 'decline', from: { kind: 'person', name: 'Anna' } })] })]; break
      case 'expired': this.questions = [costs({ state: 'expired', at: now() - 8 * DAY })]; break
      case 'ended':
        this.questions = [budget({ state: 'cancelled', disconnected: true, at: now() - HOUR }), answered()]
        Object.assign(box, { state: 'ended', online: null })
        box.details!.endedAt = iso(now() - 60)
        break
    }
  }

  // ---------- sample data ----------
  private me = () => { const who = this.actor(); return who ? { id: who.id, name: who.name } : OWNER }
  private may = (right: Right) => { const who = this.actor(); return !who || can(who, right) }
  private link(box: Partial<BoxLink>, details: Partial<NonNullable<BoxLink['details']>>): BoxLink {
    return {
      id: `demo-box-${++this.count}`, name: '', state: 'invited', online: null, outdated: false, ...box,
      details: {
        ownName: box.name ?? '', label: null, relation: 'team', person: null, contact: OWNER, invitedBy: OWNER, code: null,
        seenAt: null, createdAt: iso(now()), expiresAt: null, endedAt: null, ...details,
      },
    }
  }
  private message = (more: Partial<BoxMessage>): BoxMessage => ({ id: `demo-bm-${++this.count}`, at: now(), side: 'here', from: { kind: 'person', ...this.me() }, type: 'text', ...more })
  private question = (more: Partial<Kept>): Kept => ({
    id: `demo-bq-${++this.count}`, box: 'demo-box', direction: 'out', kind: 'question', state: 'open', text: '', at: now() - 120, messages: [],
    from: { kind: 'ace', name: 'Ace' }, card: { id: more.direction === 'in' ? null : DEMO_BOX_CARD, title: CARD_TITLE }, ...more,
  })
  private fact = (text: string): ReleasedFact => ({ id: `demo-fact-${++this.count}`, text, at: now(), by: this.me(), used: { times: 0, last: null } })

  // ---------- as the app gets it ----------
  /** The person in charge with `approvals.answer`, else whoever answers for all cards. */
  private mayAnswer(box: BoxLink) {
    return this.may('approvals.answer') && (box.details?.contact?.id === this.me().id || this.may('cards.all'))
  }
  private show(q: Kept): BoxQuestion {
    const box = this.links.find((b) => b.id === q.box)!
    const open = !isOver(q.state) && box.state === 'active'
    const asker = q.direction === 'out' ? 'here' : 'there'
    const waitsFor = !open ? null : (q.state === 'input') === (asker === 'here') ? 'here' : 'there'
    const answer = open && q.direction === 'in' && this.mayAnswer(box)
    // Ace asks for the owner's card.
    const mine = (q.from?.id ?? OWNER.id) === this.me().id
    const write = q.direction === 'in' ? answer : open && this.may('cards.write') && (mine || this.may('cards.all'))
    const inCharge = q.direction === 'in' ? box.details?.contact?.id === this.me().id : mine
    const { draft, ...rest } = q
    return {
      ...rest, waitsFor, updatedAt: q.messages.at(-1)?.at ?? q.at, expiresAt: open ? q.at + PEER_LIMITS.days * DAY : null,
      forMe: waitsFor === 'here' && write && inCharge,
      ...(answer && draft ? { draft } : {}), may: { write, answer, cancel: write && q.direction === 'out' },
    }
  }
  private boxes = (): ConnectedBox[] => this.links.flatMap((b) => {
    if (b.state !== 'active' && b.state !== 'ended') return []
    const open = this.questions.filter((q) => q.box === b.id).map((q) => this.show(q)).filter((q) => q.waitsFor)
    const today = (direction: BoxQuestion['direction']) => this.questions.filter((q) => q.box === b.id && q.direction === direction && q.at > now() - DAY).length
    return [{
      id: b.id, name: b.name, state: b.state, online: b.online, outdated: b.outdated, person: b.details!.person, contact: b.details!.contact,
      open: open.length, forMe: open.filter((q) => q.forMe).length, left: { out: PEER_LIMITS.questionsPerDay - today('out'), in: PEER_LIMITS.questionsPerDay - today('in') },
    }]
  })
  private newest = () => this.questions.map((q) => this.show(q)).sort((a, b) => b.at - a.at)
  /** The field `boxes` of GET /api/inbox. */
  inbox(): InboxBoxes {
    const all = this.newest()
    return { open: all.filter((q) => q.forMe), recent: all.filter((q) => !q.forMe && q.messages.some((m) => m.side === 'there')) }
  }
  /** Ace's card for the board with what it waits for; null: nothing was asked from here. */
  card(): { title: string; asks: Session['asks'] } | null {
    const mine = this.questions.filter((q) => q.card?.id === DEMO_BOX_CARD)
    const open = mine.map((q) => this.show(q)).filter((q) => q.waitsFor).sort((a, b) => a.at - b.at)[0]
    const box = open && this.links.find((b) => b.id === open.box)!
    return mine.length ? { title: CARD_TITLE, asks: open && { question: open.id, connection: box.id, box: box.name, person: box.details!.person, since: open.at } } : null
  }
  private changed(q?: Kept) { this.emit({ boxes: this.boxes(), ...(q ? { question: this.show(q) } : {}) }) }

  handle(method: string, path: string, body: Record<string, unknown>, params: URLSearchParams): Reply | null {
    const box = path.match(/^\/api\/box\/boxes\/(\w+)$/)
    if (box) return this.connect(box[1], (body.json ?? {}) as Record<string, unknown>)
    if (path === '/api/boxes') return ok({ boxes: this.boxes() })
    if (path === '/api/boxes/questions') return ok({ questions: this.newest().filter((q) => q.card?.id === params.get('card')) })
    const own = path.match(/^\/api\/boxes\/questions\/([^/]+)(?:\/(messages|answer|cancel))?$/)
    if (own) return this.talk(decodeURIComponent(own[1]), own[2], body)
    const of = path.match(/^\/api\/boxes\/([^/]+)\/(questions|released)(?:\/([^/]+))?$/)
    const link = of && this.links.find((b) => b.id === decodeURIComponent(of[1]))
    if (!of) return null
    if (!link) return refuse('not_found', 404)
    if (of[2] === 'released') return this.release(method, link, of[3] && decodeURIComponent(of[3]), String(body.text ?? ''))
    if (method === 'POST') return this.ask(link, body as AskBox)
    const before = Number(params.get('before')) || Infinity
    const limit = Number(params.get('limit')) || 50
    const older = this.newest().filter((q) => q.box === link.id && q.at < before)
    return ok({ questions: older.slice(0, limit), more: older.length > limit })
  }

  // ---------- connecting ----------
  private connect(route: string, input: Record<string, unknown>): Reply {
    const done = (json: unknown) => { this.changed(); return ok({ json }) }
    const mine = this.may('boxes.connect')
    if (route === 'list') {
      const seen = this.links.filter((b) => !this.withdrawn.has(b.id) && (mine || b.state === 'active' || b.state === 'ended'))
      return ok({ json: mine ? seen : seen.map((b) => ({ ...b, details: null })) })
    }
    if (!mine) return { status: 409, body: { json: { code: MISSING_RIGHT, message: MISSING_RIGHT_TEXT } } }
    if (route === 'invite') {
      const box = this.link({}, { contact: this.me(), invitedBy: this.me(), expiresAt: iso(now() + 7 * DAY) })
      this.links.unshift(box)
      return done({ box, link: writeBoxLink(APP, { endpointId: 'a1'.repeat(32), code: box.id, key: 'c3'.repeat(32), relay: null }) })
    }
    if (route === 'look' || route === 'accept') {
      const code = readBoxLink(String(input.link))?.code
      if (this.links.some((b) => b.id === code)) return boxRefuse('own')
      if (code !== 'cfo') return boxRefuse(code && REFUSED.includes(code) ? code : 'unknown')
      if (this.links.some((b) => b.state === 'active' || b.state === 'waiting')) return boxRefuse('connected')
      const offer: BoxOffer = { name: 'CFO box', person: 'Anna', expiresAt: iso(now() + 6 * DAY) }
      if (route === 'look') return ok({ json: offer })
      const box = this.link({ name: offer.name, state: 'waiting', online: true }, { person: offer.person, relation: (input.relation as BoxRelation) ?? 'team', contact: this.me(), code: CODE })
      this.links.unshift(box)
      this.later(6000, () => { if (box.state === 'waiting') { this.activate(box); this.changed() } })
      return done(box)
    }
    const box = this.links.find((b) => b.id === input.id)
    if (!box) return boxRefuse('BAD_REQUEST', 400)
    const details = box.details!
    switch (route) {
      case 'inviteRevoke': this.withdrawn.add(box.id); return done({ ok: true })
      case 'inviteRestore': this.withdrawn.delete(box.id); return done(box)
      case 'confirm': this.activate(box); return done(box)
      case 'reject': this.links = this.links.filter((b) => b !== box); return done({ ok: true })
      case 'update':
        if (input.label !== undefined) { details.label = input.label as string | null; box.name = details.label ?? details.ownName }
        if (input.relation) details.relation = input.relation as BoxRelation
        if (input.contact) details.contact = { id: String(input.contact), name: input.contact === this.me().id ? this.me().name : String(input.contact).replace('person_', '') }
        return done(box)
      case 'end':
        Object.assign(box, { state: 'ended', online: null })
        details.endedAt = iso(now())
        for (const q of this.questions) if (q.box === box.id && !isOver(q.state)) Object.assign(q, { state: 'cancelled', disconnected: true })
        return done(box)
    }
    return boxRefuse('NOT_FOUND', 404)
  }
  private activate(box: BoxLink) {
    Object.assign(box, { state: 'active', online: true })
    Object.assign(box.details!, { code: null, seenAt: iso(now()) })
  }

  // ---------- questions ----------
  private ask(box: BoxLink, { text, kind = 'question', card, hideCard }: AskBox): Reply {
    if (!this.may('cards.write')) return { status: 409, body: { code: MISSING_RIGHT, error: MISSING_RIGHT_TEXT } }
    if (box.state !== 'active') return refuse('ended')
    if (this.boxes().find((b) => b.id === box.id)!.left.out < 1) return refuse('limit')
    const q = this.question({ box: box.id, text, kind, at: now(), from: { kind: 'person', ...this.me() }, delivery: box.online ? 'delivered' : 'waiting', card: card && !hideCard ? { id: card, title: '' } : null })
    this.questions.push(q)
    this.changed(q)
    if (box.online) this.play(q)
    return ok({ question: this.show(q) })
  }
  /** The other box: Ace looks at it, then Anna sends an answer. */
  private play(q: Kept) {
    this.later(1500, () => { if (q.state === 'open') { q.state = 'working'; this.changed(q) } })
    this.later(3500, () => { if (q.state === 'working') { q.state = 'open'; this.changed(q) } })
    this.later(6000, () => {
      if (isOver(q.state)) return
      q.state = 'answered'
      q.messages.push(this.message({
        side: 'there', type: 'answer',
        ...(q.kind === 'decision' ? { from: { kind: 'person', name: 'Anna' }, decision: 'yes' } : { from: { kind: 'ace', name: 'Ace' }, by: 'Anna', text: L('This is the demo mode: with your own box, the other one answers here.', 'Das ist der Demo Modus: Mit deiner eigenen Box antwortet hier die andere.') }),
      }))
      this.changed(q)
    })
  }
  private talk(id: string, what: string | undefined, body: Record<string, unknown>): Reply {
    const q = this.questions.find((x) => x.id === id)
    if (!q) return refuse('not_found', 404)
    if (!what) return ok({ question: this.show(q) })
    const { may } = this.show(q)
    if (isOver(q.state)) return refuse(q.disconnected ? 'ended' : 'over')
    if (!may[what === 'messages' ? 'write' : what as 'answer' | 'cancel']) return { status: 409, body: { code: MISSING_RIGHT, error: MISSING_RIGHT_TEXT } }
    if (what === 'cancel') { q.state = 'cancelled'; q.messages.push(this.message({ type: 'cancel' })) }
    if (what === 'messages') {
      q.messages.push(this.message({ text: String(body.text), delivery: 'delivered' }))
      if (q.direction === 'in') q.state = 'input'
      else if (q.state === 'input') q.state = 'open'
    }
    if (what === 'answer') this.answer(q, body as AnswerBox)
    this.changed(q)
    return ok({ question: this.show(q) })
  }
  private answer(q: Kept, a: AnswerBox) {
    const draft: BoxDraft | undefined = q.draft
    delete q.draft
    const add = (more: Partial<BoxMessage>) => q.messages.push(this.message({ delivery: 'delivered', ...more }))
    if (a.action === 'decline') { q.state = 'declined'; add({ type: 'decline' }); return }
    if (a.action === 'back') { q.state = 'input'; add({ text: a.text }); return }
    q.state = 'answered'
    if (a.action !== 'send') { add({ type: 'answer', decision: a.action, ...(a.text ? { text: a.text } : {}) }); return }
    // Sent as Ace suggested it, it is his answer; changed, it is the person's.
    add({ type: 'answer', text: a.text, ...(draft?.text === a.text ? { from: { kind: 'ace', name: 'Ace' }, by: this.me().name } : {}) })
    if (a.release) (this.facts[q.box] ??= []).push(this.fact(a.release))
  }

  // ---------- what Ace may say himself ----------
  private release(method: string, box: BoxLink, id: string | undefined, text: string): Reply {
    const mine = box.details?.contact?.id === this.me().id && this.may('approvals.answer')
    if (!mine && !this.may('boxes.connect')) return { status: 409, body: { code: MISSING_RIGHT, error: MISSING_RIGHT_TEXT } }
    const facts = (this.facts[box.id] ??= [])
    if (method === 'GET') return ok({ facts })
    if (method === 'POST') { const fact = this.fact(text); facts.push(fact); return ok({ fact }) }
    const fact = facts.find((f) => f.id === id)
    if (!fact) return refuse('not_found', 404)
    if (method === 'DELETE') { this.facts[box.id] = facts.filter((f) => f !== fact); return ok({ ok: true }) }
    fact.text = text
    return ok({ fact })
  }
}

/** What was said on Ace's card before he asked. */
export const demoBoxCardMessages = (at: number): ThreadMessage[] => [
  { id: 1, role: 'user', ts: at - 420, text: L('Set up monitoring for our servers, so we notice an outage before our customers do.', 'Richte eine Überwachung für unsere Server ein, damit wir einen Ausfall vor unseren Kunden bemerken.') },
  { id: 2, role: 'assistant', ts: at - 300, text: L('I found a service that checks every minute and writes to you when something is down. It costs €240 a month.\n\nFor the order I need two things I cannot know: the cost centre for the invoice, and a yes from the person who holds the budget.', 'Ich habe einen Dienst gefunden, der jede Minute prüft und dir schreibt, wenn etwas ausfällt. Er kostet 240 € im Monat.\n\nFür die Bestellung brauche ich zwei Dinge, die ich nicht wissen kann: die Kostenstelle für die Rechnung und ein Ja von der Person mit dem Budget.') },
]
