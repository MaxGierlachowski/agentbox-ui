// Signing in with a mail address or username and a password (agentbox ADR 0026): at Agentbox Cloud, or at a box of
// one's own. Plain HTTPS to the server, never through an open connection. It answers how to reach the box, which has
// let this device in by then; from then on everything goes over iroh (connectBox in store.ts). Nothing here is kept.
// No platform imports, so node --test runs it (app/test/signin.test.ts).
import { sha256 } from '@noble/hashes/sha2.js'

export type Server = { /** What somebody types: a host name, with a port if it has one. */ host: string; name: string; kind: 'cloud' | 'box' }
export type Device = { irohId: string; name: string; kind: 'phone' | 'laptop' | 'other' }
export type Connection = { name: string; endpointId: string; base: string; relay: { url: string; token?: string } | null }
export type Entered = { person: { id: string; name: string }; box: Connection }
/** A box of the Cloud. `ticket` lets this device in, once, within five minutes; null while the box is being made. */
export type CloudBox = { id: string; name: string; team: string; host: string; ready: boolean; ticket: string | null }
export type CloudAnswer = { person: { name: string }; boxes: CloudBox[] }
export type BrowserStart = { id: string; code: string; url: string; expiresAt: string }

/** Why it did not work: the server's own reasons, `unreachable` (no answer), `other` (no Agentbox answers there), `failed` (anything else). */
export type Reason = 'password' | 'browser' | 'wait' | 'suspended' | 'other_person' | 'update' | 'ticket' | 'unreachable' | 'other' | 'failed'
const REASONS = new Set<string>(['password', 'browser', 'wait', 'suspended', 'other_person', 'update', 'ticket'])
export const asReason = (value: unknown): Reason => (typeof value === 'string' && REASONS.has(value) ? (value as Reason) : 'failed')
export class SignInError extends Error {
  readonly reason: Reason
  /** `wait`: seconds until the next try counts. */
  readonly retryAfter: number
  constructor(reason: Reason, retryAfter = 0) { super(reason); this.reason = reason; this.retryAfter = retryAfter }
}

/** The server a build signs in at unless somebody enters another one; a build without it starts with an empty field. */
const preset = process.env.EXPO_PUBLIC_SIGNIN_SERVER
export const PRESET: Server | null = preset ? { host: preset, name: process.env.EXPO_PUBLIC_SIGNIN_NAME || 'Agentbox Cloud', kind: 'cloud' } : null

const LOCAL = /^(localhost|127\.0\.0\.1)(:\d+)?$/
/** "https://Box.Example.org/path" → "box.example.org". Null for what cannot be a server: also http://, a password would go out in the clear. */
export function serverHost(input: string): string | null {
  const text = input.trim().toLowerCase()
  const host = text.replace(/^https:\/\//, '').replace(/^http:\/\/(?=(localhost|127\.0\.0\.1)(:|\/|$))/, '').replace(/[/?#].*$/, '')
  return LOCAL.test(host) || /^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z0-9-]*[a-z0-9](:\d{1,5})?$/.test(host) ? host : null
}
/** Only a server on this very machine (development) goes without TLS. */
export const serverUrl = (host: string) => `${LOCAL.test(host) ? 'http' : 'https'}://${host}`

async function ask<T>(host: string, path: string, json?: unknown): Promise<{ status: number; body: T }> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 25_000)
  try {
    const res = await fetch(serverUrl(host) + path, {
      ...(json !== undefined && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(json) }),
      // A redirect would carry the password to another host.
      credentials: 'omit', redirect: 'error', signal: ctrl.signal,
    }).catch(() => { throw new SignInError('unreachable') })
    const body = (await res.json().catch(() => null)) as (T & { reason?: unknown }) | null
    if (res.ok && body) return { status: res.status, body }
    if (res.status >= 502) throw new SignInError('unreachable')
    throw new SignInError(asReason(body?.reason), Number(res.headers.get('retry-after')) || 0)
  } finally { clearTimeout(timer) }
}

/** What answers at this address. */
export async function lookUp(host: string): Promise<Server> {
  const { body } = await ask<{ v?: number; kind?: string; name?: string }>(host, '/.well-known/agentbox')
    .catch((e) => { throw e instanceof SignInError && e.reason === 'failed' ? new SignInError('other') : e })
  if (body.v !== 1 || (body.kind !== 'cloud' && body.kind !== 'box')) throw new SignInError('other')
  return { host, kind: body.kind, name: String(body.name || host) }
}

/** A box answers with itself, the Cloud with all boxes this person may use. */
export const signIn = async (host: string, login: string, password: string, device: Device) =>
  (await ask<Entered | CloudAnswer>(host, '/api/signin', { login: login.trim(), password, device })).body

/** Has the edge in front of a Cloud box let this device in. */
export const enterBox = async (box: CloudBox) => (await ask<Entered>(box.host, '/.edge/device', { ticket: box.ticket })).body

const base64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
/** Only who knows `verifier` can fetch the answer: a request somebody else started is of no use to them. */
export const challengeOf = (verifier: string) => base64url(sha256(new TextEncoder().encode(verifier)))

/** Signing in in the browser, for a second factor, a passkey or an account without a password. `verifier`: 43 to 128 random characters. */
export const startInBrowser = async (host: string, device: Device, verifier: string) =>
  (await ask<BrowserStart>(host, '/api/signin/start', { device, challenge: challengeOf(verifier) })).body
/** Null until somebody has confirmed it in the browser. */
export async function finishInBrowser(host: string, id: string, verifier: string): Promise<CloudAnswer | null> {
  const { status, body } = await ask<CloudAnswer>(host, '/api/signin/finish', { id, verifier })
  return status === 202 ? null : body
}
