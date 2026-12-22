// Settings → Agents of the demo (ADR 0040): a Hermes home with the main profile, Ace's, three bots and a leftover
// from the rename to Ace. Each profile answers its own model list (the main one lists claude-opus-5-6, which
// Hermes' static catalog does not know yet); the leftover answers 502 like a profile the gateway does not serve,
// so its row offers the custom id only. A change is kept in memory and read back like the backend does.
import type { AgentProfile, AgentProfilesView, ModelOptions } from '@shared/types'
import { lang } from './i18n'

const L = (en: string, de: string) => (lang === 'de' ? de : en)
const H = 3600

function profiles(now: number): AgentProfile[] {
  return [
    { name: 'default', kind: 'main', title: null, description: L('Your everyday assistant on this box.', 'Dein Alltagsassistent auf dieser Box.'), model: { model: 'claude-opus-5-6', provider: 'anthropic' }, sessions: 214, lastActive: now - 600 },
    { name: 'default-ace', kind: 'ace', title: null, description: L('You are Ace, the system bot of an Agentbox UI board.', 'Du bist Ace, der System-Bot eines Agentbox-UI-Boards.'), model: { model: 'claude-sonnet-5-5', provider: 'anthropic' }, sessions: 38, lastActive: now - 2 * H },
    { name: 'support', kind: 'bot', title: 'Support', description: L('Answers tickets and drafts replies.', 'Beantwortet Tickets und entwirft Antworten.'), model: { model: 'claude-sonnet-5-5', provider: 'anthropic' }, sessions: 51, lastActive: now - 5 * H },
    { name: 'data', kind: 'bot', title: 'Data', description: L('Builds the weekly numbers report.', 'Baut den wöchentlichen Zahlenbericht.'), model: { model: 'google/gemini-2.5-pro', provider: 'openrouter' }, sessions: 12, lastActive: now - 26 * H },
    { name: 'infra', kind: 'bot', title: 'Infra', description: L('Watches deploys and disk space.', 'Beobachtet Deploys und Plattenplatz.'), model: { model: 'claude-haiku-5-5', provider: 'anthropic' }, sessions: 7, lastActive: now - 3 * 24 * H },
    { name: 'default-mat', kind: 'unused', title: null, description: null, model: null, sessions: 0, lastActive: null },
  ]
}

function options(name: string, current: AgentProfile['model']): ModelOptions | null {
  if (name === 'default-mat') return null
  const anthropic = { slug: 'anthropic', name: 'Anthropic', models: ['claude-opus-5-6', 'claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'] }
  const openrouter = { slug: 'openrouter', name: 'OpenRouter', models: ['google/gemini-2.5-pro', 'openai/gpt-5'] }
  return { current: current ? { model: current.model, provider: current.provider } : null, providers: name === 'infra' ? [anthropic] : [anthropic, openrouter] }
}

export class DemoAgents {
  private list = profiles(Math.floor(Date.now() / 1000))

  view(): AgentProfilesView { return { served: 'default', ace: 'default-ace', profiles: this.list.map((p) => ({ ...p })) } }

  /** The answer to an /api/hermes/profiles request, or null when it is none of them. `onAce`: Ace's model changed. */
  handle(method: string, p: string, body: Record<string, unknown>, onAce: (m: { model: string; provider: string } | null) => void): { status: number; body: unknown } | null {
    if (p === '/api/hermes/profiles' && method === 'GET') return { status: 200, body: this.view() }
    const m = p.match(/^\/api\/hermes\/profiles\/([^/]+)\/(models|model)$/)
    if (!m) return null
    const prof = this.list.find((x) => x.name === decodeURIComponent(m[1]))
    if (!prof) return { status: 404, body: { error: 'no such Hermes profile' } }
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
