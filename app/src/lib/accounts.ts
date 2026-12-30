// The accounts of this device (ADR 0049): every Agentbox it is signed in to, by its address. One is open at a
// time; the transport's saved target says which. Stored next to it (transport.ts), switched in store.ts.
// Only type imports besides hash: unit-tested with node --test (app/test/accounts.test.ts).
import type { Target } from './transport'
import { hash } from './hash.ts'

/** `server`: where this device signed in to it with a password (lib/signin.ts). */
export type Account = { id: string; name: string; target: Target; server?: string }

export const ACCOUNT_NAME_MAX = 40
export const cleanName = (name: string) => name.replace(/\s+/g, ' ').trim().slice(0, ACCOUNT_NAME_MAX)

/** The same backend is the same account, whatever relay or token it is reached with. */
export function accountId(t: Target): string {
  if (t.kind === 'origin') return hash('origin')
  return hash(t.kind === 'http' ? `http:${t.baseUrl}` : `iroh:${t.endpointId}${t.base ?? ''}`)
}

/** "Agentbox", then "Agentbox 2" …: the first name no other account has. */
function freeName(accounts: Account[]) {
  const taken = new Set(accounts.map((a) => a.name))
  let n = 1
  while (taken.has(n === 1 ? 'Agentbox' : `Agentbox ${n}`)) n++
  return n === 1 ? 'Agentbox' : `Agentbox ${n}`
}

/** Whether nobody has picked this name: it only says "Agentbox", or a web address. */
export const isDefaultName = (name = '') => !name || /^Agentbox( \d+)?$/.test(name) || name === cleanName(globalThis.location?.hostname ?? '')

/** Adds an account, or updates how a known one is reached (it keeps its name unless a new one is given). */
export function upsertAccount(accounts: Account[], target: Target, name = ''): Account[] {
  const id = accountId(target)
  const known = accounts.find((a) => a.id === id)
  const next: Account = { ...known, id, target, name: cleanName(name) || known?.name || freeName(accounts) }
  return known ? accounts.map((a) => (a.id === id ? next : a)) : [...accounts, next]
}

/** Where an account lives, for telling two apart: the host, or the start of the box id. */
export function accountAddress(t: Target): string {
  if (t.kind === 'origin') return ''
  return t.kind === 'http' ? t.baseUrl.replace(/^https?:\/\//, '') : `${t.endpointId.slice(0, 8)}…`
}

/** A notification's route with the account it belongs to: a tap opens it there (nav.ts openTarget). */
export const withAccount = (url: string, id: string | null) => (id ? `${url}?account=${id}` : url)
export const accountOf = (url: string) => url.match(/[?&]account=([a-z0-9]+)/)?.[1] ?? null
