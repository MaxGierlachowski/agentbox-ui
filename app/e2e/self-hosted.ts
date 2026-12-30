// A self-hosted box answered by the test, for the specs that need one.
import type { Page } from '@playwright/test'
import APP from '../version.json' with { type: 'json' }

/** The app as a self-hosted box serves it; `box` is what the box keeps. */
export async function selfHosted(page: Page, over: Record<string, unknown> = {}) {
  const box = {
    rules: ['Keep answers short.'],
    markdown: '# Who you are\nYou are Ace.\n',
    you: { name: '', roles: ['finance', 'data'], about: '', language: 'German', timezone: 'Europe/Berlin' } as Record<string, unknown>,
    password: 'old password here',
    devices: [{ id: 'laptop', name: 'Laptop', createdAt: '2026-12-01T10:00:00.000Z', lastSeenAt: null }, { id: 'phone', name: 'iPhone', createdAt: '2026-12-02T10:00:00.000Z', lastSeenAt: '2026-12-20T10:00:00.000Z' }],
    checks: [{ id: 'service.chrome', level: 'fail', message: 'Chrome: inactive' }, { id: 'network.exposure', level: 'ok', message: 'Only sshd face the network (TCP)' }],
    relay: null as { url: string; token?: string } | null,
    ...over,
  }
  await page.addInitScript(() => localStorage.setItem('hk_onboarded', '1'))
  await page.route((url) => !url.pathname.includes('.') && !url.pathname.startsWith('/api/'), async (route) => {
    if (route.request().resourceType() !== 'document') return route.fallback()
    const res = await route.fetch()
    const config = `<meta name="agentbox-ui-config" content='{"base":"","auth":"proxy"}'>`
    return route.fulfill({ response: res, body: (await res.text()).replace('</head>', `${config}</head>`) })
  })
  await page.route((url) => url.pathname.startsWith('/api/'), async (route) => {
    const { pathname, searchParams } = new URL(route.request().url())
    const input = () => (route.request().postDataJSON() as { json: Record<string, unknown> }).json
    const json = (answer: unknown) => route.fulfill({ json: { json: answer } })
    switch (pathname.replace('/api/', '')) {
      case 'events': return route.fulfill({ headers: { 'content-type': 'text/event-stream' }, body: `event: hello\ndata: {"bootId":"b","build":null,"heartbeatMs":15000,"version":"${APP.version}","install":"agentbox"}\n\nevent: gateway\ndata: {"connected":true}\n\n` })
      case 'sessions': return route.fulfill({ json: { sessions: [], nextCursor: null, gateway: true } })
      case 'quick': return route.fulfill({ json: { items: [], nextCursor: null, profile: null, gateway: true } })
      case 'inbox': return route.fulfill({ json: { open: [], items: [], unread: 0 } })
      case 'plugins': return route.fulfill({ json: { plugins: [], viewVersion: 1, enabled: false } })
      case 'box/cloud': case 'box/soul/templateUrl': return json(null)
      case 'box/setup': return json((searchParams.get('data') === '{"json":{"all":true}}' ? ['you', 'repos', 'a-part-of-tomorrow'] : ['repos']).map((id) => ({ id, card: true, done: false })))
      case 'box/soul/rules': return json({ rules: box.rules })
      case 'box/soul/saveRules': box.rules = input().rules as string[]; return json({ rules: box.rules })
      case 'box/soul/get': return json({ markdown: box.markdown, generated: true })
      case 'box/soul/save': box.markdown = input().markdown as string; return json({ markdown: box.markdown, generated: false })
      case 'box/soul/regenerate': box.markdown = '# Fresh\n'; return json({ markdown: box.markdown, generated: true })
      case 'box/onboarding/get': return json(box.you)
      case 'box/onboarding/save': box.you = { ...box.you, ...input() }; return json(box.you)
      case 'remote': return route.fulfill({ json: { remote: { auth: 'proxy', mode: 'off', pairingUrl: '/devices/?pair=1' }, devices: [] } })
      case 'box/devices/list': return json(box.devices)
      case 'box/devices/pairStart': return json({ code: 'ABCD2345', expiresAt: new Date(Date.now() + 600_000).toISOString(), pwaLink: 'https://app.example.com/#pair=ABCD2345', connectCommand: 'agentbox connect 8f3c --code ABCD2345' })
      case 'box/devices/rename': box.devices = box.devices.map((d) => (d.id === input().id ? { ...d, name: input().name as string } : d)); return json({ ok: true })
      case 'box/devices/revoke': box.devices = box.devices.filter((d) => d.id !== input().id); return json({ ok: true })
      case 'box/relay/settings': return json({ managed: false, url: box.relay?.url ?? null, hasToken: !!box.relay?.token, state: 'connected' })
      case 'box/relay/check': return json({ result: 'ok' })
      case 'box/relay/save': {
        const relay = input().relay as typeof box.relay
        const result = relay?.url.includes('refused') && !relay.token ? 'refused' : 'ok'
        if (result === 'ok') box.relay = relay
        return json({ result })
      }
      case 'box/auth/me': return json({ hasPassword: true })
      case 'box/auth/changePassword':
        if (input().current !== box.password) return route.fulfill({ status: 400, json: { json: { code: 'BAD_REQUEST', message: 'The current password is wrong' } } })
        box.password = input().next as string
        return json({ ok: true })
      case 'box/data/restore': return route.fulfill({ json: { failed: ['writer'] } })
      case 'box/system/info': return json({ version: '0.1.0-rc.15', hostname: 'home', startedAt: '2026-12-01T10:00:00.000Z', lanUrl: 'https://192.168.1.50:8443', certFingerprint: 'AA:BB:CC' })
      case 'box/system/doctor': return json({ checks: box.checks })
      case 'box/runs/list': return JSON.parse(searchParams.get('data') ?? '{}').json?.limit ? json([{ id: 'r1', title: 'Install 4 tools', status: 'succeeded', startedAt: '2026-12-01T10:00:00.000Z' }]) : route.fulfill({ status: 400, json: { json: { message: 'Input validation failed' } } })
    }
    return route.fulfill({ status: 404, json: { error: 'not found' } })
  })
  return box
}
