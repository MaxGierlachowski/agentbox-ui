// The demo's box setup (/demo?backend=…): what agentbox answers for the chat with Ace and its widgets, kept in memory.
// ?setup=chat is a new box, ?setup=hiccup one where Ace's first answer and the first routine fail once, ?setup=key one where Ace needs an API key, ?setup=1 one with a few open parts, without it everything is set up.
import type { AiStatus, BoxDevice, BoxStep, CatalogHit, Cli, GuideItem, KeyHost, LoginFlow, Onboarding, Run, Selection, SetupArea, SetupId, SkillTarget, SkillsTable, Ssh, Workflow } from './box-api'
import { DemoFinder } from './demo-finder'
import { DEMO_PROGRAMS, DemoPrograms } from './demo-programs'
import type { WriteRequest } from './write-requests'
import { lang } from './i18n'
import type { PrivateConnection, PrivateConnections } from './private-connections'
import type { Role } from './setup-roles'

const L = (en: string, de: string) => (lang === 'de' ? de : en)
const NOBODY = { name: '', roles: [] as string[], about: '', language: '', timezone: '' }
const MARA = () => ({ name: 'Mara', roles: ['developer'], about: L('I run a small web agency.', 'Ich leite eine kleine Webagentur.'), language: L('English', 'German'), timezone: 'Europe/Vienna' })
const MODELS = ['claude-opus-5-6', 'claude-sonnet-5-6', 'claude-haiku-5-5', 'claude-opus-5-5']
const CODE_ROLES = ['developer', 'custom']

const hit = (id: string, name: string, summary = '', needsAuth = false): CatalogHit => ({ id, kind: id.split('.')[0] as CatalogHit['kind'], name, summary, needsAuth, reason: null, installed: false })
const app = (id: string, name: string) => hit(`mcp.${id}`, name, '', true)
const GOOGLE = [app('gmail', 'Gmail'), app('google-calendar', 'Google Calendar')]
const POSTGRES = app('postgres', 'Postgres')
const BASE = () => [{ ...hit('skill.web-research', L('Web research', 'Recherche im Web')), reason: 'Part of every box' }]

