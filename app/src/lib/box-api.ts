// The box behind the app (agentbox: docs/plan/v1-interfaces.md, "Box API for agentbox-ui"): what the setup with Ace
// and the settings of the box read and change below /api/box/. The types are the parts of agentbox's contract used here.
import { useCallback, useEffect, useRef, useState } from 'react'
import { MISSING_RIGHT } from '@shared/rights'
import { parseRule } from './ace-rules'
import { boxText } from './box-text'
import { api, ApiError, isNetworkError, Unauthorized } from './connection'
import { lang, t } from './i18n'
import { toast, useStore } from './store'

export type SetupId = 'ai' | 'you' | 'repos' | 'accounts' | 'toolkit' | 'soul' | 'routines' | 'browser' | 'devices'
export type SetupArea = { id: SetupId; done: boolean; later: boolean; card: boolean; names: string[] }
export type Selection = { skills: string[]; mcps: string[]; clis: string[] }
/** The setup's steps as the box saves them in `completed`. */
export type BoxStep = 'ai' | 'role' | 'toolkit' | 'soul' | 'accounts' | 'repos' | 'browser'
export type Onboarding = {
  completed: BoxStep[]; later: SetupId[]; dismissed: SetupId[]
  name: string; roles: string[]; about: string; language: string; timezone: string
  selection: Selection; introSeen: boolean; finishedAt: string | null
  /** Websites that fit the owner's work, to sign in to in the box's browser. */
  suggestedSites?: string[]
}
export type KeyProvider = 'anthropic' | 'openai' | 'openrouter'
export type AiStatus = {
  accounts: { slug: string; label: string; status: 'pending' | 'ready' | 'error'; email: string | null; message: string | null; isDefault: boolean }[]
  apiKeys: { provider: KeyProvider; set: boolean; last4: string | null }[]
  hermes: { source: 'claude-account' | 'api-key' | 'none'; provider: string | null; model: string | null; ready: boolean; message: string | null }
  models: Record<string, string[]>
  /** The model of a provider when the owner does not choose one. */
  defaultModels?: Record<string, string>
  planForAce: 'shared' | 'settings' | 'never'
}
export type LoginFlow = {
  flowId: string; url: string | null; code: string | null; needsPaste: boolean
  state: 'starting' | 'waiting' | 'done' | 'error' | 'cancelled'; message: string | null; user: string | null
  /** What a program asks right now, see lib/programs.ts. */
  question?: { id: string; text: string; options: string[]; /** There are more than these. */ more: boolean; secret: boolean } | null
  /** The page answers to the box itself: it is open in the box's browser. */
  inBox?: boolean
}
export type CatalogHit = { id: string; kind: 'skill' | 'mcp' | 'cli'; name: string; summary: string; needsAuth: boolean; reason: string | null; installed: boolean }
export type ToolkitState = {
  selection: Selection; installed: Selection; connected: string[]
  issues: { id: string; name: string; state: 'failed' | 'waiting'; message: string }[]
  run: { id: string; done: number; total: number; current: string | null } | null
}
export type Cli = { id: 'gh' | 'glab'; installed: boolean; authed: boolean; user: string | null; host: string; flow?: LoginFlow | null }
export type GitHost = 'github.com' | 'gitlab.com'
export type KeyHost = GitHost | 'bitbucket.org'
export type Ssh = { publicKey: string | null; registered: Record<KeyHost, boolean>; /** After a check: false when the host did not answer. Older boxes leave it out. */ reachable?: boolean }
export type RemoteRepo = { fullName: string; sshUrl: string; description: string | null; pushedAt: string | null; private: boolean; cloned: boolean }
export type Workflow = { name: string; prompt: string; repeat: 'daily' | 'weekdays' | 'weekly' | 'monthly'; time: string; active: boolean; /** The weekday of a weekly one, 0 is Sunday; left out: Monday. */ day?: number; /** All of them. Boxes that know only one leave it out of their list. */ days?: number[]; /** The apps it needs that nobody signed in to. */ missing?: string[] }
export type BoxDevice = { id: string; name: string; createdAt: string; lastSeenAt: string | null; /** False: from before the team, nobody has said yet that it is theirs. */ confirmed?: boolean }
export type Pairing = { code: string; expiresAt: string; pwaLink: string; /** For another computer with agentbox. */ connectCommand: string }
/** `steps`: the things it does one after the other, e.g. repositories, as far as it began them. Older boxes leave it out. */
export type Run = { id: string; status: 'running' | 'succeeded' | 'failed' | 'cancelled'; steps?: { name: string; state: 'running' | 'done' | 'failed' }[] }
/** A skill or connector as the search shows it. `community`: anybody may have made it. */
export type Found = CatalogHit & { trust: 'verified' | 'community' | 'own'; publisher: string | null; installs: number | null; blocked: string | null }
/** Who can have skills: Ace, or the coding agents in one repository on the box. */
export type SkillTarget = {
  id: string; name: string; kind: 'web' | 'app' | 'api' | 'infra' | 'data' | 'library' | 'docs' | 'other' | null; tech: string[]
  /** The box still looks at what is in it. */
  reading: boolean
  suggested: string[]; selected: string[]; saved: boolean
}
export type SkillsTable = { skills: Found[]; targets: SkillTarget[] }
export type GuideItem =
  | { id: string; kind: 'user' | 'assistant' | 'error' | 'note'; text: string }
  | { id: string; kind: 'question'; text: string; options: string[]; answer: string | null }
  | { id: string; kind: 'approval'; command: string; choices: string[]; answer: string | null }
  | { id: string; kind: 'tool' | 'panel' }
