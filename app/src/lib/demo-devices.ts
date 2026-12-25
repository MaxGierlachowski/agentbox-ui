// Settings → Devices in the demo mode (ADR 0048): sample devices (one about to expire, one expired) and a
// harmless pairing: the QR code points at a placeholder address, and a few seconds after it is shown a made-up
// tablet "redeems" it, unless the code was cancelled first. Nothing leaves the app.
import type { Device, PairingCode } from '@shared/types'
import { deviceName } from './connection'
import { lang } from './i18n'

const DAY = 86400_000
const L = (de: string, en: string) => (lang === 'de' ? de : en)
/** The placeholder link's QR modules (33×33), made once with the backend's qrcode package. */
const QR = { size: 33, bits: 'AQEBAQEBAQAAAQAAAQEAAAEBAAEBAAABAAABAQEBAQEBAQAAAAAAAQAAAAEAAAEBAQEBAAABAAEAAQABAAAAAAABAQABAQEAAQABAAAAAQEAAAEBAQABAQEAAAABAAEBAQABAQABAQEAAQABAQEAAQABAAEAAAEBAAAAAQABAAEBAQABAQABAQEAAQABAQAAAQEAAQAAAQAAAQABAAABAAEBAQABAQAAAAAAAQABAAABAQAAAQEAAQABAAAAAAABAAAAAAABAQEBAQEBAQABAAEAAQABAAEAAQABAAEAAQABAQEBAQEBAAAAAAAAAAABAQEAAQAAAQAAAQAAAQAAAAAAAAAAAAAAAQABAQEBAQAAAQEAAAEAAQABAAAAAAEBAAABAQEBAQAAAAEAAAEBAAAAAAEAAAABAAEAAQEBAAABAAABAQABAQABAQEAAQAAAQABAAABAQAAAQAAAQABAQEAAQABAAEAAQEAAQAAAAABAAEAAAABAQABAAAAAAAAAQEBAAEAAAEBAQEAAQABAAEAAQAAAAABAAAAAQAAAQAAAAEBAQEAAQEBAAEAAQABAAABAAEBAAEAAQABAQEBAAABAAABAAEBAAABAAEBAQEAAAEBAQAAAAABAAAAAAAAAAEAAAEAAAEBAAABAQEAAQEAAQAAAAEAAQEAAAABAAEAAQEBAQEAAAEBAQABAQAAAQEBAQAAAQEAAAEAAQABAAEBAAEAAAEAAQEAAQEAAAABAAABAQABAAAAAQABAAABAAEBAQEBAAEBAAABAQABAQABAAABAAABAQABAQEAAQAAAQEBAAAAAAEAAAAAAQEAAQEAAAEBAAEAAAAAAAEBAAABAQABAQAAAQEAAAABAQEBAQAAAQEAAQAAAQAAAQEAAAEBAAEAAAEAAAEAAQAAAQEBAAEAAQAAAAEBAAAAAAABAAEAAQAAAQAAAAABAAEBAAABAAABAQAAAQAAAQEBAAEBAQEBAQEAAAABAQAAAQAAAQABAAEAAQAAAQEBAAEBAQAAAQEAAQAAAAAAAQAAAAEAAQAAAQABAQABAQEAAQABAAEAAAEAAQABAQEBAAAAAQEBAQEAAAAAAAAAAAAAAAABAQABAQAAAAEAAQEBAAAAAQAAAAEAAQABAQEBAQEBAQAAAAEBAQEBAQEAAQABAAEBAQABAAEAAQEAAQAAAAAAAQABAQEAAAAAAAAAAAABAQABAQAAAAEBAQEAAQABAQEAAQABAAEAAQAAAQAAAQABAAEAAQEBAQEBAAEBAQABAQEAAQABAAAAAAAAAQEBAAEBAAABAAEAAAEBAQEBAQABAQEAAQABAQEBAAEAAAABAAAAAAEBAQABAQAAAAAAAQAAAAAAAQAAAAEBAAABAAEAAAABAQAAAAEBAAEBAQAAAQEBAQEBAQABAQEBAQEBAAABAQEAAAEBAQEAAQABAAEA' }
const LINK = 'https://agentbox.example/#iroh=demo&pair=demo-only'
/** How long until the made-up tablet redeems a code. */
export const DEMO_REDEEM_MS = 6000

type Emit = (event: string, data: unknown) => void
type Reply = { status: number; body: unknown }

