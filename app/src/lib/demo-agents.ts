// Settings → Agents of the demo (ADR 0040): a Hermes home with the main profile, Ace's, three bots and an unused
// scratch profile. Each profile answers its own model list (the main one lists claude-opus-5-6, which
// Hermes' static catalog does not know yet); the scratch profile answers 502 like a profile the gateway does not serve,
// so its row offers the custom id only. A change is kept in memory and read back like the backend does.
// Profile lifecycle and SOUL (ADR 0042): create, describe, rename, delete (with a stand-in backup) and restore,
// SOUL read/write with the base guard; the served profile and Ace's stay, Ace's SOUL is read-only.
import type { AgentProfile, AgentProfilesView, ModelOptions, ProfileBackup, ProfileChange } from '@shared/types'
import { lang } from './i18n'

const L = (en: string, de: string) => (lang === 'de' ? de : en)
const H = 3600

function profiles(now: number): AgentProfile[] {
  return [
    { name: 'default', kind: 'main', title: null, description: L('Your everyday assistant on this box.', 'Dein Alltagsassistent auf dieser Box.'), model: { model: 'claude-opus-5-6', provider: 'anthropic' }, sessions: 214, lastActive: now - 600 },
    { name: 'default-ace', kind: 'ace', title: null, description: L('You are Ace, the system bot of an Agentbox board.', 'Du bist Ace, der System-Bot eines Agentbox-Boards.'), model: { model: 'claude-sonnet-5-5', provider: 'anthropic' }, sessions: 38, lastActive: now - 2 * H },
    { name: 'support', kind: 'bot', title: 'Support', description: L('Answers tickets and drafts replies.', 'Beantwortet Tickets und entwirft Antworten.'), model: { model: 'claude-sonnet-5-5', provider: 'anthropic' }, sessions: 51, lastActive: now - 5 * H },
    { name: 'data', kind: 'bot', title: 'Data', description: L('Builds the weekly numbers report.', 'Baut den wöchentlichen Zahlenbericht.'), model: { model: 'google/gemini-2.5-pro', provider: 'openrouter' }, sessions: 12, lastActive: now - 26 * H },
    { name: 'infra', kind: 'bot', title: 'Infra', description: L('Watches deploys and disk space.', 'Beobachtet Deploys und Plattenplatz.'), model: { model: 'claude-haiku-5-5', provider: 'anthropic' }, sessions: 7, lastActive: now - 3 * 24 * H },
    { name: 'scratch', kind: 'unused', title: null, description: null, model: null, sessions: 0, lastActive: null },
  ]
}

function options(name: string, current: AgentProfile['model']): ModelOptions | null {
  if (name === 'scratch') return null
  const anthropic = { slug: 'anthropic', name: 'Anthropic', models: ['claude-opus-5-6', 'claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'] }
  const openrouter = { slug: 'openrouter', name: 'OpenRouter', models: ['google/gemini-2.5-pro', 'openai/gpt-5'] }
  return { current: current ? { model: current.model, provider: current.provider } : null, providers: name === 'infra' ? [anthropic] : [anthropic, openrouter] }
}

const NAME = /^[a-z0-9][a-z0-9_-]{0,63}$/
const SOUL: Record<string, string> = {
  default: L('# Assistant\n\nYou help with everyday work on this box: code, notes, small chores.\nKeep answers short.\n', '# Assistent\n\nDu hilfst bei der Alltagsarbeit auf dieser Box: Code, Notizen, kleine Aufgaben.\nAntworte knapp.\n'),
  'default-ace': L('You are Ace, the system bot of an Agentbox board.\n\n<!-- built-in rules -->\n', 'Du bist Ace, der System-Bot eines Agentbox-Boards.\n\n<!-- eingebaute Regeln -->\n'),
  support: L('# Support\n\nYou answer support tickets.\nBe friendly and precise.\nDraft replies; never send them yourself.\n', '# Support\n\nDu beantwortest Support-Tickets.\nSei freundlich und genau.\nEntwirf Antworten; schick sie nie selbst ab.\n'),
}
const CONTENTS: Record<string, { memory: number; skills: number; crons: number }> = { support: { memory: 2, skills: 4, crons: 1 }, data: { memory: 1, skills: 2, crons: 1 }, infra: { memory: 1, skills: 3, crons: 2 } }