/** What the catalog suggests per kind of work: its services, skills and routines. */
const WORK: Record<Role, () => { items: CatalogHit[]; routines: [name: string, prompt: string, repeat: Workflow['repeat'], time: string, day?: number][] }> = {
  developer: () => ({
    items: [
      hit('skill.code-review', 'Code Review', L('Reads every change like a careful colleague.', 'Liest jede Änderung wie eine sorgfältige Kollegin.')),
      hit('skill.test-first', L('Tests first', 'Tests zuerst'), L('Writes a test before it changes something.', 'Schreibt einen Test, bevor etwas geändert wird.')),
      hit('skill.release-notes', 'Release Notes', L('Turns merged changes into notes people understand.', 'Macht aus Änderungen verständliche Neuigkeiten.')),
      app('linear', 'Linear'),
    ],
    routines: [
      [L('Open pull requests', 'Offene Pull Requests'), L('Shows what waits for your review.', 'Zeigt, was auf deine Prüfung wartet.'), 'weekdays', '08:30'],
      [L('Outdated packages', 'Veraltete Pakete'), L('Looks for updates and security notes in your projects.', 'Sucht Updates und Sicherheitshinweise in deinen Projekten.'), 'weekly', '09:00'],
    ],
  }),
  finance: () => ({
    items: [
      hit('skill.spreadsheets', L('Spreadsheets', 'Tabellen'), L('Builds and checks tables with formulas.', 'Baut und prüft Tabellen mit Formeln.')),
      hit('skill.invoices', L('Invoices', 'Rechnungen'), L('Reads invoices and finds what looks odd.', 'Liest Rechnungen und findet Auffälliges.')),
      ...GOOGLE, app('stripe', 'Stripe'),
    ],
    routines: [[L('Invoices that are due', 'Fällige Rechnungen'), L('Lists what has to be paid this week.', 'Listet, was diese Woche zu zahlen ist.'), 'weekly', '08:00']],
  }),
  'founder-ops': () => ({
    items: [
      hit('skill.competitors', L('Competitor research', 'Wettbewerber'), L('Compares offers and prices with sources.', 'Vergleicht Angebote und Preise mit Quellen.')),
      hit('skill.meeting-prep', L('Meeting preparation', 'Termine vorbereiten'), L('Collects what you need to know before a meeting.', 'Sammelt, was du vor einem Termin wissen musst.')),
      ...GOOGLE, app('notion', 'Notion'), app('slack', 'Slack'),
    ],
    routines: [
      [L('Morning overview', 'Morgenüberblick'), L('Mails, meetings and what is new, on one page.', 'Mails, Termine und Neues auf einer Seite.'), 'weekdays', '07:30'],
      [L('Week in review', 'Wochenrückblick'), L('What got done and what is open.', 'Was fertig wurde und was offen ist.'), 'weekly', '16:00', 5],
    ],
  }),
  support: () => ({
    items: [
      hit('skill.friendly-replies', L('Friendly replies', 'Freundliche Antworten'), L('Writes clear and short answers.', 'Schreibt klare und kurze Antworten.')),
      hit('skill.help-articles', L('Help articles', 'Hilfeartikel'), L('Turns a repeated question into an article.', 'Macht aus einer häufigen Frage einen Artikel.')),
      ...GOOGLE, app('slack', 'Slack'), app('intercom', 'Intercom'),
    ],
    routines: [[L('Unanswered questions', 'Unbeantwortete Fragen'), L('Collects who still waits for an answer.', 'Sammelt, wer noch auf eine Antwort wartet.'), 'daily', '09:00']],
  }),
  'designer-marketer': () => ({
    items: [
      hit('skill.content-plan', L('Content plan', 'Redaktionsplan'), L('Plans posts with topic, text and picture.', 'Plant Beiträge mit Thema, Text und Bild.')),
      hit('skill.brand-voice', L('Brand voice', 'Markenstimme'), L('Keeps every text sounding like you.', 'Lässt jeden Text nach dir klingen.')),
      ...GOOGLE, app('notion', 'Notion'), app('canva', 'Canva'),
    ],
    routines: [[L('Ideas for posts', 'Ideen für Beiträge'), L('Three ideas from what is new in your field.', 'Drei Ideen aus den Neuigkeiten deiner Branche.'), 'weekly', '09:00']],
  }),
  personal: () => ({
    items: [
      hit('skill.trip-planning', L('Trip planning', 'Reisen planen'), L('Plans trips with times, places and costs.', 'Plant Reisen mit Zeiten, Orten und Kosten.')),
      hit('skill.recipes', L('Recipes', 'Rezepte'), L('Plans meals and writes the shopping list.', 'Plant Mahlzeiten und schreibt die Einkaufsliste.')),
      ...GOOGLE, app('todoist', 'Todoist'),
    ],
    routines: [[L('What is on today', 'Was heute ansteht'), L('Meetings, weather and your list for the day.', 'Termine, Wetter und deine Liste für den Tag.'), 'daily', '07:30']],
  }),
}
const workOf = (roles: string[]) => roles.flatMap((r) => (r in WORK ? [WORK[r as Role]()] : []))

const REPOS = () => [
  { fullName: 'mara/webshop', description: L('Shop with checkout', 'Shop mit Kasse'), pushedAt: '2026-12-20T10:00:00Z', private: true },
  { fullName: 'mara/website', description: L('Our own website', 'Unsere eigene Website'), pushedAt: '2026-12-11T10:00:00Z', private: false },
  { fullName: 'mara/notes', description: null, pushedAt: '2026-10-02T10:00:00Z', private: true },
  { fullName: 'mara/api', description: L('Orders and customers', 'Bestellungen und Kunden'), pushedAt: '2026-09-20T10:00:00Z', private: true },
  { fullName: 'mara/server', description: null, pushedAt: '2026-09-02T10:00:00Z', private: true },
  { fullName: 'mara/reports', description: L('Numbers of the month', 'Zahlen des Monats'), pushedAt: '2026-08-12T10:00:00Z', private: true },
]
/** What the box finds in a repository, and the skills it suggests for that. */
const FOUND: Record<string, Pick<SkillTarget, 'kind' | 'tech' | 'suggested'>> = {
  webshop: { kind: 'web', tech: ['Next.js', 'Stripe'], suggested: ['skill.code-review', 'skill.test-first', 'skill.frontend'] },
  website: { kind: 'web', tech: ['Astro'], suggested: ['skill.frontend', 'skill.accessibility'] },
  notes: { kind: 'docs', tech: ['Markdown'], suggested: ['skill.release-notes'] },
  api: { kind: 'api', tech: ['Go', 'Docker'], suggested: ['skill.code-review', 'skill.test-first'] },
  server: { kind: 'infra', tech: ['Docker', 'Terraform'], suggested: ['skill.docker'] },
  reports: { kind: 'data', tech: ['Python'], suggested: ['skill.spreadsheets', 'skill.test-first'] },
}
const REPO_SKILLS = () => [
  hit('skill.frontend', 'Frontend Design', L('Builds pages that look finished.', 'Baut Seiten, die fertig aussehen.')),
  hit('skill.accessibility', L('Accessibility', 'Barrierefreiheit'), L('Checks pages for keyboard and screen reader.', 'Prüft Seiten für Tastatur und Screenreader.')),
  hit('skill.docker', 'Docker', L('Builds and checks container images.', 'Baut und prüft Container Images.')),
]
const phone = (id: string): BoxDevice => ({ id, name: 'iPhone', createdAt: new Date().toISOString(), lastSeenAt: new Date().toISOString() })
const none = (): Selection => ({ skills: [], mcps: [], clis: [] })
const LISTS = { skill: 'skills', mcp: 'mcps', cli: 'clis' } as const
const CLONE_MS = 1500
const listOf = (id: string) => LISTS[id.split('.')[0] as keyof typeof LISTS]

