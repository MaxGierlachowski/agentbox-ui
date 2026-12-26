// Persistent stale-while-revalidate cache: what the screens showed last, as small JSON files in the
// app's documents directory. Read synchronously at startup and on navigation (the board, inbox and a
// thread render from it in the first frame), written debounced after every fresh load or live event.
// Bounded: the newest THREADS threads and AGENTS agent transcripts, the last MESSAGES messages each; media
// files are capped by size (connection.ts). Every account has its own space (a folder); removed with the account.
import { Directory, File, Paths } from 'expo-file-system'
import { hash } from './hash'

const MESSAGES = 80
const THREADS = 40
const AGENTS = 20

type Entry<T> = { at: number; data: T }

let space = 'none'
/** The account whose data is read and written from now on. */
export const setCacheSpace = (id: string) => { space = id }
export const cacheSpace = () => space

const dirs = new Map<string, Directory>()
const dirOf = (id: string) => {
  let d = dirs.get(id)
  if (!d) {
    d = new Directory(Paths.document, 'hermes-cache', id)
    if (!d.exists) d.create({ intermediates: true, idempotent: true })
    dirs.set(id, d)
  }
  return d
}

// board / inbox keep their names; per-chat and per-agent entries are hashed into a prefix family.
const fileName = (key: string) => {
  const i = key.indexOf(':')
  return i < 0 ? `${key}.json` : `${key.slice(0, i)}-${hash(key.slice(i + 1))}.json`
}

// Recent reads/writes stay in memory, so going back and forth between screens never touches the disk.
const mem = new Map<string, Entry<unknown>>()
const MEM_MAX = 60
const remember = (key: string, e: Entry<unknown>) => {
  mem.delete(key)
  mem.set(key, e)
  if (mem.size > MEM_MAX) mem.delete(mem.keys().next().value!)
}

/**
 * Native: files are read on demand, nothing to load up front (web: cache.web.ts preloads IndexedDB). Files
 * from before there were accounts lie in the root and belong to no space: they go.
 */
export async function initCache() {
  try {
    for (const f of new Directory(Paths.document, 'hermes-cache').list()) if (f instanceof File) f.delete()
  } catch { /* nothing cached yet */ }
}

export function readCache<T>(key: string): Entry<T> | null {
  const at = `${space}/${key}`
  const m = mem.get(at)
  if (m) return m as Entry<T>
  try {
    const f = new File(dirOf(space), fileName(key))
    if (!f.exists) return null
    const e = JSON.parse(f.textSync()) as Entry<T>
    remember(at, e)
    return e
  } catch { return null }
}

const timers = new Map<string, ReturnType<typeof setTimeout>>()

/** Stores data for a key: in memory at once, on disk after a short debounce (live events come in bursts). */
export function writeCache<T>(key: string, data: T, delayMs = 400) {
  const e: Entry<T> = { at: Date.now(), data }
  const id = space
  const at = `${id}/${key}`
  remember(at, e)
  clearTimeout(timers.get(at))
  timers.set(at, setTimeout(() => {
    timers.delete(at)
    try {
      new File(dirOf(id), fileName(key)).write(JSON.stringify(e))
      if (key.includes(':')) prune(id, key.slice(0, key.indexOf(':')))
    } catch { /* a full disk only costs the cache */ }
  }, delayMs))
}

/** Keeps the newest files of one family (thread-…, agents-…). */
function prune(id: string, family: string) {
  const keep = family === 'thread' ? THREADS : AGENTS
  try {
    const files = dirOf(id).list().filter((f): f is File => f instanceof File && f.name.startsWith(`${family}-`))
    if (files.length <= keep) return
    files
      .map((f) => ({ f, t: f.modificationTime ?? 0 }))
      .sort((a, b) => b.t - a.t)
      .slice(keep)
      .forEach(({ f }) => { try { f.delete() } catch { /* already gone */ } })
  } catch { /* listing failed: try again next write */ }
}

/** The last MESSAGES messages of a thread are enough to render it at once; the rest comes from the backend. */
export const trimMessages = <T,>(messages: T[]) => (messages.length > MESSAGES ? messages.slice(-MESSAGES) : messages)

/** Everything cached for one account goes (default: the open one). */
export function clearCache(id = space) {
  const mine = (key: string) => key.startsWith(`${id}/`)
  for (const [key, timer] of timers) if (mine(key)) { clearTimeout(timer); timers.delete(key) }
  for (const key of [...mem.keys()]) if (mine(key)) mem.delete(key)
  try { dirOf(id).delete() } catch { /* nothing cached */ }
  dirs.delete(id)
}
