// The app's sample backend, filled with what the person set up in the prototype instead of made-up chats.
import { DEFAULT_PROJECT, type Automation, type Device, type Places, type Session, type ThreadMessage } from '@shared/types'
import { DemoBackend, reply } from '@/lib/demo'
import { proto, type ProtoState, type StepId } from './state'
import { allSteps, ROLE, roleLabel, roleOf, STEP, taskOf } from './steps'
import { result } from './widgets'

const now = () => Math.floor(Date.now() / 1000)
const card = (id: string, title: string, p: Partial<Session>): Session => ({
  id, title, source: 'kanban', system: false, column: 'new', autoColumn: 'new', override: false, running: false, activity: '', initialPrompt: title,
  createdAt: now(), updatedAt: now(), messageCount: 1, test: false, pending: [], agents: [], agentNote: '', project: DEFAULT_PROJECT, ...p,
})
/** The parts of the sample backend that a new box fills differently. */
type Inside = { settings: { systemBot: { enabled: boolean } }; places: Places; list: unknown[]; devices: Device[] }
const inside = (x: unknown) => x as Inside

export class ProtoBackend extends DemoBackend {
  private stop: () => void = () => {}
  private last: ProtoState
  private sample: boolean

  constructor(opts: ConstructorParameters<typeof DemoBackend>[0]) {
    const s = proto!.get()
    super({ ...opts, quick: s.sample, bot: s.sample })
    this.last = s
    this.sample = s.sample
    if (!s.sample) this.empty()
    this.sync(s, true)
    this.stop = proto!.sub(() => this.sync(proto!.get()))
  }

  close() { this.stop(); super.close() }

  /** A new box: nothing on the board, one project, Ace switched on, this device. */
  private empty() {
    this.data = { sessions: new Map(), messages: new Map(), open: [], items: [], agents: [], timelines: new Map() }
    // The board's project works on the same map of cards.
    const places = this.places as unknown as { host: { sessions: Map<string, Session> }; places: Places }
    places.host.sessions = this.data.sessions
    places.places = { ...places.places, projects: [{ id: DEFAULT_PROJECT, name: 'Default', color: null, folder: null }], labels: [], profiles: [] }
    inside(this.bot).settings.systemBot.enabled = true
    const agents = inside(this.agents)
    agents.list = agents.list.slice(0, 2).map((a) => ({ ...(a as object), sessions: 0, lastActive: null }))
    inside(this.devices).devices = inside(this.devices).devices.slice(0, 1).map((d) => ({ ...d, createdAt: Date.now() }))
    this.automations = []
    this.memory = { user: [], notes: [] }
  }

  private put(s: Session, messages: ThreadMessage[]) {
    this.data.sessions.set(s.id, s)
    this.data.messages.set(s.id, messages)
    this.emit('session', s)
  }

  /** The prototype's state changed (a step finished, removed, changed): the board, projects and settings follow. */
  private sync(s: ProtoState, start = false) {
    const was = this.last
    this.last = s
    if (!start && s.open === was.open && s.data === was.data && s.first === was.first && s.stage === was.stage && s.role === was.role && s.user === was.user) return
    if (s.stage === 'app' || s.stage === 'saas') this.cards(s)
    if (!this.sample) {
      if (start || s.data.routines !== was.data.routines) this.automations = this.routines(s)
      const role = s.role ? `Works in ${roleLabel(s.role).toLowerCase()}.` : ''
      const name = s.user.name ? `Is called ${s.user.name}.` : ''
      if (start || s.data !== was.data || s.role !== was.role) this.memory = { user: [name, role, s.data.you?.text ?? ''].filter(Boolean), notes: s.data.code?.repos.length ? [`Projects are in ~/projects: ${s.data.code.repos.join(', ')}.`] : [] }
      const devices = inside(this.devices)
      devices.devices = [...devices.devices.filter((d) => d.id !== 'proto-phone'), ...(s.open.phone === 'done' && s.data.phone ? [{ ...devices.devices[0], id: 'proto-phone', name: `${s.data.phone.name} · Agentbox app` }] : [])]
    }
    if (start || s.data.code !== was.data.code || s.open.code !== was.open.code) this.projects(s)
  }

