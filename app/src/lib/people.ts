// The people of the box: who I am and what I may do (into lib/me.ts), and everybody's name and color by id, also of
// those who left. Both are kept per account, so names and rights are there from the first frame. lib/store.ts asks for
// them after connecting and whenever the live connection comes back; that is also how changed rights arrive.
import { useEffect, useSyncExternalStore } from 'react'
import type { PersonColor } from '@shared/rights'
import { readCache, writeCache } from './cache'
import { api, ApiError, onMissingRight } from './connection'
import { getMe, setMe, type Me } from './me'

export type Person = { id: string; name: string; color: PersonColor; gone: boolean }
type Known = { me: Me | null; people: Person[] }

let people: Record<string, Person> = {}
/** Ids nobody knows even after asking: not asked for again until the next connection. */
const unknown = new Set<string>()
const listeners = new Set<() => void>()
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }

function put({ me, people: list }: Known) {
  if (JSON.stringify(me) !== JSON.stringify(getMe())) setMe(me)
  people = Object.fromEntries(list.map((p) => [p.id, p]))
  listeners.forEach((l) => l())
}
const keep = () => writeCache<Known>('people', { me: getMe(), people: Object.values(people) })

/** Another account opens: nobody until `showPeople`. */
export const forgetPeople = () => { unknown.clear(); put({ me: null, people: [] }) }
/** The open account's people as they were last seen. */
export const showPeople = () => put(readCache<Known>('people')?.data ?? { me: null, people: [] })

/** Who I am. Off a box and on one without a team (404) nobody; when the box cannot say, what was known stays. */
export async function loadMe() {
  try {
    const { json } = await api<{ json: Me }>('/api/box/members/me', { timeoutMs: 5000 })
    put({ me: json, people: Object.values(people) })
  } catch (e) {
    if (!(e instanceof ApiError && e.status === 404)) return
    put({ me: null, people: [] })
  }
  keep()
}

/** Everybody's name and color; does nothing without a team. */
export async function loadPeople() {
  if (!getMe()) return
  const answer = await api<{ json: Person[] }>('/api/box/members/directory').catch(() => null)
  if (!answer) return
  put({ me: getMe(), people: answer.json })
  keep()
}

onMissingRight(loadMe)

export const usePeople = () => useSyncExternalStore(subscribe, () => people, () => people)

/** Somebody by id. An id that is new to this device (somebody just joined) is asked for once. */
export function usePerson(id: string | null | undefined): Person | undefined {
  const person = useSyncExternalStore(subscribe, () => (id ? people[id] : undefined), () => undefined)
  useEffect(() => {
    if (!id || person || unknown.has(id) || !getMe()) return
    unknown.add(id)
    loadPeople()
  }, [id, person])
  return person
}
