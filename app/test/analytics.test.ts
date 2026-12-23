// node --test (Node strips the types): opt-in analytics (lib/analytics-core.ts) against a fake OpenPanel.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createAnalytics, randomUuid } from '../src/lib/analytics-core.ts'

const API = 'https://analytics.test/api'
const settle = () => new Promise((done) => setTimeout(done, 0))

/** An analytics instance over a fake server; `saved` is what the device kept from the last start. */
function setup(saved: string | null = null, status: () => number | Promise<number> = () => 200) {
  const calls: { url: string; headers: Record<string, string>; body: { type: string; payload: { name: string; profileId: string; properties: Record<string, unknown> } } }[] = []
  const store = { value: saved }
  const fetchFn = async (url: string, init?: RequestInit) => {
    const s = await status()
    calls.push({ url, headers: init?.headers as Record<string, string>, body: JSON.parse(String(init?.body)) })
    return new Response('', { status: s })
  }
  const analytics = createAnalytics({
    url: API, clientId: 'client', secret: 'secret',
    load: async () => store.value, save: async (v) => { store.value = v },
    device: { release: '1.0.0 (1)', __ip: '127.0.0.1' },
    fetchFn: fetchFn as typeof fetch,
  })
  return { analytics, calls, store, sent: () => calls.map((c) => c.body.payload) }
}

test('sends nothing before the user agrees, then everything in order under a random id', async () => {
  const { analytics, calls, sent } = setup()
  analytics.track('app_installed')
  analytics.track('onboarding_step', { step: 'welcome' })
  await settle()
  assert.equal(calls.length, 0)

  await analytics.setConsent(true)
  const { id, queue } = analytics.getState()
  assert.match(id!, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  assert.deepEqual(queue, [])
  assert.deepEqual(sent().map((e) => [e.name, e.profileId]), [['app_installed', id], ['onboarding_step', id]])
  assert.equal(sent()[1].properties.step, 'welcome')
  assert.equal(sent()[1].properties.__deviceId, id)
  assert.equal(sent()[1].properties.__ip, '127.0.0.1')
  assert.equal(calls[0].url, `${API}/track`)
  assert.equal(calls[0].headers['openpanel-client-id'], 'client')
  assert.equal(calls[0].headers['openpanel-client-secret'], 'secret')
})

test('a no drops what was collected and stops tracking; the id is gone after a withdrawal', async () => {
  const { analytics, calls, store } = setup()
  analytics.track('app_installed')
  await analytics.setConsent(false)
  analytics.track('app_opened')
  await settle()
  assert.equal(calls.length, 0)
  assert.deepEqual(analytics.getState().queue, [])
  assert.deepEqual(JSON.parse(store.value!), { consent: false, id: null, queue: [] })

  await analytics.setConsent(true)
  const first = analytics.getState().id
  await analytics.setConsent(false)
  assert.equal(analytics.getState().id, null)
  await analytics.setConsent(true)
  assert.notEqual(analytics.getState().id, first)
})

test('the answer of the last start counts: a no tracks nothing, a yes keeps its id', async () => {
  const no = setup(JSON.stringify({ consent: false, id: null, queue: [] }))
  no.analytics.track('app_opened')
  await settle()
  assert.equal(no.calls.length, 0)
  assert.deepEqual(no.analytics.getState().queue, [])
  assert.equal(no.analytics.loaded(), true)

  const yes = setup(JSON.stringify({ consent: true, id: 'kept-id', queue: [] }))
  yes.analytics.track('app_opened')
  await settle()
  await settle()
  assert.deepEqual(yes.sent().map((e) => [e.name, e.profileId]), [['app_opened', 'kept-id']])
})

test('keeps events while offline or the server is down, drops refused ones', async () => {
  let status: number | Error = new Error('offline')
  const { analytics } = setup(null, () => { if (status instanceof Error) throw status; return status })
  await analytics.setConsent(true)
  analytics.track('app_opened')
  await settle()
  assert.equal(analytics.getState().queue.length, 1)

  status = 503
  await analytics.flush()
  assert.equal(analytics.getState().queue.length, 1)

  status = 400
  await analytics.flush()
  assert.deepEqual(analytics.getState().queue, [])
})

test('undecided events are not stored on the device; agreed ones wait there until sent', async () => {
  const { analytics, store } = setup(null, () => { throw new Error('offline') })
  analytics.track('app_installed')
  await settle()
  assert.deepEqual(JSON.parse(store.value ?? '{"queue":[]}').queue, [])
  await analytics.setConsent(true)
  assert.deepEqual(JSON.parse(store.value!).queue.map((e: { name: string }) => e.name), ['app_installed'])
})

test('random ids are UUIDs and differ', () => {
  assert.match(randomUuid(), /^[0-9a-f-]{36}$/)
  assert.notEqual(randomUuid(), randomUuid())
})
