// The demo's programs: Infisical asks where and wants a token, the others show a page with a code. Programs of your own
// come from npm (surge), a GitHub release (a download) or an install script (Proton Pass, whose questions only the
// terminal answers: the box "misreads" them).
import type { CatalogHit, Cli, LoginFlow } from './box-api'
import { lang } from './i18n'
import type { FoundProgram, Program, ProgramKey, ProgramScreen, ProgramSetup } from './programs'

const L = (en: string, de: string) => (lang === 'de' ? de : en)
const cli = (id: string, name: string, en: string, de: string, needsAuth = true): CatalogHit => ({ id: `cli.${id}`, kind: 'cli', name, summary: L(en, de), needsAuth, reason: null, installed: false })
export const DEMO_PROGRAMS = () => [
  cli('gh', 'GitHub CLI', 'Issues, pull requests and releases', 'Issues, Pull Requests und Releases'),
  cli('jq', 'jq', 'Reads and changes JSON', 'Liest und ändert JSON', false),
  cli('infisical', 'Infisical', 'Keeps the secrets of your projects', 'Verwaltet die Geheimnisse deiner Projekte'),
  cli('vercel', 'Vercel', 'Publishes websites and apps', 'Veröffentlicht Webseiten und Apps'),
  cli('supabase', 'Supabase', 'Databases with sign in and files', 'Datenbanken mit Anmeldung und Dateien'),
]
const SHA = (seed: string) => Array.from({ length: 64 }, (_, i) => '0123456789abcdef'[(seed.charCodeAt(i % seed.length) * (i + 7)) % 16]).join('')
const SURGE: FoundProgram = { id: 'cli.n-surge-demo', name: 'surge', summary: 'Publish websites', source: 'npm', version: '0.24.6', command: 'surge', publisher: 'github.com/sintaxi', homepage: 'https://www.npmjs.com/package/surge', runs: 'surge@0.24.6', sha256: null, pinned: true, warning: null, accept: 'accept-surge' }
const PASS: FoundProgram = {
  id: 'cli.w-pass-cli-demo', name: 'pass-cli', summary: 'Proton Pass from the command line', source: 'script', version: null, command: 'pass-cli', publisher: 'proton.me', homepage: 'https://proton.me/download/pass-cli/install.sh',
  runs: 'https://proton.me/download/pass-cli/install.sh', sha256: SHA('pass-cli-install'), pinned: false, accept: 'accept-pass',
  warning: 'An install script runs with all rights of the box user and downloads what it wants. Only the script itself is pinned.',
}
const TOOL: FoundProgram = {
  id: 'cli.w-acme-tool-demo', name: 'acme-tool', summary: 'Deploys Acme sites', source: 'download', version: '1.4.2', command: 'acme', publisher: 'github.com/acme', homepage: 'https://github.com/acme/acme-tool',
  runs: 'https://github.com/acme/acme-tool/releases/download/v1.4.2/acme-tool-linux-x64.tar.gz', sha256: SHA('acme-tool-1.4.2'), pinned: true, warning: null, accept: 'accept-acme',
}
const HOSTS = ['Infisical Cloud (US Region)', 'Infisical Cloud (EU Region)', 'Self-Hosting or Dedicated Instance']
const FRESH = (): ProgramSetup => ({ command: 'login', check: null, signOut: null, env: {}, secrets: [], renew: false })
const SECRET_NAME = /TOKEN|SECRET|PASSWORD|PASSWD|PASSPHRASE|API_?KEY|PRIVATE_?KEY|CREDENTIAL|AUTH$/

type Box = { installed: () => string[]; git: () => Cli[]; flow: (url: string, patch: Partial<LoginFlow> & { doneAt?: number }, finish: () => void) => LoginFlow; change: (flowId: string, patch: Partial<LoginFlow> & { doneAt?: number }) => LoginFlow }
/** A terminal that asks how to sign in, then for the token. */
type Term = { flowId: string; step: number; lines: string[] }

