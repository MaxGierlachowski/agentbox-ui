// Finding, connecting and installing apps and skills on the box (agentbox: docs/plan/v1-interfaces.md, `catalog/find`,
// `catalog/look` and `toolkit/*`): the types used here and the calls behind components/library/Finder.tsx.
import { useEffect, useState } from 'react'
import { boxGet, boxPost, errorText, type Found, type Run, type ToolkitState } from './box-api'
import { boxText } from './box-text'
import { ApiError } from './connection'
import { lang, t } from './i18n'
import type { OwnServer } from './mcp-paste'

export type FinderKind = 'mcps' | 'skills'
/** `verified`: picked and tried by Agentbox; `community`: from a public directory; `own`: entered by the owner. */
export type { Found }
export type Trust = Found['trust']
export type Target = 'ace' | 'agents' | `profile:${string}`
export type Key = { name: string; about: string | null; secret: boolean; required: boolean; helpUrl: string | null }
export type FoundDetail = Found & {
  /** Stands for exactly this version; the box installs a community entry only with it. */
  accept: string | null
  version: string | null; installedVersion: string | null; targets: Target[]
  runs: string | null; keys: Key[]; signIn: boolean; text: string | null; files: string[]
  /** Signing in goes through Agentbox's own app at the service, in any browser of the owner. Older boxes leave it out. */
  viaCloud?: boolean
  /** The service only lets Claude Code in, so the coding agents can use it and Ace cannot. Older boxes leave it out. */
  agentsOnly?: boolean
}
/** An app that fits the owner's work; `repo` is the repository that uses it already. */
export type FittingApp = Found & { repo: string | null }
export type Connection = {
  id: string; name: string; summary: string; trust: Trust; state: 'connected' | 'login' | 'key' | 'error' | 'checking'; message: string | null
  signIn: boolean; targets: Target[]; tools: string[]; runs: string; version: string | null; publisher: string | null
}

const SEARCH_DELAY_MS = 320
type Result = { q: string; hits?: Found[]; offline?: boolean; error?: string; old?: boolean }

/** What fits `text`; without one, everything Agentbox itself offers, the popular ones first. Asks again when `changes` counts up. */
export function useFound(kind: FinderKind, text: string, changes: number) {
  const q = text.trim()
  const [round, setRound] = useState(0)
  const [result, setResult] = useState<Result>()
  useEffect(() => {
    let gone = false
    const timer = setTimeout(() => {
      boxGet<{ hits: Found[]; offline: boolean }>('catalog/find', { q, kind: kind === 'mcps' ? 'mcp' : 'skill' }).then(
        (r) => { if (!gone) setResult({ q, ...r }) },
        (e) => { if (!gone) setResult({ q, old: e instanceof ApiError && e.status === 404, error: errorText(e) }) },
      )
    }, q ? SEARCH_DELAY_MS : 0)
    return () => { gone = true; clearTimeout(timer) }
  }, [q, kind, round, changes])
  return { ...result, busy: result?.q !== q, reload: () => setRound((n) => n + 1) }
}

/** An install that did not work, with the box's own words for "Details". */
export class NotInstalled extends Error {}

async function untilDone(runId: string, id: string) {
  while ((await boxGet<Run>('runs/get', { id: runId })).status === 'running') await new Promise((next) => setTimeout(next, 700))
  const issue = (await boxGet<ToolkitState>('toolkit/get')).issues.find((i) => i.id === id && i.state === 'failed')
  if (issue) throw new NotInstalled(boxText(issue.message, lang))
}
export type Install = { id: string; accept?: string | null; env?: Record<string, string>; targets?: Target[] }
export async function install({ id, accept, env, targets }: Install) {
  const run = await boxPost<Run>('toolkit/apply', { add: [id], ...(accept && { accept: { [id]: accept } }), ...(env && { env: { [id]: env } }), ...(targets && { targets: { [id]: targets } }) })
  await untilDone(run.id, id)
}
export async function uninstall(id: string) {
  await untilDone((await boxPost<Run>('toolkit/apply', { add: [], remove: [id] })).id, id)
}
export async function addServer(input: { name: string; server: OwnServer; secrets: Record<string, string>; targets?: Target[] }) {
  const { id, run } = await boxPost<{ id: string; run: Run }>('toolkit/addServer', { ...input, accept: true })
  await untilDone(run.id, id)
  return id
}
/** Asks the service now; a program may take a while to start. */
export const check = (id: string) => boxPost<Connection>('toolkit/check', { id })

/** Apps that want an own app registered with them first: signing in in the box's browser is the easier way. */
export const WEBSITE: Record<string, string> = {
  'mcp.gmail': 'https://accounts.google.com/', 'mcp.google-calendar': 'https://accounts.google.com/', 'mcp.google-drive': 'https://accounts.google.com/',
  'mcp.slack': 'https://slack.com/signin', 'mcp.figma': 'https://www.figma.com/login',
}

/** "POSTHOG_API_KEY" → "Posthog API Key". */
export const keyLabel = (name: string) => name.split(/[_-]/).filter(Boolean).map((w) => (/^(API|URL|ID|URI)$/i.test(w) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1).toLowerCase())).join(' ')
/** "create_issue" → "create issue". */
export const toolLabel = (name: string) => name.replace(/[_-]+/g, ' ').trim()
export const targetName = (target: { id: Target; name: string }) => (target.id === 'agents' ? t('Coding Agents') : target.name)
