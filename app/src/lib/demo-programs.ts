// The demo's programs: Infisical asks where and wants a token, the others show a page with a code.
import type { CatalogHit, Cli, LoginFlow } from './box-api'
import { lang } from './i18n'
import type { FoundProgram, Program } from './programs'

const L = (en: string, de: string) => (lang === 'de' ? de : en)
const cli = (id: string, name: string, en: string, de: string, needsAuth = true): CatalogHit => ({ id: `cli.${id}`, kind: 'cli', name, summary: L(en, de), needsAuth, reason: null, installed: false })
export const DEMO_PROGRAMS = () => [
  cli('gh', 'GitHub CLI', 'Issues, pull requests and releases', 'Issues, Pull Requests und Releases'),
  cli('jq', 'jq', 'Reads and changes JSON', 'Liest und ändert JSON', false),
  cli('infisical', 'Infisical', 'Keeps the secrets of your projects', 'Verwaltet die Geheimnisse deiner Projekte'),
  cli('vercel', 'Vercel', 'Publishes websites and apps', 'Veröffentlicht Webseiten und Apps'),
  cli('supabase', 'Supabase', 'Databases with sign in and files', 'Datenbanken mit Anmeldung und Dateien'),
]
const OWN: FoundProgram = { id: 'cli.n-surge-demo', name: 'surge', summary: 'Publish websites', version: '0.24.6', command: 'surge', publisher: 'github.com/sintaxi', homepage: 'https://www.npmjs.com/package/surge', accept: 'accept-surge' }
const HOSTS = ['Infisical Cloud (US Region)', 'Infisical Cloud (EU Region)', 'Self-Hosting or Dedicated Instance']

type Box = { installed: () => string[]; git: () => Cli[]; flow: (url: string, patch: Partial<LoginFlow> & { doneAt?: number }, finish: () => void) => LoginFlow; change: (flowId: string, patch: Partial<LoginFlow> & { doneAt?: number }) => LoginFlow }

export class DemoPrograms {
  private readonly box: Box
  private signedIn = new Set<string>()
  private commands: Record<string, string> = {}
  constructor(box: Box) { this.box = box }

  private list(): Program[] {
    return this.box.installed().flatMap((id) => {
      const known = id === OWN.id ? OWN : DEMO_PROGRAMS().find((p) => p.id === id)
      if (!known) return []
      const git = this.box.git().find((c) => `cli.${c.id}` === id)
      const isIn = git ? git.authed : this.signedIn.has(id)
      const needsSignIn = id === OWN.id || 'needsAuth' in known && known.needsAuth
      return [{
        id, name: known.name, summary: known.summary, trust: id === OWN.id ? 'community' as const : 'verified' as const, version: '1.0.0', newVersion: null, flow: null,
        signIn: needsSignIn ? { state: isIn ? 'in' as const : 'out' as const, account: isIn ? git?.user ?? 'mara@example.com' : null, startsHere: !!git || id === 'cli.infisical' || id === OWN.id, canSignOut: !git, command: id === OWN.id ? this.commands[id] ?? 'surge login' : null } : null,
      }]
    })
  }

  /** The answer, or undefined for another route; a string is what the box refuses with. */
  handle(route: string, input: Record<string, unknown>): { json: unknown } | string | undefined {
    const id = String(input.id)
    const finish = () => { this.signedIn.add(id) }
    switch (route) {
      case 'programs/list': return { json: this.list() }
      case 'programs/look': return String(input.text).includes('surge') ? { json: OWN } : `There is no program called ${String(input.text)} at npm.`
      case 'programs/signOut': this.signedIn.delete(id); return { json: { ok: true } }
      case 'programs/signIn':
        if (input.command) this.commands[id] = String(input.command)
        if (id === 'cli.infisical') return { json: this.box.flow('', { url: null, question: { id: 'host', text: 'Select your hosting option', options: HOSTS, more: false, secret: false } }, finish) }
        return { json: this.box.flow('https://auth.example.com/activate', { code: 'DEMO-1234', doneAt: Date.now() + 4000 }, finish) }
      case 'programs/answer':
        if (input.question === 'host') return { json: this.box.change(String(input.flowId), { url: 'https://auth.example.com/login', question: { id: 'token', text: 'Paste your browser token here', options: [], more: false, secret: true } }) }
        return { json: this.box.change(String(input.flowId), { question: null, doneAt: Date.now() + 700 }) }
    }
    return undefined
  }
  refuses = (ids: string[], accept: Record<string, string> = {}) => (ids.includes(OWN.id) && accept[OWN.id] !== OWN.accept ? `${OWN.name} is new or has changed. Look at it and confirm it first.` : undefined)
}
