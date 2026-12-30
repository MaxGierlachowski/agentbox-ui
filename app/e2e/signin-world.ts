// Agentbox Cloud, its edge, an own box and the way to it over iroh, all played by the test (signin.spec.ts).
import type { Page, Route } from '@playwright/test'

export const BOX = 'b'.repeat(64)
export const DEVICE = 'd'.repeat(64)
export const KEY = 'e'.repeat(64)
export const invitation = `#iroh=${BOX}&base=/hermes&invite=code-1&key=${KEY}`
export const me = {
  id: 'p1', name: 'Ada', email: 'ada@example.com', username: 'ada', color: 'violet', role: 'owner', roleName: null, adjusted: false,
  rights: [] as string[], projects: null, source: 'box', hasPassword: true, team: { name: 'Werkstatt', people: 2, cloud: null }, device: { id: 'd1', name: 'Mac', confirmed: true },
}

const T = Math.floor(Date.now() / 1000)
const CARD = {
  id: 's1', title: 'Urlaub in Kroatien planen', source: 'kanban', system: false, column: 'waiting', autoColumn: 'waiting', override: false, running: false,
  activity: '', initialPrompt: '', createdAt: T - 3600, updatedAt: T - 300, messageCount: 4, test: false, pending: [], paseo: [], paseoNote: '',
}
const HEADERS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': 'retry-after' }

type Refusal = { status: number; reason?: string; retryAfter?: string }

/** `asked`: what arrived last, by route. `keys`: the identities that called, `own` is the device's. */
export async function world(page: Page) {
  const box = { name: 'Werkstatt', endpointId: BOX, base: '/hermes', relay: null }
  const w = {
    asked: {} as Record<string, unknown>,
    keys: { join: new Set<string>(), app: new Set<string>() },
    answer: null as Refusal | null,
    join: null as Refusal | null,
    /** So many calls the gateway still refuses after it let the device in. */
    refuse: 0,
    confirmed: false,
    boxes: [{ id: 'b1', name: 'Atelier Nord', team: 'Atelier Nord GmbH', host: 'edge.test', ready: true, ticket: 'ticket-1' }] as { id: string; name: string; team: string; host: string; ready: boolean; ticket: string | null }[],
    offer: { kind: 'invite', team: 'Werkstatt', name: 'Ben', email: 'ben@example.com', invitedBy: 'Ada', expiresAt: '2027-01-06T10:00:00.000Z' },
    me: me as typeof me,
  }
  // The stand-in sends what goes over iroh to http://iroh.test, with the identity it came from.
  await page.addInitScript((device) => {
    localStorage.setItem('hk_onboarded', '1')
    localStorage.getItem('hk_signin_server') ?? localStorage.setItem('hk_signin_server', JSON.stringify({ host: 'cloud.test', name: 'Agentbox Cloud', kind: 'cloud' }))
    ;(window as unknown as Record<string, unknown>).__irohFetch = {
      createIrohFetch: async ({ secretKey }: { secretKey?: string }) => ({
        endpointId: device,
        fetch: (url: string, init: RequestInit) => fetch(url.replace('https://agentbox-ui.iroh', 'http://iroh.test'), { ...init, headers: { ...init.headers, 'x-from': secretKey ?? 'own' } }),
        objectUrl: async (url: string) => url,
        close: async () => {},
      }),
    }
  }, DEVICE)

  const reply = (route: Route, json: unknown, status = 200, more = {}) => route.fulfill({ status, headers: { ...HEADERS, ...more }, json }).catch(() => {})
  const refuse = (route: Route, r: Refusal) => reply(route, { error: 'no', ...(r.reason && { reason: r.reason }) }, r.status, r.retryAfter ? { 'retry-after': r.retryAfter } : {})
  const wrong = { status: 400, reason: 'password' }

  await page.route(/^https:\/\/(cloud|edge|box|shop)\.test\//, (route) => {
    const { host, pathname } = new URL(route.request().url())
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: HEADERS })
    const json = route.request().postDataJSON() as Record<string, string>
    if (host === 'shop.test') return reply(route, { hello: 'shop' })
    switch (pathname) {
      case '/.well-known/agentbox': return reply(route, host === 'box.test' ? { v: 1, kind: 'box', name: 'Werkstatt' } : { v: 1, kind: 'cloud', name: 'Agentbox Cloud' })
      case '/api/signin':
        w.asked.signin = json
        if (w.answer) return refuse(route, w.answer)
        if (json.password !== 'right password') return refuse(route, wrong)
        return reply(route, host === 'box.test' ? { person: me, box } : { person: { name: 'Ada' }, boxes: w.boxes })
      case '/.edge/device': w.asked.ticket = json; return reply(route, { person: me, box })
      case '/api/signin/start': w.asked.start = json; return reply(route, { id: 'r1', code: '4817', url: 'https://cloud.test/device', expiresAt: new Date(Date.now() + 600_000).toISOString() })
      case '/api/signin/finish': w.asked.finish = json; return w.confirmed ? reply(route, { person: { name: 'Ada' }, boxes: w.boxes }) : reply(route, { pending: true }, 202)
      default: return route.fulfill({ status: 200, headers: { 'content-type': 'text/html' }, body: 'page' })
    }
  })

  await page.route(/^http:\/\/iroh\.test\//, (route) => {
    const request = route.request()
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: HEADERS })
    const path = new URL(request.url()).pathname.replace('/hermes/api/', '')
    const json = request.postDataJSON() as Record<string, string>
    const joining = path.startsWith('join/')
    w.keys[joining ? 'join' : 'app'].add(request.headers()['x-from'])
    if (!joining && w.refuse > 0) { w.refuse--; return route.abort() }
    if (joining && w.join) return refuse(route, w.join)
    switch (path) {
      case 'join/look': return reply(route, w.offer)
      case 'join/redeem':
        w.asked.redeem = json
        return json.login.startsWith('taken') ? refuse(route, { status: 409 }) : reply(route, { ok: true, person: { id: 'p2', name: json.name }, server: 'box.test' })
      case 'join/password': w.asked.password = json; return reply(route, { ok: true })
      case 'signin':
        w.asked.person = json
        if (json.password !== 'right password') return refuse(route, wrong)
        w.me = { ...me, id: 'p2', name: 'Ben' }
        return reply(route, { person: w.me, box })
      case 'box/devices/confirm': w.asked.confirm = json; w.me = { ...w.me, device: { ...w.me.device, confirmed: true } }; return reply(route, { json: { ok: true } })
      case 'box/members/me': return reply(route, { json: w.me })
      case 'box/members/directory': return reply(route, { json: [{ id: 'p1', name: 'Ada', color: 'violet', gone: false }] })
      case 'events': return route.fulfill({ headers: { ...HEADERS, 'content-type': 'text/event-stream' }, body: 'event: gateway\ndata: {"connected":true}\n\n' })
      case 'sessions': return reply(route, { sessions: [CARD], nextCursor: null, gateway: true })
      case 'quick': return reply(route, { items: [], nextCursor: null, profile: null, gateway: true })
      case 'inbox': return reply(route, { open: [], items: [], unread: 0 })
      case 'plugins': return reply(route, { plugins: [], viewVersion: 1, enabled: false })
      default: return path.startsWith('box/') ? reply(route, { error: 'not here' }, 404) : reply(route, {})
    }
  })
  return w
}

/** Paired with the box long ago. */
export const connected = (page: Page) => page.addInitScript((target) => {
  if (!localStorage.getItem('hermes-ui.target')) localStorage.setItem('hermes-ui.target', target)
}, JSON.stringify({ endpointId: BOX, base: '/hermes' }))