export type Guide = { items: GuideItem[]; busy: boolean; restarting: boolean }

/** The way in from outside. `away`: the own relay does not work, the box uses the public ones for now. */
export type RelaySettings = { managed: boolean; url: string | null; hasToken: boolean; state: 'connected' | 'connecting' | 'away' }
export type RelayCheck = 'ok' | 'unreachable' | 'refused'

const query = (input?: object) => (input ? `?data=${encodeURIComponent(JSON.stringify({ json: input }))}` : '')
export const boxGet = <T>(route: string, input?: object) => api<{ json: T }>(`/api/box/${route}${query(input)}`).then((r) => r.json)
/** A change; installs, sign ins and tests on the box may take a while. */
export const boxPost = <T = { ok: boolean }>(route: string, input?: object, timeoutMs = 90_000) =>
  api<{ json: T }>(`/api/box/${route}`, { method: 'POST', json: input ? { json: input } : {}, timeoutMs }).then((r) => r.json)

/** What went wrong, for people. The box's own words only where it refused an input. */
export function errorText(e: unknown): string {
  if (e instanceof Unauthorized) return t('Deine Anmeldung ist abgelaufen. Lade die Seite neu und melde dich wieder an.')
  if (isNetworkError(e)) return t('Deine Agentbox ist gerade nicht erreichbar. Versuch es gleich noch einmal.')
  if (e instanceof ApiError && e.status === 400 && !e.message.startsWith('HTTP')) return boxText(e.message, lang)
  if (e instanceof ApiError && e.code === MISSING_RIGHT) return e.message
  return t('Das hat nicht geklappt. Versuch es noch einmal.')
}

/**
 * Reads a route, again every `pollMs` while given. `data` stays undefined off a box and until it is loaded; a failed
 * reload keeps what is shown. `old`: a box from before this route.
 */
export function useBox<T>(route: string | null, input?: object, pollMs?: number) {
  const onBox = useStore((s) => s.backend?.install === 'agentbox')
  const [state, setState] = useState<{ data?: T; error?: string; old?: boolean }>({})
  const key = onBox && route ? route + query(input) : null
  const latest = useRef(key)
  latest.current = key
  const reload = useCallback(async () => {
    if (!key) return
    try {
      const data = await boxGet<T>(key)
      if (latest.current === key) setState({ data })
    } catch (e) {
      if (latest.current !== key) return
      if (e instanceof ApiError && e.status === 404) setState({ old: true })
      else setState((s) => ({ ...s, error: errorText(e) }))
    }
  }, [key])
  useEffect(() => { setState({}); reload() }, [reload])
  useEffect(() => {
    if (!pollMs) return
    const timer = setInterval(reload, pollMs)
    return () => clearInterval(timer)
  }, [reload, pollMs])
  const setData = (data: T) => setState({ data })
  return { ...state, /** Not a box: nothing is asked. */ off: !key, reload, setData }
}

/** Boxes before 0.1.0-rc.16 take 300 characters a rule: those get the short sentences alone. */
export async function saveRules(rules: string[]) {
  const post = (list: string[]) => boxPost<{ rules: string[] }>('soul/saveRules', { rules: list })
  try { return await post(rules) } catch (e) {
    if (!(e instanceof ApiError && e.status === 400) || rules.every((rule) => rule.length <= 300)) throw e
    return post(rules.map((rule) => (rule.length > 300 ? parseRule(rule).title : rule)))
  }
}

/** Runs a change; a failure shows as a toast. */
export async function tryBox<T>(change: Promise<T>): Promise<T | undefined> {
  try { return await change } catch (e) { toast(errorText(e), 'error') }
}