export class DemoAgents {
  private list = profiles(Math.floor(Date.now() / 1000))
  private souls: Record<string, string> = { ...SOUL }
  private backups: (ProfileBackup & { row: AgentProfile; soul: string })[] = []

  view(): AgentProfilesView { return { served: 'default', ace: 'default-ace', profiles: this.list.map((p) => ({ ...p })) } }

  private write(change: Omit<ProfileChange, 'target'> & { target?: string }) {
    return { status: 200, body: { change: { target: '', ...change }, ...this.view() } }
  }

  /** Lifecycle and SOUL requests (null: none of them). */
  private lifecycle(method: string, p: string, body: Record<string, unknown>): { status: number; body: unknown } | null {
    const err = (status: number, error: string) => ({ status, body: { error } })
    const find = (n: string) => this.list.find((x) => x.name === n)
    const kept = (n: string) => n === 'default' || n === 'default-ace'
    if (p === '/api/hermes/profiles' && method === 'POST') {
      const name = String(body.name || '')
      if (!NAME.test(name)) return err(400, 'name: lowercase letters, digits, - and _')
      if (find(name)) return err(409, `a profile named ${name} exists already`)
      const model = body.model ? { model: String(body.model), provider: body.provider ? String(body.provider) : null } : null
      const description = String(body.description || '').trim() || null
      this.list.push({ name, kind: 'unused', title: null, description, model, sessions: 0, lastActive: null })
      this.souls[name] = 'You are a helpful assistant.\n'
      return this.write({ kind: 'profile.create', target: `profile ${name}`, before: null, after: { name, description, model: model?.model ?? null }, undo: { op: 'profileDelete', args: [name] } })
    }
    if (p === '/api/hermes/profiles/backups' && method === 'GET') return { status: 200, body: { backups: this.backups.map(({ file, profile, size }) => ({ file, profile, size })) } }
    const m = p.match(/^\/api\/hermes\/profiles\/([^/]+)(?:\/(contents|soul|restore))?$/)
    if (!m) return null
    const name = decodeURIComponent(m[1])
    if (m[2] === 'restore' && method === 'POST') {
      const b = this.backups.find((x) => x.file === body.backup)
      if (!b) return err(404, 'backup is gone')
      if (find(name)) return err(409, `a profile named ${name} exists already`)
      this.list.push({ ...b.row, name })
      this.souls[name] = b.soul
      return this.write({ kind: 'profile.restore', target: `profile ${name}`, before: null, after: { name }, undo: { op: 'profileDelete', args: [name] } })
    }
    const prof = find(name)
    if (!prof) return err(404, 'no such profile')
    if (!m[2] && method === 'PATCH') {
      if (typeof body.name === 'string' && body.name !== name) {
        if (kept(name)) return err(403, `${name} cannot be renamed here`)
        if (!NAME.test(body.name) || body.name === 'default') return err(400, 'name: lowercase letters, digits, - and _')
        if (find(body.name)) return err(409, `a profile named ${body.name} exists already`)
        const to = body.name
        prof.name = to
        this.souls[to] = this.souls[name] ?? ''
        delete this.souls[name]
        return this.write({ kind: 'profile.rename', target: `profile ${name} → ${to}`, before: { name }, after: { name: to }, undo: { op: 'profileRename', args: [to, name] } })
      }
      const d = String(body.description ?? '').replace(/\s+/g, ' ').trim()
      if (!d) return err(400, 'description: a description cannot be emptied once set; write a new one instead')
      const before = prof.description
      prof.description = d
      return this.write({ kind: 'profile.describe', target: `profile ${name}`, before: { description: before }, after: { description: d }, undo: before ? { op: 'profileDescribe', args: [name, before] } : null })
    }
    if (!m[2] && method === 'DELETE') {
      if (kept(name)) return err(403, `${name} cannot be deleted here`)
      const d = new Date()
      const pad = (n: number) => String(n).padStart(2, '0')
      const file = `${name}-${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}-${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}.tar.gz`
      this.backups.unshift({ file, profile: name, size: 180_000 + prof.sessions * 9000, row: { ...prof }, soul: this.souls[name] ?? '' })
      this.list = this.list.filter((x) => x !== prof)
      return this.write({ kind: 'profile.delete', target: `profile ${name}`, before: { name }, after: null, backup: file, undo: { op: 'profileRestore', args: [name, file] } })
    }
    if (m[2] === 'contents' && method === 'GET') {
      const c = CONTENTS[name] || { memory: 0, skills: 0, crons: 0 }
      return { status: 200, body: { name, sessions: prof.sessions, ...c, labels: name === 'support' ? ['Support'] : [] } }
    }
    if (m[2] === 'soul' && method === 'GET') return { status: 200, body: { name, text: this.souls[name] ?? '', locked: name === 'default-ace' } }
    if (m[2] === 'soul' && method === 'PUT') {
      if (name === 'default-ace') return err(403, 'the bot\'s SOUL is kept in Settings → Ace')
      const before = this.souls[name] ?? ''
      if (body.base != null && body.base !== before) return err(409, 'SOUL.md changed since it was loaded; reload it first')
      const text = String(body.text ?? '')
      this.souls[name] = text
      return this.write({ kind: 'soul.set', target: `SOUL of ${name}`, before: { text: before }, after: { text }, undo: { op: 'setSoul', args: [name, before, { base: text }] } })
    }
    return null
  }