type Flow = LoginFlow & { doneAt?: number; finish: () => void }
type Reply = { status: number; body: unknown }

/** /demo?setup=writes: an agent waits for a yes. */
const WRITES = (): WriteRequest[] => [
  { id: 'write-1', connector: 'mcp.google-calendar', name: 'Google Calendar', target: 'ace', tool: 'create_event', askedAt: new Date().toISOString(), args: { summary: L('Launch review', 'Besprechung zum Start'), start: '2026-12-29T10:00', attendees: ['jonas@example.com', 'lea@example.com'] } },
]

export class DemoBox {
  private onboarding: Onboarding
  private ai: AiStatus
  private readyAt = 0
  private privateConnections = true
  private trustedConnections: string[] = []
  private knowsTrust = true
  private flows = new Map<string, Flow>()
  private clis: Cli[]
  private ssh: Ssh = { publicKey: null, registered: { 'github.com': false, 'gitlab.com': false, 'bitbucket.org': false } }
  private cloned: { path: string; fullName: string; host: string }[] = []
  private identity = { name: 'Mara', email: 'mara@example.com' }
  private locked = false
  /** Repositories and skills arrive one after the other, each after `each` ms. */
  private runs = new Map<string, { names: string[]; startedAt: number; each: number }>()
  private skillsOf = new Map<string, string[]>()
  private installed = none()
  private connected: string[] = []
  private install: { id: string; ids: string[]; startedAt: number } | null = null
  private refuses = false
  private silent = false
  private routines = new Map<string, Workflow>()
  private devices: BoxDevice[] = []
  private pairedAt = 0
  private guide: GuideItem[] = []
  private answerAt = 0
  private count = 0
  private writes: WriteRequest[] = []
  private finder = new DemoFinder({
    installed: () => this.toolkit().installed, connected: () => this.connected, items: () => this.catalog(),
    install: (ids) => this.startInstall(ids), signOut: (id) => { this.connected = this.connected.filter((x) => x !== id) },
  })
  private programs = new DemoPrograms({
    installed: () => this.toolkit().installed.clis, git: () => this.clis, flow: (...args) => this.flow(...args),
    change: (id, patch) => { Object.assign(this.flows.get(id)!, patch); return this.readFlow(id)! },
  })

  /** `programs`: `old` is a box from before ADR 0030 (only npm, no setup, no terminal). */
  constructor(setup?: string, programs?: string) {
    this.programs.old = programs === 'old'
    this.refuses = this.silent = setup === 'hiccup'
    const fresh = setup === 'chat' || setup === 'key' || setup === 'hiccup'
    // 'notrust': a box from before trusted connections, which sends no `trusted`.
    const all = setup === undefined || setup === 'writes' || setup === 'notrust'
    this.knowsTrust = setup !== 'notrust'
    if (setup === 'writes') this.writes = WRITES()
    this.onboarding = {
      ...(fresh ? NOBODY : MARA()), later: [], dismissed: [], selection: none(), introSeen: !fresh, finishedAt: fresh ? null : '2026-12-01T09:00:00Z',
      suggestedSites: ['https://www.linkedin.com/'],
      completed: fresh ? [] : ['ai', 'role', 'toolkit', 'soul', ...(all ? ['repos', 'accounts', 'browser'] as BoxStep[] : [])],
    }
    this.ai = {
      accounts: [], apiKeys: (['anthropic', 'openai', 'openrouter'] as const).map((provider) => ({ provider, set: false, last4: null })),
      hermes: { source: 'none', provider: null, model: null, ready: false, message: null }, models: { anthropic: MODELS, openai: ['gpt-5.2'], openrouter: ['anthropic/claude-opus-5'] }, planForAce: setup === 'key' ? 'settings' : 'shared',
    }
    this.clis = (['gh', 'glab'] as const).map((id) => ({ id, installed: true, authed: false, user: null, host: id === 'gh' ? 'github.com' : 'gitlab.com', flow: null }))
    if (fresh) return
    this.claude()
    this.installed = { ...none(), skills: ['skill.code-review', 'skill.web-research'] }
    const [name, prompt, repeat, time] = WORK.developer().routines[0]
    this.routines.set(name, { name, prompt, repeat, time, days: [], active: true })
    if (!all) return
    this.signedIn('gh')
    this.cloned = [this.clone('github.com', 'mara/webshop')]
    this.installed.mcps = ['mcp.linear']
    this.installed.clis = ['cli.gh', 'cli.jq', 'cli.infisical']
    this.connected = ['mcp.linear']
    this.devices = [phone('d1')]
  }