export class DemoDevices {
  private devices: Device[]
  private open = new Map<string, ReturnType<typeof setTimeout>>()
  private n = 0
  /** variant (?devices=…): old | host | proxy | off | offline | waiting (no tablet redeems the code), else everything works. */
  constructor(private emit: Emit, private variant?: string) {
    const now = Date.now()
    const d = (id: string, name: string, via: string, created: number, seen: number, extra: Partial<Device> = {}): Device => ({ id, name, via, remote: true, createdAt: now - created, lastSeen: now - seen, expiresAt: now - created + 90 * DAY, ...extra })
    this.devices = [
      d('demo-this', deviceName(), 'iroh', 40 * DAY, 0),
      d('demo-phone', 'Pixel 8 · Agentbox app', 'iroh', 20 * DAY, 5 * 60_000, { addedBy: deviceName() }),
      d('demo-ipad', 'iPad · Agentbox app', 'iroh', 85 * DAY, 3 * DAY),
      d('demo-old', L('Browser im Büro', 'Office browser'), 'pairing', 100 * DAY, 12 * DAY),
    ]
  }

  private changed() { this.emit('devices', this.devices) }

  handle(method: string, p: string, body: Record<string, unknown>): Reply | null {
    if (p === '/api/remote' && method === 'GET') {
      const v = this.variant
      const remote = { mode: v === 'off' ? 'off' : 'iroh', status: v === 'off' ? 'off' : v === 'offline' ? 'reconnecting' : 'online', url: null, loginUrl: null, error: null, endpointId: v === 'offline' || v === 'off' ? null : 'demo', auth: v === 'proxy' ? 'proxy' : 'token', pairingUrl: v === 'proxy' ? 'https://box.example/devices' : null }
      const pairing = v === 'old' ? undefined : { manage: v !== 'proxy', allowed: v !== 'host' && v !== 'proxy', policy: v === 'host' ? 'host' : 'devices', ttlMs: 600_000 }
      return { status: 200, body: { remote, devices: v === 'proxy' ? [] : this.devices, local: false, current: 'demo-this', ...(pairing ? { pairing } : {}) } }
    }
    if (p === '/api/devices' && method === 'GET') return { status: 200, body: { devices: this.devices, current: 'demo-this' } }
    if (p === '/api/pair' && method === 'POST') {
      const id = `demo${String(++this.n).padStart(12, '0')}`
      this.open.set(id, setTimeout(() => this.redeem(id), this.variant === 'waiting' ? 600_000 : DEMO_REDEEM_MS))
      const code: PairingCode = { id, link: LINK, expiresAt: Date.now() + 600_000, qr: QR }
      return { status: 200, body: code }
    }
    let m: RegExpMatchArray | null
    if ((m = p.match(/^\/api\/pair\/([^/]+)$/))) {
      const t = this.open.get(m[1])
      if (method === 'GET') return { status: 200, body: { open: !!t } }
      if (t) { clearTimeout(t); this.open.delete(m[1]) }
      return { status: 200, body: { ok: true, cancelled: !!t } }
    }
    if (p === '/api/devices/remove-others' && method === 'POST') {
      const removed = this.devices.filter((d) => d.id !== 'demo-this').map((d) => d.id)
      this.devices = this.devices.filter((d) => d.id === 'demo-this')
      this.changed()
      return { status: 200, body: { ok: true, removed, devices: this.devices } }
    }
    if ((m = p.match(/^\/api\/devices\/([^/]+)$/))) {
      const id = decodeURIComponent(m[1])
      const dev = this.devices.find((d) => d.id === id)
      if (!dev) return { status: 404, body: { error: 'device not found' } }
      if (method === 'PATCH') {
        const name = typeof body.name === 'string' ? body.name.replace(/\s+/g, ' ').trim() : ''
        if (!name || name.length > 60) return { status: 400, body: { error: 'name must be 1 to 60 characters' } }
        this.devices = this.devices.map((d) => (d.id === id ? { ...d, name } : d))
        this.changed()
        return { status: 200, body: { ok: true, device: { ...dev, name }, devices: this.devices } }
      }
      if (method === 'DELETE') {
        this.devices = this.devices.filter((d) => d.id !== id)
        this.changed()
        return { status: 200, body: { ok: true, self: id === 'demo-this', devices: this.devices } }
      }
    }
    return null
  }

  private redeem(id: string) {
    if (!this.open.delete(id)) return
    const now = Date.now()
    const device: Device = { id: `demo-new-${id.slice(-3)}`, name: L('Tablet in der Küche', 'Kitchen tablet'), via: 'iroh', remote: true, createdAt: now, lastSeen: now, expiresAt: now + 90 * DAY, addedBy: deviceName() }
    this.devices = [...this.devices, device]
    this.changed()
    this.emit('pairing', { id, status: 'paired', device })
  }

  close() { for (const t of this.open.values()) clearTimeout(t); this.open.clear() }
}