  private cards(s: ProtoState) {
    const T = now()
    const steps = allSteps(s.role)
    const had = this.carded(s)
    const cardOf = (id: StepId) => `setup-${id}`
    steps.forEach((id, i) => {
      const cur = this.data.sessions.get(cardOf(id))
      const state = s.open[id]
      if (state === 'hidden') { if (cur && !cur.archivedAt) { this.update(cur.id, { archivedAt: T }, false); this.emit('board-archive', { count: 0 }) } return }
      if (state === 'done') {
        if (cur) { if (cur.column !== 'done' || cur.archivedAt) this.update(cur.id, { column: 'done', autoColumn: 'done', archivedAt: undefined }) }
        else if (had.includes(id)) this.put(card(cardOf(id), STEP[id].title, { column: 'done', autoColumn: 'done', updatedAt: T - 60 - i }), [])
        return
      }
      if (cur) { if (cur.column === 'done' || cur.archivedAt) this.update(cur.id, { column: 'new', autoColumn: 'new', archivedAt: undefined }); return }
      this.put(card(cardOf(id), STEP[id].title, { updatedAt: T - 100 - i, createdAt: T - 100 - i }), [])
    })
    if (!this.sample && !this.data.sessions.has('proto-setup')) {
      const done = steps.filter((id) => s.open[id] === 'done')
      if (done.length) this.put(card('proto-setup', 'Setting up with Ace', { column: 'done', autoColumn: 'done', updatedAt: T - 200, initialPrompt: 'Set up my Agentbox with me.' }), [
        { id: 1, role: 'user', ts: T - 400, text: 'Set up my Agentbox with me.' },
        { id: 2, role: 'assistant', ts: T - 200, text: `This is what we set up together:\n\n${done.map((id) => `- **${STEP[id].short}**: ${result(id, s.data, roleOf(s), s.user.name)}`).join('\n')}\n\nYou can change all of it in Settings.` },
      ] as ThreadMessage[])
    }
    this.first(s)
    const open = steps.filter((id) => s.open[id] !== 'done' && s.open[id] !== 'hidden')
    const all = [...new Set([...had, ...open])]
    // Later, so a change never runs inside another one.
    if (all.length !== had.length) this.later(0, () => proto!.set({ carded: all } as Partial<ProtoState>))
  }
  private carded(s: ProtoState) { return (s as ProtoState & { carded?: StepId[] }).carded ?? [] }

  /** The first task: starts right away, or waits in New until Ace has an AI account. */
  private first(s: ProtoState) {
    const f = s.first
    if (!f) return
    const id = `first-${f.at}`
    const ai = s.open.ai === 'done'
    const cur = this.data.sessions.get(id)
    const at = Math.floor(f.at / 1000)
    const user = { id: 1, role: 'user', ts: at, text: f.prompt } as ThreadMessage
    const info = taskOf(f.title, s)
    if (!cur && f.doneAt) {
      this.put(card(id, f.title, { column: 'waiting', autoColumn: 'waiting', initialPrompt: f.prompt, messageCount: 2, activity: '💬 Done', updatedAt: Math.floor(f.doneAt / 1000), createdAt: at }), [user, { id: 2, role: 'assistant', ts: Math.floor(f.doneAt / 1000), text: info?.reply ?? GENERIC }] as ThreadMessage[])
      return
    }
    if (!cur) this.put(card(id, f.title, { initialPrompt: f.prompt, activity: ai ? '' : 'Waits for your Claude account' }), [user])
    if (ai && !this.data.sessions.get(id)!.running && !f.doneAt && !this.started.has(id)) {
      this.started.add(id)
      this.later(cur ? 600 : 1200, () => this.work(id, info?.steps ?? ['Reading your task …', 'Making a plan …'], info?.reply ?? GENERIC, () => proto!.set((x) => ({ first: x.first && { ...x.first, doneAt: Date.now() } }))))
    }
  }
  private started = new Set<string>()

  /** What Ace does right now on the card, then the answer word by word. */
  private work(id: string, steps: string[], text: string, done?: () => void) {
    const show = (i: number) => {
      if (i < steps.length) {
        this.update(id, { running: true, column: 'doing', autoColumn: 'doing', override: false, draft: false, activity: steps[i] })
        this.later(2000, () => { if (this.data.sessions.get(id)?.running) show(i + 1) })
        return
      }
      super.play(id, { text, updates: [] })
      if (done) this.later(1000 + text.split(/(?<=\s)/).length * 45, done)
    }
    show(0)
  }

