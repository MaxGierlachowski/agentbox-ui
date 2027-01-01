// The app's one backend connection, the same on every platform. What carries the requests is a
// platform layer (transport.ts / transport.web.ts):
//
//   - iOS / Android: iroh through the native expo-iroh module (Rust, direct UDP paths, relay fallback),
//   - web remote:   iroh through iroh-fetch (WASM in the browser, same pairing links as the web UI),
//   - desktop/local: plain HTTP to a backend on 127.0.0.1 (the Tauri app's sidecar or a running one),
//   - web, served by the backend: plain fetch on the page's own origin (cookie auth, transport.web.ts),
//   - demo mode:     a stand-in that answers from sample data (demo.ts).
//
// Everything above this file (store, screens) only sees paths like /api/sessions. Behind a reverse proxy
// (an agentbox serves Agentbox below /hermes) an iroh target carries `base`, and every path is sent as
// {base}/api/… (withBase below); the pairing call too, which the agentbox answers itself.
import { cleanBasePath } from '@shared/pairing'
import { MISSING_RIGHT } from '@shared/rights'
import { withBase } from './base-path'
import { t } from './i18n'
import {
  activeTarget, closeTransport, deviceId, deviceName, forgetTarget, isTransportError, loadAccounts, openTransport, openWithKey,
  pageConfig, rememberTarget, saveAccounts, savedTarget, startBuiltInBackend, stopBoxBrowser, type IrohTarget, type Target,
} from './transport'

export type { Target }
export { deviceId, deviceName, loadAccounts, pageConfig, saveAccounts, startBuiltInBackend }

export class Unauthorized extends Error {}
/** No backend connection yet (still connecting, or offline with cached content on screen). */
export class NotConnected extends Error {}
/** The answer belongs to an account that is no longer open: nobody may use it, and there is nothing to tell. */
export class Superseded extends NotConnected {
  constructor() { super('another account is open') }
}
export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string) { super(message) }
}

let missingRight = () => {}
/** Runs when the backend refuses something for want of a right: ours changed since we last asked (lib/people.ts). */
export const onMissingRight = (run: () => void) => { missingRight = run }

export type ConnectionPath = { kind: 'direct' | 'relay' | 'none'; paths: { kind: string; addr: string; selected: boolean; rttMs: number }[] }
export type Gateway = { endpointId: string; relayUrl?: string }

/** What the app needs from a connection: a transport, or the demo mode's stand-in (demo.ts). */
export type Backend = {
  /** How it is reached: iroh endpoint (endpointId) or HTTP base URL (endpointId = the URL). */
  readonly gateway: Gateway
  /** This device's endpoint id (iroh) or a label (HTTP). */
  readonly endpointId: string
  fetch(path: string, init?: { method?: string; json?: unknown; timeoutMs?: number; signal?: AbortSignal }): Promise<{ status: number; ok: boolean; text(): Promise<string>; blob?(): Promise<Blob>; read?(): Promise<Uint8Array | null>; header?(name: string): string | null; cancel(): void }>
  events(path: string, onEvent: (event: string, data: string) => void, onState?: (open: boolean) => void): () => void
  /** Native: writes the body of GET `path` to a file (media cache). */
  download?(path: string, fileUri: string): Promise<{ status: number }>
  /** Web: a URL an <img>/<audio> can load directly (object URL, data URL or tokenised HTTP URL). */
  mediaUrl?(path: string): Promise<string> | string
  connectionInfo(): ConnectionPath | null
  relayProblem(): string | null | undefined
}

let backend: Backend | null = null
export const getBackend = () => backend
/** Demo mode: a stand-in answers instead of a backend (nothing is stored in the keystore). */
export function setDemoBackend(b: (Backend & { close(): void }) | null) {
  if (backend && 'close' in backend && backend !== b) (backend as { close(): void }).close()
  backend = b
}

export { savedTarget, activeTarget }

/** Opens the transport for a target (iroh endpoint or local HTTP backend) and makes it the backend. */
let current: Target | null = null
/** The target of the open connection (its kind: how a refusal is answered, see store.ts). */
export const currentTarget = () => current

// Counts the accounts opened: what an earlier one still answers is dropped (Superseded).
let epoch = 0
/** Before another account opens: no request reaches the last one any more, and its late answers are dropped. */
export function disconnect() {
  // The box's browser belongs to the account that opened it.
  stopBoxBrowser()
  epoch++
  backend = null
  current = null
}

export async function connect(target: Target, timeoutMs = 20_000) {
  const at = epoch
  const opened = await openTransport(target, timeoutMs)
  if (at !== epoch) throw new Superseded()
  current = target
  backend = target.kind === 'http' || target.kind === 'origin' ? opened : withBase(opened, cleanBasePath(target.base))
  return backend
}

/** One request with the one-time key of an invitation, which reaches nothing but joining. No account may be open meanwhile. */
export async function askWithKey(target: IrohTarget, key: string, path: string, json: unknown) {
  try {
    const box = withBase(await openWithKey(target, key, 20_000), cleanBasePath(target.base))
    const res = await box.fetch(path, { method: 'POST', json, timeoutMs: 30_000 })
    return { status: res.status, body: JSON.parse((await res.text()) || '{}') as unknown }
  } finally { await closeTransport().catch(() => {}) }
}

export const rememberGateway = rememberTarget

/** Forgets the paired backend. The device identity stays (pairing again keeps the same device id). */
export async function forgetGateway() {
  await forgetTarget()
  disconnect()
  await closeTransport().catch(() => {})
}

/** JSON API call. 401 / 403 (the backend refuses this device) → Unauthorized; a missing right is an ApiError. */
export async function api<T = unknown>(path: string, init: { method?: string; json?: unknown; timeoutMs?: number; signal?: AbortSignal } = {}): Promise<T> {
  if (!backend) throw new NotConnected('not connected')
  const at = epoch
  const own = <R>(answer: Promise<R>) => answer.finally(() => { if (at !== epoch) throw new Superseded() })
  const res = await own(backend.fetch(path, { method: init.method, json: init.json, timeoutMs: init.timeoutMs, signal: init.signal }))
  if (res.status === 401 || res.status === 403) { res.cancel(); throw new Unauthorized('unauthorized') }
  const text = await own(res.text())
  let body: unknown = {}
  try { body = text ? JSON.parse(text) : {} } catch { body = { error: text.slice(0, 200) } }
  if (!res.ok) {
    const { error, code, reason, json } = body as { error?: string; code?: string; /** Signing in. */ reason?: string; json?: { code?: string; message?: string } } // `json`: an agentbox route (/api/box/…)
    if ((code ?? json?.code) === MISSING_RIGHT) {
      missingRight()
      throw new ApiError(t('Das darfst du in diesem Team nicht. Frag, wer das Team verwaltet.'), res.status, MISSING_RIGHT)
    }
    throw new ApiError(error || json?.message || `HTTP ${res.status}`, res.status, code ?? json?.code ?? reason)
  }
  return body as T
}

export const isNetworkError = (e: unknown) => e instanceof NotConnected || isTransportError(e)

export { cachedMediaFile, clearMedia, mediaFile, pruneMedia } from './media'