  private claude() {
    this.ai.accounts = [{ slug: 'claude', label: 'Claude', status: 'ready', email: 'mara@example.com', message: null, isDefault: true }]
    this.ai.hermes = { source: 'claude-account', provider: 'anthropic', model: MODELS[0], ready: true, message: null }
  }
  private noAi() { this.ai.hermes = { source: 'none', provider: null, model: null, ready: false, message: null } }
  private signedIn(id: Cli['id']) {
    const cli = this.clis.find((c) => c.id === id)!
    Object.assign(cli, { authed: true, user: 'mara', flow: null })
    this.ssh = { publicKey: 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIDemoDemoDemo agentbox', registered: { ...this.ssh.registered, [cli.host]: true } }
  }
  private clone = (host: string, fullName: string) => ({ path: `/home/agentbox/work/${host}/${fullName}`, host, fullName })
  private flow(url: string, patch: Partial<Flow>, finish: () => void): LoginFlow {
    const flowId = `flow-${++this.count}`
    this.flows.set(flowId, { flowId, url, code: null, needsPaste: false, state: 'waiting', message: null, user: null, finish, ...patch })
    return this.readFlow(flowId)!
  }
  /** What the coding agents bring along from each Claude account. */
  private connections(): PrivateConnections {
    const found: PrivateConnection[] = [{ name: 'Gmail', state: 'connected' }, { name: 'Notion', state: 'connected' }, { name: 'Linear', state: 'needs-login' }]
    return { enabled: this.privateConnections, accounts: this.ai.accounts.map(({ slug }) => ({ slug, connections: this.privateConnections ? found : [] })), ...(this.knowsTrust ? { trusted: this.trustedConnections } : {}) }
  }

  private readFlow(id: string): LoginFlow | null {
    const f = this.flows.get(id)
    if (!f) return null
    if (f.state === 'waiting' && f.doneAt && Date.now() > f.doneAt) { f.state = 'done'; f.finish() }
    const { doneAt: _, finish: __, ...flow } = f
    return flow
  }
  private startInstall(ids: string[]) {
    this.install = { id: `install-${++this.count}`, ids, startedAt: Date.now() }
    this.runs.set(this.install.id, { names: ids, startedAt: Date.now(), each: 700 })
    return { id: this.install.id }
  }
  /** Installs what is due: one item every 0.7 s. */
  private toolkit() {
    if (this.install) {
      const { id, ids, startedAt } = this.install
      const done = Math.min(ids.length, Math.floor((Date.now() - startedAt) / 700))
      for (const x of ids.slice(0, done)) this.installed[listOf(x)] = [...new Set([...this.installed[listOf(x)], x])]
      if (done === ids.length) this.install = null
      else return { selection: this.onboarding.selection, installed: this.installed, connected: this.connected, issues: [], run: { id, done, total: ids.length, current: null } }
    }
    return { selection: this.onboarding.selection, installed: this.installed, connected: this.connected, issues: [], run: null }
  }
  private areas(): SetupArea[] {
    const o = this.onboarding
    const items = workOf(Object.keys(WORK)).flatMap((w) => w.items)
    const nameOf = (id: string) => items.find((i) => i.id === id)?.name ?? BASE().find((i) => i.id === id)?.name ?? id
    const { installed } = this.toolkit()
    this.pair()
    const signedIn = this.clis.filter((c) => c.authed).map((c) => `${c.id === 'gh' ? 'GitHub' : 'GitLab'} @${c.user}`)
    if (this.ssh.registered['bitbucket.org']) signedIn.push('Bitbucket')
    const names: Record<SetupId, string[]> = {
      ai: this.ai.hermes.model ? [this.ai.hermes.model] : [], you: o.name ? [o.name] : [], repos: [...signedIn, ...this.cloned.map((r) => r.fullName)],
      accounts: this.connected.map(nameOf), toolkit: installed.skills.map(nameOf), soul: [], routines: [...this.routines.keys()], browser: [], devices: this.devices.map((d) => d.name),
    }
    const saved = (step: BoxStep) => o.completed.includes(step)
    const done: Record<SetupId, boolean> = {
      ai: this.ai.hermes.ready, you: saved('role'), repos: !!names.repos.length, accounts: !!names.accounts.length, toolkit: !!installed.skills.length || saved('toolkit'),
      soul: saved('soul'), routines: !!this.routines.size, browser: saved('browser'), devices: !!this.devices.length,
    }
    return (Object.keys(done) as SetupId[]).map((id) => ({
      id, done: done[id], names: names[id], later: !done[id] && o.later.includes(id),
      card: !done[id] && !o.dismissed.includes(id) && (id !== 'repos' || !o.roles.length || o.roles.some((r) => CODE_ROLES.includes(r))),
    }))
  }
  private catalog() {
    const items = [...BASE(), ...workOf(Object.keys(WORK)).flatMap((w) => w.items), POSTGRES, ...DEMO_PROGRAMS()]
    return items.filter((item, i) => items.findIndex((x) => x.id === item.id) === i)
  }
  private skillTable(): SkillsTable {
    const work = workOf(this.onboarding.roles).flatMap((w) => w.items).filter((i) => i.kind === 'skill')
    const known = [...BASE(), ...work, ...(this.cloned.length ? REPO_SKILLS() : []), ...workOf(Object.keys(WORK)).flatMap((w) => w.items).filter((i) => i.kind === 'skill' && this.cloned.length)]
    const skills = known.filter((s, i) => known.findIndex((x) => x.id === s.id) === i)
    const runs = [...this.runs.values()]
    const arriving = (name: string) => runs.some((r) => { const i = r.names.indexOf(name); return i >= 0 && Date.now() < r.startedAt + (i + 1.5) * r.each })
    const target = (id: string, name: string, found?: Pick<SkillTarget, 'kind' | 'tech' | 'suggested'>, reading = false): SkillTarget => ({
      id, name, reading, kind: null, tech: [], suggested: [], ...(reading ? {} : found), selected: this.skillsOf.get(id) ?? this.installed.skills, saved: this.skillsOf.has(id),
    })
    return {
      skills: [
        ...skills.map((s) => ({ ...s, installed: this.installed.skills.includes(s.id), trust: s.id === 'skill.docker' ? 'community' as const : 'verified' as const, publisher: null, installs: null, blocked: null })),
        ...this.finder.installedSkills().filter((s) => !skills.some((x) => x.id === s.id)),
      ],
      targets: [
        target('ace', 'Ace', { kind: null, tech: [], suggested: [...BASE(), ...work].map((s) => s.id) }),
        ...this.cloned.map((r) => target(r.path, r.fullName, FOUND[r.fullName.split('/').pop()!], arriving(r.fullName))),
      ],
    }
  }
  private pair() {
    if (this.pairedAt && Date.now() > this.pairedAt) { this.pairedAt = 0; this.devices.push(phone(`d${++this.count}`)) }
  }
  private talk() {
    if (this.answerAt && Date.now() > this.answerAt) {
      this.answerAt = 0
      // A message about a limit shows what an answer that failed looks like.
      const last = this.guide.findLast((i) => i.kind === 'user')
      if (last?.kind === 'user' && /limit/i.test(last.text)) this.guide.push({ id: `g${++this.count}`, kind: 'error', text: L('Your AI plan reached its limit. Wait until it resets, or switch the model.', 'Dein KI Tarif hat sein Limit erreicht. Warte, bis es zurückgesetzt wird, oder wechsle das Modell.') })
      else this.guide.push({ id: `g${++this.count}`, kind: 'assistant', text: L('In the demo I only know a few answers. With your own Agentbox I answer right here.', 'In der Demo kenne ich nur wenige Antworten. Mit deiner eigenen Agentbox antworte ich dir genau hier.') })
    }
    return { items: [...this.guide], busy: !!this.answerAt, restarting: false }
  }

  /** `params`: the query, whose `data` holds a read's input. */
  handle(path: string, body: Record<string, unknown> | null, params: URLSearchParams): Reply | null {
    const input = ((body?.json ?? JSON.parse(params.get('data') ?? '{}').json) || {}) as Record<string, unknown>
    const json = (answer: unknown): Reply => ({ status: 200, body: { json: answer } })
    const bad = (message: string): Reply => ({ status: 400, body: { json: { code: 'BAD_REQUEST', message } } })
    const ok = () => json({ ok: true })
    const o = this.onboarding
    const route = path.replace('/api/box/', '')
    const found = this.finder.handle(route, input) ?? this.programs.handle(route, input)
    if (found === 'missing') return { status: 404, body: { json: { code: 'NOT_FOUND', message: 'Not found' } } }
    if (found) return typeof found === 'string' ? bad(found) : json(found.json)
    switch (path.replace('/api/box/', '')) {
      case 'setup': return json(this.areas())
      case 'setup/dismiss': o.dismissed = [...o.dismissed, input.id as SetupId]; return ok()
      case 'onboarding/get': return json(o)
      case 'onboarding/save': {
        const { completed = [], later = [], ...rest } = input as Partial<Onboarding>
        this.onboarding = { ...o, ...rest, completed: [...new Set([...o.completed, ...completed])], later: [...new Set([...o.later, ...later])] }
        return json(this.onboarding)
      }
      case 'onboarding/complete': o.finishedAt = new Date().toISOString(); return json({ redirect: '/hermes/' })
      case 'guide/start': case 'guide/get': return json(this.talk())
      case 'guide/send': this.guide.push({ id: `g${++this.count}`, kind: 'user', text: String(input.text) }); this.answerAt = Date.now() + 1200; return json(this.talk())
      case 'ai': return json({ connected: this.ai.hermes.source !== 'none', ready: this.ai.hermes.ready && Date.now() > this.readyAt })
      case 'ai/status': return json(this.ai)
      case 'ai/setConnections': this.privateConnections = input.enabled === true; return json(this.connections())
      case 'ai/connections': return json(this.connections())
      case 'ai/setConnectionTrust': {
        const others = this.trustedConnections.filter((n) => n !== input.name)
        this.trustedConnections = input.trusted === true ? [...others, String(input.name)] : others
        return json(this.connections())
      }
      case 'ai/probe': {
        const message = this.silent ? L('Your AI plan reached its limit.', 'Dein KI Tarif hat sein Limit erreicht.') : null
        this.silent = false
        this.ai.hermes = { ...this.ai.hermes, ready: !message, message }
        return json({ ok: !message, message })
      }
      case 'ai/accountLoginStart': return json(this.flow('https://auth.example.com/claude', { needsPaste: true }, () => {
        if (this.ai.accounts.length) this.ai.accounts = [...this.ai.accounts, { slug: `account-${++this.count}`, label: String(input.label), status: 'ready', email: 'work@example.com', message: null, isDefault: false }]
        else { this.claude(); this.readyAt = Date.now() + 1500 }
      }))
      case 'ai/accountSetDefault': this.ai.accounts = this.ai.accounts.map((a) => ({ ...a, isDefault: a.slug === input.slug })); return ok()
      case 'ai/accountRemove': {
        const left = this.ai.accounts.filter((a) => a.slug !== input.slug)
        this.ai.accounts = left.map((a, i) => ({ ...a, isDefault: left.some((x) => x.isDefault) ? a.isDefault : i === 0 }))
        if (!left.length && this.ai.hermes.source === 'claude-account') this.noAi()
        return ok()
      }
      case 'ai/removeApiKey':
        this.ai.apiKeys = this.ai.apiKeys.map((k) => (k.provider === input.provider ? { ...k, set: false, last4: null } : k))
        if (this.ai.hermes.source === 'api-key' && this.ai.hermes.provider === input.provider) this.noAi()
        return ok()
      case 'ai/accountLoginFinish': {
        const f = this.flows.get(String(input.flowId))
        if (!f) return { status: 404, body: { json: { code: 'NOT_FOUND', message: 'Unknown flow' } } }
        if (/wrong|falsch/.test(String(input.code))) Object.assign(f, { state: 'error', message: 'Invalid code' })
        else f.doneAt = 1
        return json(this.readFlow(f.flowId))
      }
      case 'ai/setApiKey': {
        const key = String(input.key)
        if (key.includes('invalid')) return bad('Anthropic rejected this key. Check that you copied all of it.')
        const provider = input.provider as AiStatus['apiKeys'][number]['provider']
        this.ai.apiKeys = this.ai.apiKeys.map((k) => (k.provider === provider ? { provider, set: true, last4: key.slice(-4) } : k))
        if (input.use) this.ai.hermes = { source: 'api-key', provider, model: this.ai.models[provider][0], ready: true, message: null }
        return json(this.ai)
      }
      case 'ai/setHermesModel': this.ai.hermes = { source: input.source as AiStatus['hermes']['source'], provider: String(input.provider), model: String(input.model), ready: true, message: null }; return json(this.ai)
      case 'flows/get': { const f = this.readFlow(String(input.flowId)); return f ? json(f) : { status: 404, body: { json: { code: 'NOT_FOUND', message: 'Unknown flow' } } } }
      case 'flows/cancel': { const f = this.flows.get(String(input.flowId)); if (f) f.state = 'cancelled'; for (const c of this.clis) if (c.flow?.flowId === input.flowId) c.flow = null; return ok() }
      case 'clis/status': return json(this.clis)
      case 'clis/authStart': {
        const cli = this.clis.find((c) => c.id === input.cli)!
        cli.flow = this.flow(`https://auth.example.com/${cli.id}`, { code: 'DEMO-1234', doneAt: Date.now() + 3000 }, () => this.signedIn(cli.id))
        return json(cli.flow)
      }
      case 'clis/signOut': case 'clis/setToken': {
        const cli = this.clis.find((c) => c.id === input.cli)!
        const signedIn = path.endsWith('setToken')
        Object.assign(cli, { authed: signedIn, user: signedIn ? 'mara' : null, host: input.host ?? (cli.id === 'gh' ? 'github.com' : 'gitlab.com') })
        if (!signedIn) this.ssh = { ...this.ssh, registered: { ...this.ssh.registered, [cli.host]: false } }
        return json(signedIn ? cli : { ok: true, message: null })
      }
      case 'git/identity': return json(this.identity)
      case 'git/setIdentity': this.identity = input as typeof this.identity; return json(this.identity)
      case 'ssh/replace': {
        const hosts = (Object.keys(this.ssh.registered) as KeyHost[]).filter((h) => this.ssh.registered[h])
        const automatic = hosts.filter((h) => h !== 'bitbucket.org')
        const manual = hosts.filter((h) => h === 'bitbucket.org')
        const done = input.confirm === this.ssh.publicKey
        if (done) this.ssh = { publicKey: `ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIDemoKey${++this.count} agentbox`, registered: { ...this.ssh.registered, 'bitbucket.org': false } }
        return json({ done, confirm: done ? null : this.ssh.publicKey, automatic, manual, leftover: manual, ssh: this.ssh })
      }
      case 'ssh/status': return json(this.ssh)
      case 'ssh/generate': this.ssh = { ...this.ssh, publicKey: this.ssh.publicKey ?? 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIDemoDemoDemo agentbox' }; return json(this.ssh)
      case 'ssh/register': case 'ssh/check': this.ssh = { ...this.ssh, registered: { ...this.ssh.registered, [String(input.host)]: true } }; return json(this.ssh)
      case 'repos/list': return json(REPOS().map((r) => ({ ...r, sshUrl: `git@${input.host}:${r.fullName}.git`, cloned: this.cloned.some((c) => c.fullName === r.fullName && c.host === input.host) })))
      case 'repos/local': return json(this.cloned)
      case 'repos/remove': {
        const done = input.confirm === 'yes'
        if (done) this.cloned = this.cloned.filter((r) => r.path !== input.path)
        return json({ done, confirm: done ? null : 'yes', changedFiles: 2, unpushedCommits: 1, stashes: 0, ignored: ['.env'], worktrees: [], agents: ['Checkout'] })
      }
      case 'repos/clone': {
        const repos = (input.repos as string[]).map((url) => { const [, host, fullName] = url.match(/@([^:]+):(.+)\.git$/)!; return this.clone(host, fullName) })
        this.cloned.push(...repos.filter((x) => !this.cloned.some((y) => y.path === x.path)))
        const id = `clone-${++this.count}`
        this.runs.set(id, { names: repos.map((x) => x.fullName), startedAt: Date.now(), each: CLONE_MS })
        return json({ id, status: 'running' } satisfies Run)
      }
      // The list and the log of the box's work are the settings' (demo-box-settings.ts).
      case 'runs/get': {
        const run = this.runs.get(String(input.id))
        if (!run) return null
        const done = Math.floor((Date.now() - run.startedAt) / run.each)
        const steps = run.names.slice(0, done + 1).map((name, i) => ({ name, state: i < done ? 'done' as const : 'running' as const }))
        return json({ id: String(input.id), status: done < run.names.length ? 'running' : 'succeeded', steps } satisfies Run)
      }
      case 'skills/table': return json(this.skillTable())
      case 'skills/saveTable': {
        for (const [id, skills] of Object.entries(input.targets as Record<string, string[]>)) this.skillsOf.set(id, skills)
        this.installed.skills = [...new Set([...this.installed.skills, ...[...this.skillsOf.values()].flat()])]
        return json({ run: null })
      }
      case 'catalog/suggest': {
        const items = [...BASE(), ...workOf(input.roles as string[]).flatMap((w) => w.items)]
        const of = (kind: string) => items.filter((i) => i.kind === kind && !i.needsAuth).map((i) => i.id)
        return json({ selection: { skills: of('skill'), mcps: of('mcp'), clis: of('cli') }, items })
      }
      case 'catalog/search': {
        const { q, kind } = input as { q: string; kind: string }
        return json(this.catalog().filter((i) => i.kind === kind && `${i.name} ${i.summary}`.toLowerCase().includes(q.toLowerCase())))
      }
      case 'catalog/get': {
        const item = this.catalog().find((i) => i.id === input.id)
        const detail = item && { auth: { type: item.id === POSTGRES.id ? 'api_key' : item.needsAuth ? 'oauth' : 'none' }, env: item.id === POSTGRES.id ? [{ name: 'DATABASE_URI', secret: true, required: true }] : [] }
        return item ? json({ ...item, detail }) : { status: 404, body: { json: { code: 'NOT_FOUND', message: 'Unknown item' } } }
      }
      case 'toolkit/get': return json(this.toolkit())
      case 'toolkit/apply': {
        const add = (input.add as string[] | undefined) ?? []
        const accept = input.accept as Record<string, string>
        const refused = this.finder.refuses(add, accept) ?? this.programs.refuses(add, accept)
        if (refused) return bad(refused)
        this.finder.choose(input.targets as Parameters<DemoFinder['choose']>[0])
        for (const id of (input.remove as string[] | undefined) ?? []) this.installed[listOf(id)] = this.installed[listOf(id)].filter((x) => x !== id)
        this.connected = this.connected.filter((id) => !((input.remove as string[] | undefined) ?? []).includes(id))
        return json({ ...this.startInstall(add), status: 'running' } satisfies Run)
      }
      case 'toolkit/connect': { const id = String(input.id); return json(this.flow('https://auth.example.com/app', { doneAt: Date.now() + 3000 }, () => { this.connected.push(id) })) }
      case 'writes/list': return json(this.writes)
      case 'writes/answer': this.writes = this.writes.filter((w) => w.id !== input.id); return ok()
      case 'browser/setLock': this.locked = !!input.locked; return json({ running: true, locked: this.locked, path: '/browser/' })
      case 'browser/status': return json({ running: true, locked: this.locked, path: '/browser/' })
      case 'browser/open': return ok()
      case 'workflows/list': return json(workOf(o.roles).flatMap((w) => w.routines).map(([name, prompt, repeat, time, day]) => this.routines.get(name) ?? { name, prompt, repeat, time, day, days: repeat === 'weekly' ? [day ?? 1] : [], active: false }))
      case 'workflows/start':
        if (this.refuses) { this.refuses = false; return { status: 500, body: { json: { code: 'INTERNAL_SERVER_ERROR', message: 'Internal server error' } } } }
        this.routines.set(String(input.name), { days: [], ...(input as Omit<Workflow, 'active'>), active: true }); return ok()
      case 'workflows/stop': this.routines.delete(String(input.name)); return ok()
      case 'devices/list': this.pair(); return json(this.devices)
      case 'devices/pairStart': this.pairedAt = Date.now() + 6000; return json({ code: 'DEMO1234', expiresAt: new Date(Date.now() + 600_000).toISOString(), pwaLink: 'https://app.example.com/#iroh=demo&pair=DEMO1234&base=/hermes', connectCommand: 'agentbox connect demo --code DEMO1234' })
      case 'devices/rename': this.devices = this.devices.map((d) => (d.id === input.id ? { ...d, name: String(input.name) } : d)); return json({ ok: true })
      case 'devices/revoke': this.devices = this.devices.filter((d) => d.id !== input.id); return json({ ok: true })
    }
    return null
  }
}