export class DemoPrograms {
  private readonly box: Box
  private signedIn = new Set<string>()
  private commands: Record<string, string> = {}
  /** What was looked at, by id: a corrected command is another program. */
  private found = new Map<string, FoundProgram>([[SURGE.id, SURGE]])
  private setups = new Map<string, ProgramSetup>()
  private terms = new Map<string, Term>()
  /** A box from before ADR 0030: npm alone, no setup, no terminal (404). */
  old = false
  constructor(box: Box) { this.box = box }

  private setupOf(id: string) {
    if (!this.setups.has(id)) this.setups.set(id, id === SURGE.id ? { ...FRESH(), command: 'login' } : FRESH())
    return this.setups.get(id)!
  }

  private program(id: string): Program | null {
    const own = this.found.get(id)
    const known = own ?? DEMO_PROGRAMS().find((p) => p.id === id)
    if (!known) return null
    const git = this.box.git().find((c) => `cli.${c.id}` === id)
    const isIn = git ? git.authed : this.signedIn.has(id)
    const needsSignIn = !!own || ('needsAuth' in known && known.needsAuth)
    const setup = own ? this.setupOf(id) : null
    return {
      id, name: known.name, summary: known.summary, trust: own ? 'community' : 'verified', source: own?.source ?? (git ? 'host' : 'npm'), command: own?.command ?? id.slice(4),
      version: own ? own.version : '1.0.0', newVersion: null, flow: null, setup,
      signIn: needsSignIn ? { state: isIn ? 'in' : 'out', account: isIn ? git?.user ?? (own?.source === 'script' ? 'mara@proton.me' : 'mara@example.com') : null, startsHere: !!git || id === 'cli.infisical' || !!own, canSignOut: !git, command: own ? `${own.command} ${this.commands[id] ?? setup!.command}` : null } : null,
    }
  }
  private list = () => this.box.installed().flatMap((id) => {
    const p = this.program(id)
    if (!p || !this.old) return p ?? []
    const { setup: _, source: __, command: ___, ...before } = p
    return [before]
  })

  private look(text: string, command?: string): FoundProgram | string {
    const base = /surge/.test(text) ? SURGE : /curl|proton|pass-cli/i.test(text) ? PASS : /github\.com/.test(text) ? TOOL : null
    if (this.old) return base === SURGE ? (({ source: _, runs: __, sha256: ___, pinned: ____, warning: _____, ...npm }) => npm as FoundProgram)(SURGE) : `There is no program called ${text} at npm.`
    if (!base) return `Nothing found for ${text}. Paste the install line or the address from the instructions of the program.`
    this.found.set(base.id, base)
    if (!command || command === base.command || base.source === 'npm') return base
    const changed = { ...base, id: `${base.id}-${command}`, command, accept: `${base.accept}-${command}` }
    this.found.set(changed.id, changed)
    return changed
  }

  private configure(input: Record<string, unknown>): Program | string {
    const id = String(input.id)
    if (!this.found.has(id)) return 'Agentbox sets this program up itself.'
    const now = this.setupOf(id)
    const env = (input.env as Record<string, string> | undefined) ?? now.env
    const secret = Object.keys(env).find((name) => SECRET_NAME.test(name))
    if (secret) return `${secret} looks like a key. Put it into the secrets, not into the settings.`
    const secrets = new Set(now.secrets)
    for (const [name, value] of Object.entries((input.secrets as Record<string, string | null> | undefined) ?? {})) { if (value === null) secrets.delete(name); else secrets.add(name) }
    const check = input.check === undefined ? now.check : String(input.check) || null
    const renew = input.renew === undefined ? now.renew : !!input.renew
    if (renew && (!check || !secrets.size)) return 'Renewing needs a check and a secret.'
    this.setups.set(id, { command: input.command === undefined ? now.command : String(input.command), check, signOut: input.signOut === undefined ? now.signOut : String(input.signOut) || null, env, secrets: [...secrets], renew })
    return this.program(id)!
  }

