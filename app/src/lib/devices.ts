// Settings → Devices (ADR 0048): the paired devices, pairing a new one, renaming and removing. The live events
// `devices`, `pairing` and `remote` come from the store's event stream (store.ts) through emitDevicesEvent,
// without an import cycle between the two.
import { useEffect, useState } from 'react'
import type { Device, PairingCode, PairingEvent, RemoteInfo, RemoteState } from '@shared/types'
import { api, ApiError, Unauthorized } from './connection'
import { deviceLocale, t } from './i18n'

type DevicesEvent = { name: 'devices'; data: Device[] } | { name: 'pairing'; data: PairingEvent } | { name: 'remote'; data: RemoteState }
const listeners = new Set<(e: DevicesEvent) => void>()
export const onDevicesEvent = (fn: (e: DevicesEvent) => void) => { listeners.add(fn); return () => { listeners.delete(fn) } }
export const emitDevicesEvent = (e: DevicesEvent) => listeners.forEach((l) => l(e))

export const loadRemote = () => api<RemoteInfo>('/api/remote')
export const createPairing = () => api<PairingCode>('/api/pair', { method: 'POST' })
export const cancelPairing = (id: string) => api<{ cancelled: boolean }>(`/api/pair/${id}`, { method: 'DELETE' })
export const pairingOpen = (id: string) => api<{ open: boolean }>(`/api/pair/${id}`)
export const renameDevice = (id: string, name: string) => api<{ device: Device; devices: Device[] }>(`/api/devices/${encodeURIComponent(id)}`, { method: 'PATCH', json: { name } })
export const removeDevice = (id: string) => api<{ self: boolean; devices: Device[] }>(`/api/devices/${encodeURIComponent(id)}`, { method: 'DELETE' })
export const removeOtherDevices = () => api<{ removed: string[]; devices: Device[] }>('/api/devices/remove-others', { method: 'POST' })

/** Longest device name (the backend's NAME_MAX). */
export const DEVICE_NAME_MAX = 60

/** A refusal of a device call in words (the backend's English error only when there is nothing better). */
export function deviceError(e: unknown): string {
  if (e instanceof Unauthorized) return t('Das Backend erlaubt das von diesem Gerät aus nicht.')
  if (e instanceof ApiError) {
    if (e.status === 429) return t('Gerade sind zu viele Kopplungscodes offen oder angefragt. Brich einen ab oder warte ein paar Minuten.')
    if (e.status === 409) return t('Der Fernzugriff des Backends ist gerade nicht online.')
    return e.message
  }
  return e instanceof Error ? e.message : String(e)
}

const DATE = new Intl.DateTimeFormat(deviceLocale, { day: 'numeric', month: 'short', year: 'numeric' })
export const deviceDate = (ms: number) => DATE.format(ms)

/** Expiry: past, within 14 days, or later. */
export function expiryOf(d: Device, now = Date.now()): 'expired' | 'soon' | 'ok' {
  if (d.expiresAt <= now) return 'expired'
  if (d.expiresAt - now < 14 * 86400_000) return 'soon'
  return 'ok'
}

/** How a device reaches the backend, in words. */
export function viaLabel(d: Device) {
  const how = d.via === 'iroh' ? t('von unterwegs') : d.via === 'pairing' ? t('über den Tunnel') : d.via === 'token' ? t('mit dem Token angemeldet') : d.via
  return d.remote ? how : `${how} · ${t('lokal')}`
}

/** The remote access state as the reason why pairing is not possible now (null: it is). */
export function pairingBlocker(r: RemoteState | undefined): 'proxy' | 'off' | 'offline' | null {
  if (!r) return null
  if (r.auth === 'proxy') return 'proxy'
  if (r.mode === 'off') return 'off'
  if (r.mode === 'iroh' ? !r.endpointId : !r.url) return 'offline'
  return null
}

export type DevicesState = { status: 'loading' } | { status: 'error'; error: string } | { status: 'ready'; info: RemoteInfo }

/** GET /api/remote, kept current by the live events; `reload` after an error. */
export function useDevices() {
  const [state, setState] = useState<DevicesState>({ status: 'loading' })
  const [tick, setTick] = useState(0)
  useEffect(() => {
    let alive = true
    loadRemote().then(
      (info) => { if (alive) setState({ status: 'ready', info: { ...info, devices: info.devices || [] } }) },
      (e) => { if (alive) setState({ status: 'error', error: deviceError(e) }) },
    )
    const off = onDevicesEvent((e) => {
      if (e.name === 'pairing') return
      setState((s) => (s.status !== 'ready' ? s : { status: 'ready', info: e.name === 'devices' ? { ...s.info, devices: e.data } : { ...s.info, remote: { ...s.info.remote, ...e.data } } }))
    })
    return () => { alive = false; off() }
  }, [tick])
  const set = (devices: Device[]) => setState((s) => (s.status === 'ready' ? { status: 'ready', info: { ...s.info, devices } } : s))
  return { state, reload: () => { setState({ status: 'loading' }); setTick((n) => n + 1) }, setDevices: set }
}

/** QR modules from POST /api/pair: base64 bytes, one per module, row by row. */
export function qrModules(qr: { size: number; bits: string }): boolean[] {
  const bin = atob(qr.bits)
  const out: boolean[] = new Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i) === 1
  return out
}
