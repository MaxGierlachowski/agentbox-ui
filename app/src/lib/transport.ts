// Native transport (iOS / Android): iroh through the expo-iroh module. The web build uses
// transport.web.ts instead (Metro picks the .web file for the web platform).
//
// Stored in the platform keystore (expo-secure-store → Android Keystore / iOS Keychain):
//   - the gateway (endpoint id + relay hint) this app is paired with,
//   - the accounts: every gateway it is paired with (accounts.ts), the one above is the open one,
//   - this device's iroh secret key, so its endpoint id (what the gateway allow-lists) never changes.
import * as SecureStore from 'expo-secure-store'
import { BoxBrowserProxy, canHandOver, handOver, IrohBackend, IrohError } from 'expo-iroh'
import { Platform } from 'react-native'
import type { Backend } from './connection'
import type { Account } from './accounts'
import { nativeDeviceName } from './device-name'

/** Where the backend is. Native apps only reach it over iroh. */
/** base: path prefix of the backend behind a reverse proxy (e.g. /hermes on an agentbox), see connection.ts. */
export type IrohTarget = { kind?: 'iroh'; endpointId: string; relayUrl?: string; relayToken?: string; base?: string }
export type Target = IrohTarget | { kind: 'http'; baseUrl: string; token: string } | { kind: 'origin' }
/** Only the web build can be served by a backend (transport.web.ts). */
export const pageConfig = null as import('./page-config').PageConfig | null

const GATEWAY_KEY = 'hermes-ui.gateway'
const ACCOUNTS_KEY = 'hermes-ui.accounts'
const SECRET_KEY = 'hermes-ui.iroh-secret-key'

export async function savedTarget(): Promise<Target | null> {
  try { return JSON.parse((await SecureStore.getItemAsync(GATEWAY_KEY)) || 'null') } catch { return null }
}
/** Native: nothing besides the saved pairing (the desktop shell provides a local backend). */
export const activeTarget = savedTarget

export async function rememberTarget(target: Target) {
  await SecureStore.setItemAsync(GATEWAY_KEY, JSON.stringify(target))
}
export async function forgetTarget() {
  await SecureStore.deleteItemAsync(GATEWAY_KEY)
}

export async function loadAccounts(): Promise<Account[]> {
  try { return JSON.parse((await SecureStore.getItemAsync(ACCOUNTS_KEY)) || '[]') } catch { return [] }
}
export const saveAccounts = (accounts: Account[]) => SecureStore.setItemAsync(ACCOUNTS_KEY, JSON.stringify(accounts))

let openedWith: string | undefined
/** A relay with an access key has to be named when the endpoint is made. */
const ownRelay = (t: { relayUrl?: string; relayToken?: string }) => (t.relayToken ? { relayUrl: `${t.relayUrl},n0`, relayToken: t.relayToken } : {})

/** This device's endpoint id: a box lets it in before the first connection (lib/signin.ts). */
export async function deviceId(): Promise<string> {
  const saved = await SecureStore.getItemAsync(SECRET_KEY)
  const { endpointId, secretKey } = await IrohBackend.identity(saved)
  if (secretKey !== saved) await SecureStore.setItemAsync(SECRET_KEY, secretKey)
  return endpointId
}

/** Reaches a box with the one-time key of an invitation instead of this device's own. Ends the open connection; end this one with closeTransport. */
export async function openWithKey(target: IrohTarget, key: string, timeoutMs: number): Promise<Backend> {
  await IrohBackend.close()
  openedWith = undefined
  return IrohBackend.connect({ endpointId: target.endpointId, relayUrl: target.relayUrl }, { ...ownRelay(target), secretKey: key, timeoutMs, lazy: true })
}

/** Creates the endpoint (with the stored identity) and dials the gateway. */
export async function openTransport(target: Target, timeoutMs: number): Promise<Backend> {
  if (target.kind === 'http' || target.kind === 'origin') throw new Error('HTTP backends are only supported on the desktop and web builds')
  const gateway = { endpointId: target.endpointId, relayUrl: target.relayUrl }
  const t0 = Date.now()
  const secretKey = await SecureStore.getItemAsync(SECRET_KEY)
  // The endpoint is made once: with another access key, anew.
  if (target.relayToken !== openedWith) await IrohBackend.close()
  openedWith = target.relayToken
  const b = await IrohBackend.connect(gateway, { ...ownRelay(target), secretKey, timeoutMs, lazy: true })
  const t1 = Date.now()
  if (b.secretKey !== secretKey) await SecureStore.setItemAsync(SECRET_KEY, b.secretKey)
  // Dial now, but don't fail here: requests redial, and the board shows "offline" meanwhile.
  try { await b.dial(timeoutMs) } catch { /* reported by the first request */ }
  // One log line per connect (logcat tag ReactNativeJS): endpoint setup, dial, and the path it took.
  const path = b.connectionInfo()
  console.log(`[agentbox-ui] iroh endpoint ${t1 - t0} ms, dial ${Date.now() - t1} ms, path ${path?.kind ?? 'none'}${path?.paths.find((p) => p.selected) ? ` ${path.paths.find((p) => p.selected)!.rttMs.toFixed(1)} ms rtt` : ''}`)
  return b
}

export const closeTransport = () => IrohBackend.close()

// The box's browser page (ADR 0059): a proxy on 127.0.0.1 inside the Rust client, for the browser screen's webview.
const browserEnds = new Set<() => void>()
/** This build can show it (an app from before it cannot). */
export const canShowBoxBrowser = BoxBrowserProxy.available
/** Starts the proxy to the box's page; resolves with the URL the webview opens first (it holds the secret: no logs). */
export const startBoxBrowser = (t: IrohTarget) => BoxBrowserProxy.start({ endpointId: t.endpointId, relayUrl: t.relayUrl })
/** Ends the proxy (the screen closes it when it goes or loads again). */
export const closeBoxBrowser = () => BoxBrowserProxy.stop()
/** Ends it and an open browser screen closes: before another account opens, on sign-out. */
export function stopBoxBrowser() {
  closeBoxBrowser()
  browserEnds.forEach((end) => end())
}
export const onBoxBrowserEnd = (end: () => void) => { browserEnds.add(end); return () => { browserEnds.delete(end) } }
/** One message to a car that shows its QR code (ADR 0057); null: this build cannot (an app from before it). */
export const canReachCar = canHandOver
export const handOverToCar = (car: { endpointId: string; relayUrl?: string }, message: string, timeoutMs: number) => handOver(car, message, timeoutMs)
export const isTransportError = (e: unknown) => e instanceof IrohError
export const deviceName = () => nativeDeviceName(Platform.OS, { isPad: Platform.OS === 'ios' && Platform.isPad, model: Platform.OS === 'android' ? (Platform.constants as { Model?: string }).Model : '' })

/** Desktop only (transport.web.ts); native apps have no built-in backend. */
export async function startBuiltInBackend(): Promise<Target> { throw new Error('not available') }