  private screen(term: Term, state: LoginFlow['state'] = 'waiting'): ProgramScreen {
    const last = term.lines.length - 1
    return { flowId: term.flowId, state, lines: term.lines, cursor: term.step === 0 ? { row: 3, col: 0 } : { row: last, col: term.lines[last].length } }
  }
  private type(term: Term, text: string, secret: boolean, keys: ProgramKey[]): ProgramScreen {
    const last = term.lines.length - 1
    if (text) term.lines[last] += secret ? '•••' : text
    if (keys.includes('ctrl-c')) { this.box.change(term.flowId, { state: 'cancelled' }); return this.screen(term, 'cancelled') }
    if (!keys.includes('enter')) return this.screen(term)
    if (term.step === 0) { term.step = 1; term.lines.push('', 'Personal access token: ') }
    else if (term.step === 1 && text) { term.step = 2; term.lines.push('✓ Signed in as mara@proton.me', ''); this.box.change(term.flowId, { doneAt: Date.now() + 1500 }) }
    return this.screen(term)
  }

  /** The answer, or undefined for another route; a string is what the box refuses with. */
  handle(route: string, input: Record<string, unknown>): { json: unknown } | string | 'missing' | undefined {
    const id = String(input.id)
    if (this.old && ['programs/configure', 'programs/screen', 'programs/type'].includes(route)) return 'missing'
    const finish = () => { this.signedIn.add(id) }
    switch (route) {
      case 'programs/list': return { json: this.list() }
      case 'programs/look': { const found = this.look(String(input.text), input.command ? String(input.command) : undefined); return typeof found === 'string' ? found : { json: found } }
      case 'programs/configure': { const p = this.configure(input); return typeof p === 'string' ? p : { json: p } }
      case 'programs/signOut': this.signedIn.delete(id); return { json: { ok: true } }
      case 'programs/signIn':
        if (input.command) this.commands[id] = String(input.command)
        if (id === 'cli.infisical') return { json: this.box.flow('', { url: null, question: { id: 'host', text: 'Select your hosting option', options: HOSTS, more: false, secret: false } }, finish) }
        if (this.found.get(id)?.source === 'script') {
          const flow = this.box.flow('', { url: null, question: null }, finish)
          this.terms.set(flow.flowId, { flowId: flow.flowId, step: 0, lines: ['Proton Pass CLI 1.4.0', '', '? How do you want to sign in?', '❯ Personal access token', '  Browser (not on this computer)'] })
          return { json: flow }
        }
        return { json: this.box.flow('https://auth.example.com/activate', { code: 'DEMO-1234', doneAt: Date.now() + 4000 }, finish) }
      case 'programs/answer':
        if (input.question === 'host') return { json: this.box.change(String(input.flowId), { url: 'https://auth.example.com/login', question: { id: 'token', text: 'Paste your browser token here', options: [], more: false, secret: true } }) }
        return { json: this.box.change(String(input.flowId), { question: null, doneAt: Date.now() + 700 }) }
      case 'programs/screen': case 'programs/type': {
        const term = this.terms.get(String(input.flowId))
        if (!term) return 'Only a sign in that is under way has a terminal.'
        if (route === 'programs/screen') return { json: this.screen(term) }
        return { json: this.type(term, String(input.text ?? ''), !!input.secret, (input.keys as ProgramKey[] | undefined) ?? []) }
      }
    }
    return undefined
  }
  refuses = (ids: string[], accept: Record<string, string> = {}) => {
    const changed = ids.map((id) => this.found.get(id)).find((f) => f && accept[f.id] !== f.accept)
    return changed ? `${changed.name} is new or has changed. Look at it and confirm it first.` : undefined
  }
}
