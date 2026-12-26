// Web / desktop variant of cache.ts: the same synchronous API, backed by IndexedDB. Everything is
// loaded into memory once at startup (initCache, a few hundred KB at most: the newest THREADS threads
// with MESSAGES messages each), so reads stay synchronous and the first frame renders from the cache.
// Every account has its own space: a prefix of its keys.
const MESSAGES = 80
const THREADS = 40
const AGENTS = 20

type Entry<T> = { at: number; data: T }
const DB = 'hermes-cache'
const STORE = 'entries'

let space = 'none'
/** The account whose data is read and written from now on. */
export const setCacheSpace = (id: string) => { space = id }
export const cacheSpace = () => space

const mem = new Map<string, Entry<unknown>>()
let db: Promise<IDBDatabase | null> | null = null
const open = () => (db ??= new Promise((resolve) => {
  try {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => resolve(null)
  } catch { resolve(null) }
}))

let loaded: Promise<void> | null = null
export function initCache() {
  return (loaded ??= (async () => {
    const d = await open()
    if (!d) return
    await new Promise<void>((resolve) => {
      const tx = d.transaction(STORE, 'readwrite')
      const req = tx.objectStore(STORE).openCursor()
      req.onsuccess = () => {
        const c = req.result
        if (!c) return resolve()
        // A key without a space is from before there were accounts.
        if (!String(c.key).includes('/')) c.delete()
        else if (!mem.has(String(c.key))) mem.set(String(c.key), c.value as Entry<unknown>)
        c.continue()
      }
      req.onerror = () => resolve()
    })
  })())
}

export function readCache<T>(key: string): Entry<T> | null {
  return (mem.get(`${space}/${key}`) as Entry<T>) ?? null
}

const timers = new Map<string, ReturnType<typeof setTimeout>>()

function put(key: string, e: Entry<unknown> | null) {
  return open().then((d) => d && new Promise<void>((resolve) => {
    const tx = d.transaction(STORE, 'readwrite')
    tx.oncomplete = tx.onabort = () => resolve()
    if (e) tx.objectStore(STORE).put(e, key)
    else tx.objectStore(STORE).delete(key)
  })).catch(() => { /* quota: only costs the cache */ })
}

/** Stores data for a key: in memory at once, in IndexedDB after a short debounce. */
export function writeCache<T>(key: string, data: T, delayMs = 400) {
  const e: Entry<T> = { at: Date.now(), data }
  const at = `${space}/${key}`
  mem.set(at, e)
  clearTimeout(timers.get(at))
  timers.set(at, setTimeout(() => {
    timers.delete(at)
    put(at, e)
    const i = at.indexOf(':')
    if (i > 0) prune(at.slice(0, i))
  }, delayMs))
}

/** Keeps the newest entries of one family (<space>/thread:…, <space>/agents:…). */
function prune(family: string) {
  const keep = family.endsWith('/thread') ? THREADS : AGENTS
  const keys = [...mem.entries()].filter(([k]) => k.startsWith(`${family}:`)).sort((a, b) => b[1].at - a[1].at)
  for (const [k] of keys.slice(keep)) { mem.delete(k); put(k, null) }
}

export const trimMessages = <T,>(messages: T[]) => (messages.length > MESSAGES ? messages.slice(-MESSAGES) : messages)

/** Everything cached for one account goes (default: the open one); wait for it before the page goes away. */
export async function clearCache(id = space) {
  const mine = (key: string) => key.startsWith(`${id}/`)
  for (const [key, timer] of timers) if (mine(key)) { clearTimeout(timer); timers.delete(key) }
  const keys = [...mem.keys()].filter(mine)
  for (const key of keys) mem.delete(key)
  await Promise.all(keys.map((key) => put(key, null)))
}