  /** Settings → Ace set his model in the background: his row (null = the chats' model, copied once, as on a box). */
  setAce(m: { model: string; provider?: string | null } | null) {
    const ace = this.list.find((x) => x.kind === 'ace')
    const main = this.list.find((x) => x.kind === 'main')
    if (ace) ace.model = m ? { model: m.model, provider: m.provider || null } : main?.model ? { ...main.model } : null
  }

  /** The answer to an /api/hermes/profiles request, or null when it is none of them. `onAce`: Ace's model changed. */
  handle(method: string, p: string, body: Record<string, unknown>, onAce: (m: { model: string; provider: string } | null) => void): { status: number; body: unknown } | null {
    if (p === '/api/hermes/profiles' && method === 'GET') return { status: 200, body: this.view() }
    const life = this.lifecycle(method, p, body)
    if (life) return life
    const m = p.match(/^\/api\/hermes\/profiles\/([^/]+)\/(models|model)$/)
    if (!m) return null
    const prof = this.list.find((x) => x.name === decodeURIComponent(m[1]))
    if (!prof) return { status: 404, body: { error: 'no such profile' } }
    if (m[2] === 'models' && method === 'GET') {
      const o = options(prof.name, prof.model)
      return o ? { status: 200, body: o } : { status: 502, body: { error: `profile ${prof.name} is not served by the gateway` } }
    }
    if (m[2] === 'model' && method === 'PUT') {
      const before = { model: prof.model?.model ?? null, provider: prof.model?.provider ?? null }
      const model = body.model == null ? null : String(body.model).trim()
      if (model != null && !/^[A-Za-z0-9][\w.:/@+-]{0,199}$/.test(model)) return { status: 400, body: { error: 'model: a model id (letters, digits, . : / @ + - _)' } }
      const provider = !('provider' in body) ? before.provider : body.provider == null ? null : String(body.provider).trim() || null
      prof.model = model ? { model, provider } : null
      if (prof.kind === 'ace') onAce(prof.model ? { model: prof.model.model, provider: prof.model.provider || '' } : null)
      const after = { model: prof.model?.model ?? null, provider: prof.model?.provider ?? null }
      return { status: 200, body: { name: prof.name, before, after, ...this.view() } }
    }
    return { status: 405, body: { error: 'method not allowed' } }
  }
}