  protected play(id: string, as?: { text: string; updates: unknown[] }) {
    if (as) { super.play(id, as); return }
    const s = proto!.get()
    if (s.open.ai !== 'done') { this.work(id, ['Looking for an AI account …'], 'I cannot answer yet, because no Claude account is connected. You find it on the board under **New**, or in Settings under **AI account**. It takes about a minute.'); return }
    const said = this.data.messages.get(id)?.filter((m) => m.role === 'user').at(-1)?.text ?? ''
    this.work(id, ['Reading …', 'Working on it …'], /^(yes|yep|ok|okay|sure|please|do it|go|merge|great)\b/i.test(said) ? 'Done. I put the result on this card, and you find it in your inbox too.\n\nAnything else?' : GENERIC)
  }

  private routines(s: ProtoState): Automation[] {
    if (s.open.routines !== 'done') return []
    return ROLE[roleOf(s)].routines.filter((r) => s.data.routines?.ids.includes(r.id)).map((r) => {
      const [h, m] = (s.data.routines?.times[r.id] ?? r.time).split(':').map(Number)
      const next = new Date(); next.setDate(next.getDate() + 1); next.setHours(h, m, 0, 0)
      return { id: r.id, name: r.name, active: true, schedule: [m, h, ...r.cron.split(' ').slice(2)].join(' '), prompt: r.what, lastStatus: null, lastError: null, nextRunAt: next.toISOString() }
    })
  }

  private projects(s: ProtoState) {
    const places = inside(this.places)
    const mine = places.places.projects.filter((p) => !p.id.startsWith('proto-'))
    const repos = s.open.code === 'done' ? (s.data.code?.repos ?? []) : []
    places.places = { ...places.places, projects: [...mine, ...repos.map((r) => ({ id: `proto-${r}`, name: r, color: null, folder: `~/projects/${r}` }))] }
    this.emit('places', places.places)
  }

  async fetch(path: string, init: { method?: string; json?: unknown } = {}) {
    const p = path.split('?')[0]
    if (p === '/api/box/ai') return reply(200, { json: { connected: proto!.get().open.ai === 'done' } })
    if (p === '/api/kanban/active') return reply(200, { active: { running: [], blocked: [] } })
    if (p === '/api/kanban/stats') return reply(200, { stats: { running: 0, blocked: 0, todo: 0, triage: 0, done: 0 } })
    if (p === '/api/kanban/routines') return reply(200, { routines: this.automations.filter((a) => a.active).map((a) => ({ id: a.id, purpose: a.name, schedule: a.schedule, lastStatus: a.lastStatus, nextRunAt: a.nextRunAt })) })
    if (!this.sample) {
      if (p === '/api/artifacts') return reply(200, { items: [], nextCursor: null, counts: { all: 0 }, index: { state: 'ready', scanned: 0, total: 0 } })
      if (p === '/api/usage' && (init.method ?? 'GET') === 'GET') return reply(200, this.usage())
    }
    return super.fetch(path, init)
  }

  private usage() {
    const f = proto!.get().first
    const sum = f?.doneAt ? { costUsd: 0.42, tokens: 210_000 } : { costUsd: 0, tokens: 0 }
    const all = { ...sum, included: 0, unpriced: 0 }
    return {
      days: 30, ace: 'default-ace', total: all, month: { usd: sum.costUsd, since: new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime(), limit: 25 },
      groups: f?.doneAt ? [{ kind: 'chat', ...all }] : [],
      top: f?.doneAt ? [{ id: `first-${f.at}`, title: f.title, kind: 'chat', ...all }] : [],
    }
  }
}

const GENERIC = 'I took your task. This is a prototype, so there is no real AI behind me here and I only show you how it looks:\n\n- While I work, the card is in **Doing** and tells you what I do\n- When I am done or need you, it moves to **Waiting** and into your inbox\n- You can write to me here at any time\n\nIn your real Agentbox the result of your task stands here.'
