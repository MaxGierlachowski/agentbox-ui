// Desktop app: the box's own Chrome in a window of its own (ADR 0059). The window shows the box's page /browser/ from
// a guarded proxy on 127.0.0.1 (desktop-app/src-tauri/src/box_browser.rs); every request and WebSocket of that page
// comes here over a Tauri channel and goes to the box with the app's own iroh client (transport.web.ts), because a
// second iroh endpoint with this device's key would fight the one in this page. The window's page itself gets no IPC.
//
// Messages from the shell: [kind u8][id u32 BE][payload], see `Kind` in box_browser.rs. Answers go back through the
// box_browser_* commands; bodies and WebSocket messages as raw invoke bodies, one after the other per request / socket.
import { useSyncExternalStore } from 'react'
import { Channel, invoke as tauriInvoke } from '@tauri-apps/api/core'
import { t } from './i18n'
import { holdControl, stateForStatus, type BrowserState } from './box-browser'
import { isDesktop } from './desktop.web'
import { irohClient, IROH_ORIGIN } from './transport.web'

const REQUEST = 1, WS_OPEN = 2, WS_TEXT = 3, WS_BINARY = 4, WS_CLOSE = 5, CANCEL = 6, CLOSED = 7

type Session = { requests: Map<number, AbortController>; sockets: Map<number, WebSocket>; release: () => void }
let session: Session | null = null

const decoder = new TextDecoder()
const encoder = new TextEncoder()
/** Errors of a closed session or window are expected: nothing waits for them any more. */
const call = (cmd: string, args?: Record<string, unknown>) => tauriInvoke(cmd, args).catch(() => {})
const raw = (cmd: string, data: Uint8Array, headers: Record<string, string>) => tauriInvoke(cmd, data, { headers }).catch(() => {})

/** The page of the box's browser itself (not its assets): a failed load shows a page of ours instead of a blank one. */
const isPage = (path: string) => /^\/browser\/?(\?|$)/.test(path)

type Failed = Exclude<BrowserState, 'starting' | 'ready'>
const TEXTS: Record<Failed, () => string> = {
  lost: () => t('Die Verbindung zum Browser deiner Agentbox ist weg.'),
  stopped: () => t('Der Browser deiner Agentbox läuft gerade nicht.'),
  forbidden: () => t('Du darfst den Browser dieser Agentbox nicht benutzen.'),
  offline: () => t('Deine Agentbox ist gerade nicht erreichbar. Versuch es gleich noch einmal.'),
}
const escape = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)

/** What the window shows when the box's page does not come: the state in words and a way to try again. No script. */
export function errorPage(state: Failed) {
  const retry = state === 'forbidden' ? '' : `<a href="/browser/">${escape(t('Nochmal versuchen'))}</a>`
  return `<!doctype html><html lang="${escape(document.documentElement.lang || 'de')}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(t('Browser deiner Agentbox'))}</title>`
    + '<style>html{color-scheme:dark}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0b0c;color:#e7e7ea;font:15px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}main{max-width:28rem;padding:2rem;text-align:center}a{display:inline-block;margin-top:1rem;padding:.5rem 1rem;border:1px solid #3a3a40;border-radius:.5rem;color:inherit;text-decoration:none}</style>'
    + `<main><p>${escape(TEXTS[state]())}</p>${retry}</main></html>`
}

async function request(s: Session, id: number, payload: Uint8Array) {
  const { method, path, headers } = JSON.parse(decoder.decode(payload)) as { method: string; path: string; headers: [string, string][] }
  const ctrl = new AbortController()
  s.requests.set(id, ctrl)
  let headSent = false
  let error: string | undefined
  const head = (status: number, h: [string, string][], err?: string) => { headSent = true; return call('box_browser_head', { id, status, headers: h, error: err }) }
  const body = (data: Uint8Array) => raw('box_browser_body', data, { 'x-id': String(id) })
  const page = async (state: Failed) => {
    await head(200, [['content-type', 'text/html; charset=utf-8'], ['cache-control', 'no-store']])
    await body(encoder.encode(errorPage(state)))
  }
  try {
    const client = irohClient()
    if (!client) { await (isPage(path) ? page('offline') : head(0, [], 'offline')); return }
    const res = await client.fetch(IROH_ORIGIN + path, { method, headers, redirect: 'manual', credentials: 'omit', signal: ctrl.signal })
    if (isPage(path) && res.status >= 400) { res.body?.cancel().catch(() => {}); await page(stateForStatus(res.status)); return }
    await head(res.status, [...res.headers])
    if (!res.body || method === 'HEAD') return
    const reader = res.body.getReader()
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      if (value?.byteLength) await body(value)
    }
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    if (headSent) error = message
    else if (isPage(path) && !ctrl.signal.aborted) await page('lost')
    else await head(0, [], message)
  } finally {
    s.requests.delete(id)
    await call('box_browser_end', { id, error })
  }
}

