// The demo's directory of apps and skills (lib/finder.ts): what Agentbox offers itself, a few entries of "the community",
// the connections that are there, and connections of one's own.
import type { CatalogHit, Selection } from './box-api'
import type { Connection, FittingApp, Found, FoundDetail, Key, Target } from './finder'
import { lang } from './i18n'
import type { OwnServer } from './mcp-paste'

const L = (en: string, de: string) => (lang === 'de' ? de : en)
type Extra = Partial<Pick<FoundDetail, 'trust' | 'publisher' | 'installs' | 'blocked' | 'accept' | 'version' | 'runs' | 'keys' | 'signIn' | 'text' | 'files' | 'viaCloud' | 'agentsOnly'>>
type Entry = { id: string; name: string; summary: string } & Extra
const key = (name: string): Key => ({ name, about: null, secret: true, required: true, helpUrl: 'https://example.com/keys' })
const google = { publisher: 'google.com', viaCloud: true }
const app = (id: string, name: string, en: string, de: string, extra: Extra = {}): Entry => ({ id: `mcp.${id}`, name, summary: L(en, de), publisher: `${id.replace(/-.*/, '')}.com`, runs: `https://mcp.${id}.com/mcp`, signIn: true, ...extra })
const COMMUNITY = { trust: 'community' as const, version: '1.4.0' }

const ENTRIES = (): Entry[] => [
  app('github', 'GitHub', 'Read and write issues, pull requests and code', 'Issues, Pull Requests und Code lesen und schreiben'),
  app('notion', 'Notion', 'Find and write pages and notes', 'Seiten und Notizen finden und schreiben'),
  app('linear', 'Linear', 'Turns issues into work and keeps them current', 'Aufgaben finden, anlegen und aktuell halten'),
  app('gmail', 'Gmail', 'Find mails and write drafts', 'Mails finden und Entwürfe schreiben', google),
  app('google-calendar', 'Google Calendar', 'Read and plan meetings', 'Termine lesen und planen', google),
  app('google-drive', 'Google Drive', 'Find and read files', 'Dateien finden und lesen', google),
  app('slack', 'Slack', 'Read channels and answer', 'Kanäle lesen und antworten', { keys: [key('SLACK_CLIENT_ID'), key('SLACK_CLIENT_SECRET')] }),
  app('sentry', 'Sentry', 'Find the errors of your software', 'Fehler deiner Software finden'),
  app('stripe', 'Stripe', 'Look up payments and invoices', 'Zahlungen und Rechnungen nachschlagen'),
  app('figma', 'Figma', 'Look at designs and understand them', 'Entwürfe ansehen und verstehen', { agentsOnly: true }),
  app('canva', 'Canva', 'Find and make designs', 'Designs finden und erstellen'),
  app('intercom', 'Intercom', 'Read what your customers ask', 'Anfragen deiner Kunden lesen'),
  app('todoist', 'Todoist', 'Keep your lists in order', 'Deine Listen in Ordnung halten'),
  app('postgres', 'Postgres', 'Ask your database', 'Deine Datenbank befragen', { publisher: 'crystaldba', runs: 'uvx postgres-mcp', signIn: false, keys: [key('DATABASE_URI')] }),
  app('r-figma-notes', 'Figma Notes', 'Reads the comments in Figma files', 'Liest die Kommentare in Figma Dateien', { ...COMMUNITY, publisher: 'designkit.dev', signIn: false, runs: 'npx -y @designkit/figma-notes@1.4.0' }),
  app('r-weather', L('Weather', 'Wetter'), 'Forecasts for every place', 'Vorhersagen für jeden Ort', { ...COMMUNITY, publisher: 'openweather.example', signIn: false, runs: 'https://weather.example.com/mcp' }),
  { id: 'skill.s-release-story', name: 'release-story', summary: L('Tells what a release changes for people', 'Erzählt, was eine neue Version für Menschen ändert'), ...COMMUNITY, publisher: 'github.com/mara-labs/skills', installs: 48210, version: '3f9a1c2', runs: 'https://github.com/mara-labs/skills/release-story' },
  { id: 'skill.s-sql-check', name: 'sql-check', summary: L('Finds slow queries', 'Findet langsame Abfragen'), ...COMMUNITY, publisher: 'github.com/dbkit/skills', installs: 1930, version: '88b1e07', runs: 'https://github.com/dbkit/skills/sql-check' },
]
/** What fits the demo's developer, first what a repository of hers uses. */
const FITTING: [id: string, repo: string | null][] = [['mcp.sentry', 'mara/webshop'], ['mcp.linear', null], ['mcp.figma', null], ['mcp.notion', null]]
const TOOLS: Record<string, string[]> = { 'mcp.linear': ['list_issues', 'create_issue', 'update_issue', 'list_projects', 'add_comment'], 'mcp.notion': ['search', 'read_page', 'create_page', 'update_page'] }
const EVERYBODY = () => [{ id: 'ace' as const, name: 'Ace' }, { id: 'agents' as const, name: 'Coding agents' }]

/** The parts of the demo box this reads and changes. */
type Box = { installed: () => Selection; connected: () => string[]; items: () => CatalogHit[]; install: (ids: string[]) => { id: string }; signOut: (id: string) => void }

