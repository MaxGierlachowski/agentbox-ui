// The demo's box settings (/demo?backend=…): what agentbox answers below /api/box for components/settings.
import { lang } from './i18n'

const L = (en: string, de: string) => (lang === 'de' ? de : en)
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()
const SOUL = () => L('# Who you are\nYou are Ace, the assistant of a small web agency.\n', '# Wer du bist\nDu bist Ace, der Assistent einer kleinen Webagentur.\n')
/** Addresses with these words in them behave like it. */
const tryRelay = (url: string) => (url.includes('down') ? 'unreachable' : url.includes('refused') ? 'refused' : 'ok')
const ok = (label: string) => `${label}: healthy`

export class DemoBoxSettings {
  constructor(private createAgent: (slug: string, purpose: string) => void) {}

  private markdown = SOUL()
  private rules = [L('Keep answers short and get to the point.', 'Antworte kurz und komm zum Punkt.')]
  private agents = ['default']
  private relay: { url: string; token?: string } | null = null
  private runs = [
    { id: 'run-3', kind: 'apply', title: L('Download 2 projects', '2 Projekte laden'), status: 'running', startedAt: ago(1), finishedAt: null as string | null },
    { id: 'run-2', kind: 'apply', title: L('Install 4 tools', '4 Werkzeuge installieren'), status: 'succeeded', startedAt: ago(90), finishedAt: ago(88) },
    { id: 'run-1', kind: 'apply', title: L('Download 1 project', '1 Projekt laden'), status: 'failed', startedAt: ago(1500), finishedAt: ago(1499) },
  ]

  handle(path: string, body: Record<string, unknown>): { status: number; body: unknown } | null {
    const input = (body.json ?? {}) as Record<string, unknown>
    const json = (answer: unknown) => ({ status: 200, body: { json: answer } })
    switch (path.replace('/api/box/', '')) {
      case 'soul/get': return json({ markdown: this.markdown, generated: true })
      case 'soul/save': this.markdown = String(input.markdown); return json({ markdown: this.markdown, generated: false })
      case 'soul/regenerate': this.markdown = SOUL(); return json({ markdown: this.markdown, generated: true })
      case 'soul/rules': return json({ rules: this.rules })
      case 'soul/saveRules': this.rules = input.rules as string[]; return json({ rules: this.rules })
      case 'soul/templateUrl': return json('https://app.example.com/templates/new?from=demo')
      case 'auth/me': return json({ hasPassword: false })
      case 'profiles/list': return json(this.agents.map((slug) => ({ slug })))
      case 'profiles/draft': return json({ source: 'ai', profiles: [
        { slug: 'proposals', name: L('Proposals', 'Angebote'), role: 'custom', purpose: L('Writes proposals from your notes.', 'Schreibt Angebote aus deinen Notizen.'), skills: [], mcps: [], crons: [], soul: '' },
        { slug: 'website-care', name: L('Website care', 'Website Pflege'), role: 'custom', purpose: L('Checks your customers\' websites for errors.', 'Prüft die Websites deiner Kunden auf Fehler.'), skills: [], mcps: [], crons: [], soul: '' },
      ] })
      case 'profiles/create': this.agents.push(String(input.slug)); this.createAgent(String(input.slug), String(input.purpose)); return json({ slug: input.slug })
      case 'system/info': return json({ version: '0.1.0-rc.6', hostname: 'studio', platform: 'linux', arch: 'x64', startedAt: ago(3000), listen: 'local', lanUrl: null, certFingerprint: null })
      case 'system/doctor': return json({ checks: [
        ...Object.entries({ config: 'agentbox', caddy: 'Edge proxy', iroh: 'iroh gateway', hermes: 'Ace', 'hermes-ui': 'Agentbox app', paseo: 'Coding agents', kasmvnc: 'Browser stream', chrome: 'Chrome' }).map(([id, label]) => ({ id: `service.${id}`, level: 'ok', message: ok(label) })),
        { id: 'network.exposure', level: 'ok', message: 'Only sshd face the network (TCP)' },
        { id: 'runtime', level: 'ok', message: 'agentbox 0.1.0-rc.6' },
      ] })
      case 'relay/settings': return json({ managed: false, url: this.relay?.url ?? null, hasToken: !!this.relay?.token, state: 'connected' })
      case 'relay/check': return json({ result: tryRelay(String(input.url)) })
      case 'relay/save': {
        const relay = input.relay as { url: string; token?: string } | null
        const result = relay ? tryRelay(relay.url) : 'ok'
        if (result === 'ok') this.relay = relay && { ...relay, url: relay.url.includes('://') ? relay.url : `https://${relay.url}` }
        return json({ result })
      }
      case 'runs/list': return json(this.runs)
      case 'runs/cancel': this.runs = this.runs.map((r) => (r.id === input.id ? { ...r, status: 'cancelled', finishedAt: ago(0) } : r)); return json({ ok: true })
      case 'runs/events': return { status: 200, body: `event: message\ndata: ${JSON.stringify({ json: { type: 'provider.log', data: L('All 4 tools are installed.\n', 'Alle 4 Werkzeuge sind installiert.\n') } })}\n\n` }
    }
    return null
  }
}