function websocket(s: Session, id: number, payload: Uint8Array) {
  const { path, headers } = JSON.parse(decoder.decode(payload)) as { path: string; headers: [string, string][] }
  const client = irohClient()
  if (!client) { void call('box_browser_ws_failed', { id, status: 0 }); return }
  const protocols = headers.filter(([k]) => k.toLowerCase() === 'sec-websocket-protocol').flatMap(([, v]) => v.split(',').map((p) => p.trim()).filter(Boolean))
  const rest = headers.filter(([k]) => k.toLowerCase() !== 'sec-websocket-protocol')
  let ws: WebSocket
  try { ws = client.websocket(IROH_ORIGIN + path, { protocols, headers: rest }) } catch { void call('box_browser_ws_failed', { id, status: 0 }); return }
  ws.binaryType = 'arraybuffer'
  s.sockets.set(id, ws)
  // One after the other: the shell must see "opened" before the first message, and the messages in order.
  let queue: Promise<unknown> = Promise.resolve()
  const then = (f: () => Promise<unknown>) => { queue = queue.then(f) }
  let opened = false
  ws.onopen = () => { opened = true; then(() => call('box_browser_ws_opened', { id, protocol: ws.protocol || null })) }
  ws.onmessage = (e: MessageEvent) => {
    const text = typeof e.data === 'string'
    const data = text ? encoder.encode(e.data as string) : new Uint8Array(e.data as ArrayBuffer)
    then(() => raw('box_browser_ws_message', data, { 'x-id': String(id), 'x-kind': text ? 'text' : 'binary' }))
  }
  ws.onclose = (e: CloseEvent) => {
    s.sockets.delete(id)
    then(() => opened ? call('box_browser_ws_closed', { id, code: e.code || 1006, reason: e.reason || '' }) : call('box_browser_ws_failed', { id, status: 0 }))
  }
}

function close(ws: WebSocket | undefined, code?: number, reason?: string) {
  if (!ws) return
  try { ws.close(code, reason) } catch { try { ws.close() } catch { /* closed already */ } }
}

function receive(s: Session, m: ArrayBuffer) {
  const view = new DataView(m)
  const kind = view.getUint8(0)
  const id = view.getUint32(1)
  const payload = new Uint8Array(m, 5)
  switch (kind) {
    case REQUEST: void request(s, id, payload); break
    case WS_OPEN: websocket(s, id, payload); break
    case WS_TEXT: s.sockets.get(id)?.send(decoder.decode(payload)); break
    case WS_BINARY: s.sockets.get(id)?.send(payload.slice().buffer); break
    case WS_CLOSE: {
      const { code, reason } = JSON.parse(decoder.decode(payload)) as { code: number; reason: string }
      const ws = s.sockets.get(id)
      s.sockets.delete(id)
      close(ws, code === 1000 || (code >= 3000 && code < 5000) ? code : 1000, reason)
      break
    }
    case CANCEL: s.requests.get(id)?.abort(); s.requests.delete(id); break
    case CLOSED: end(s); break
  }
}

/** Everything of a session ends: requests, sockets and the owner's control. */
function end(s: Session) {
  if (session === s) { session = null; changed() }
  for (const c of s.requests.values()) c.abort()
  for (const ws of s.sockets.values()) close(ws)
  s.requests.clear()
  s.sockets.clear()
  s.release()
}

/** Whether this is the desktop app connected over iroh (the window needs that client). */
export const canOpenBoxBrowserWindow = () => isDesktop && irohClient() !== null

/** Opens the window (or a new one in place of the open one); the owner has control until it closes. */
export async function openBoxBrowserWindow(): Promise<boolean> {
  if (!canOpenBoxBrowserWindow()) return false
  if (session) end(session)
  const s: Session = { requests: new Map(), sockets: new Map(), release: () => {} }
  const channel = new Channel<ArrayBuffer>()
  channel.onmessage = (m) => receive(s, m)
  session = s
  changed()
  s.release = holdControl()
  try {
    await tauriInvoke('box_browser_start', { channel, title: t('Browser deiner Agentbox') })
    return true
  } catch (e) {
    console.warn('[agentbox-ui] box browser:', e)
    end(s)
    return false
  }
}

const watchers = new Set<() => void>()
const changed = () => { for (const w of watchers) w() }
/** Whether the window is open (the owner has control from here): for the settings, which otherwise offer to hand it back. */
export const useBoxBrowserWindowOpen = () => useSyncExternalStore((w) => { watchers.add(w); return () => { watchers.delete(w) } }, () => session !== null)
