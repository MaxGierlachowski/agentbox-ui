// Opt-in product analytics, the part without React Native (node --test runs it, test/analytics.test.ts): consent,
// the queue and sending to OpenPanel's /track. lib/analytics.ts wires it to the phone; docs/analytics.md lists the
// events. Nothing leaves the device before a yes, a no drops what was collected, and the id is random and exists
// only while the user agrees.
export type AnalyticsProps = Record<string, string | number | boolean | undefined>
export type AnalyticsEvent = { name: string; properties: AnalyticsProps }
export type AnalyticsState = {
  /** null until the user decides. */
  consent: boolean | null
  /** Random, only while the user agrees; never an account, device or pairing id. */
  id: string | null
  /** Not sent yet; only kept across restarts with consent. */
  queue: AnalyticsEvent[]
}

export type AnalyticsOptions = {
  /** OpenPanel's API, e.g. https://analytics.example/api. */
  url: string
  clientId: string
  /** The write client's secret (OpenPanel's way for apps); the client may only send events. */
  secret: string
  /** The saved state (JSON), or null. */
  load: () => Promise<string | null>
  save: (value: string) => Promise<unknown>
  /** Sent with every event: release, country, system, model. */
  device?: AnalyticsProps
  userAgent?: string
  fetchFn?: typeof fetch
  randomId?: () => string
  now?: () => Date
}

/** At most this many unsent events (a long time offline). */
export const MAX_QUEUE = 300

/** A random UUID (v4), from the platform's crypto where it has one. */
export function randomUuid(): string {
  const bytes = new Uint8Array(16)
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes)
  else for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256)
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

export function createAnalytics(o: AnalyticsOptions) {
  const fetchFn = o.fetchFn ?? ((...args: Parameters<typeof fetch>) => fetch(...args))
  const randomId = o.randomId ?? randomUuid
  const now = o.now ?? (() => new Date())
  let state: AnalyticsState = { consent: null, id: null, queue: [] }
  const listeners = new Set<() => void>()
  let flushing = false
  let loaded = false

  const persist = () => {
    const { consent, id, queue } = state
    o.save(JSON.stringify({ consent, id, queue: consent ? queue : [] })).catch(() => {})
  }
  const set = (patch: Partial<AnalyticsState>) => {
    state = { ...state, ...patch }
    persist()
    for (const l of listeners) l()
  }

  // Events tracked before the saved state is read wait for it (a no from the last start drops them).
  const ready = o.load().then((saved) => {
    try {
      const s = JSON.parse(saved || 'null') as Partial<AnalyticsState> | null
      if (s && typeof s === 'object') {
        const consent = typeof s.consent === 'boolean' ? s.consent : null
        state = {
          consent,
          id: consent && typeof s.id === 'string' ? s.id : null,
          queue: consent !== false && Array.isArray(s.queue) ? [...s.queue, ...state.queue].slice(-MAX_QUEUE) : state.queue,
        }
      }
    } catch { /* a broken value: undecided */ }
    if (state.consent === false) state.queue = []
    if (state.consent && !state.id) state.id = randomId()
  }).catch(() => {}).finally(() => {
    loaded = true
    for (const l of listeners) l()
  })

  async function send({ name, properties }: AnalyticsEvent, id: string) {
    const res = await fetchFn(`${o.url}/track`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'openpanel-client-id': o.clientId,
        'openpanel-client-secret': o.secret,
        ...(o.userAgent ? { 'user-agent': o.userAgent } : {}),
      },
      body: JSON.stringify({ type: 'track', payload: { name, profileId: id, properties: { ...properties, __deviceId: id } } }),
    })
    // Busy or down: try again later. Anything else (a refused event) is dropped.
    if (res.status === 429 || res.status >= 500) throw new Error(`Analytics answered ${res.status}`)
  }

  /** Sends the queue in order. Whatever fails stays for the next event or the next return to the app. */
  async function flush() {
    await ready
    if (flushing) return
    flushing = true
    try {
      while (state.consent && state.id && state.queue[0]) {
        const event = state.queue[0]
        await send(event, state.id)
        set({ queue: state.queue.filter((e) => e !== event) })
      }
    } catch {
      // Offline or the server is down.
    } finally {
      flushing = false
    }
  }

  return {
    ready,
    getState: () => state,
    loaded: () => loaded,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    /** Records an event; it is sent once the user agreed (now or later) and the device is online. */
    track(name: string, properties: AnalyticsProps = {}) {
      const event = { name, properties: { ...o.device, ...properties, __timestamp: now().toISOString() } }
      // Before the saved state is read the consent is unknown: keep it in memory until then.
      if (state.consent === false) return
      state = { ...state, queue: [...state.queue, event].slice(-MAX_QUEUE) }
      void ready.then(() => {
        if (state.consent === false) return
        persist()
        void flush()
      })
    },
    /** The user's answer: a yes sends what was collected under a new random id, a no drops it and the id. */
    async setConsent(consent: boolean) {
      await ready
      if (consent === state.consent) return
      set(consent ? { consent, id: randomId() } : { consent, id: null, queue: [] })
      await flush()
    },
    flush,
  }
}

export type Analytics = ReturnType<typeof createAnalytics>