export class DemoFinder {
  private readonly box: Box
  private targets: Record<string, Target[]> = {}
  private own: Entry[] = []
  constructor(box: Box) { this.box = box }

  private entries(): Entry[] {
    const all = [...ENTRIES(), ...this.own]
    return [...all, ...this.box.items().filter((i) => i.kind === 'skill' && !all.some((x) => x.id === i.id)).map((i) => ({ id: i.id, name: i.name, summary: i.summary, publisher: 'Agentbox' }))]
  }
  private found({ id, name, summary, ...e }: Entry): Found {
    const { skills, mcps } = this.box.installed()
    return { id, kind: id.startsWith('skill.') ? 'skill' : 'mcp', name, summary, reason: null, needsAuth: !!e.signIn || !!e.keys?.length, installed: [...skills, ...mcps].includes(id), trust: e.trust ?? 'verified', publisher: e.publisher ?? null, installs: e.installs ?? null, blocked: e.blocked ?? null }
  }
  installedSkills() { return this.entries().map((e) => this.found(e)).filter((f) => f.kind === 'skill' && f.installed) }
  private usedBy = (id: string): Target[] => this.targets[id] ?? (this.entries().find((e) => e.id === id)?.agentsOnly ? ['agents'] : EVERYBODY().map((x) => x.id))
  private connection(e: Entry): Connection {
    const { id, name, summary, trust, publisher } = this.found(e)
    const state = e.signIn && !this.box.connected().includes(id) ? 'login' as const : 'connected' as const
    return { id, name, summary, trust, publisher, state, message: null, signIn: !!e.signIn, targets: this.usedBy(id), tools: state === 'connected' ? TOOLS[id] ?? ['search', 'read'] : [], runs: e.runs ?? '', version: e.version ?? null }
  }

  /** The answer, or undefined for a route that is not the Finder's; a string is what the box refuses with. */
  handle(route: string, input: Record<string, unknown>): { json: unknown } | string | undefined {
    const id = String(input.id)
    const entry = this.entries().find((e) => e.id === id)
    switch (route) {
      case 'catalog/find': {
        const q = String(input.q ?? '').toLowerCase()
        const hits = this.entries().map((e) => this.found(e)).filter((h) => h.kind === input.kind && (q ? `${h.name} ${h.summary}`.toLowerCase().includes(q) : h.installed || h.trust === 'verified'))
        return { json: { hits: hits.sort((a, b) => Number(a.trust === 'community') - Number(b.trust === 'community')), offline: q === 'offline' } }
      }
      case 'catalog/look': {
        if (!entry) return 'This entry is gone. Search again.'
        const hit = this.found(entry)
        const isSkill = hit.kind === 'skill'
        return { json: {
          ...hit, accept: hit.trust === 'community' ? `accept-${id}` : null, version: entry.version ?? null, installedVersion: hit.installed ? entry.version ?? null : null, targets: this.usedBy(id),
          runs: entry.runs ?? null, keys: entry.keys ?? [], signIn: !!entry.signIn, viaCloud: !!entry.viaCloud, agentsOnly: !!entry.agentsOnly, text: isSkill ? `# ${hit.name}\n\n${hit.summary}\n\n${L('1. Read what changed.\n2. Say it in one sentence.', '1. Lies, was sich geändert hat.\n2. Sag es in einem Satz.')}` : null, files: isSkill ? ['SKILL.md'] : [],
        } satisfies FoundDetail }
      }
      case 'catalog/fitting': return { json: FITTING.flatMap(([app, repo]) => this.entries().filter((e) => e.id === app).map((e): FittingApp => ({ ...this.found(e), repo }))).filter((f) => !f.installed) }
      case 'catalog/repoSkills': return { json: this.entries().filter((e) => e.id.startsWith('skill.s-')).map((e) => this.found(e)) }
      case 'toolkit/connections': return { json: this.box.installed().mcps.flatMap((x) => this.entries().filter((e) => e.id === x)).map((e) => this.connection(e)) }
      case 'toolkit/check': return entry && { json: this.connection(entry) }
      case 'toolkit/signOut': this.box.signOut(id); return { json: { ok: true } }
      case 'toolkit/targets': return { json: EVERYBODY() }
      case 'toolkit/setTargets': this.targets[id] = input.targets as Target[]; return { json: { ok: true } }
      case 'toolkit/addServer': {
        const { name, server } = input as { name: string; server: OwnServer }
        const own = `mcp.own-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`
        if (this.own.some((e) => e.id === own)) return `There is already a connection called ${name}.`
        this.own.push({ id: own, name, summary: name, trust: 'own', runs: server.transport === 'http' ? server.url : [server.command, ...server.args].join(' ') })
        if (input.targets) this.targets[own] = input.targets as Target[]
        return { json: { id: own, run: { ...this.box.install([own]), status: 'running' } } }
      }
    }
    return undefined
  }
  /** What stops an install of these: a community entry without the owner's yes. */
  refuses(ids: string[], accept: Record<string, string> = {}) {
    const entry = this.entries().find((e) => ids.includes(e.id) && e.trust === 'community' && accept[e.id] !== `accept-${e.id}`)
    return entry && `${entry.name} is new or has changed. Look at it and confirm it first.`
  }
  choose(targets: Record<string, Target[]> = {}) { Object.assign(this.targets, targets) }
}
