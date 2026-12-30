// The people of the box: who I am and what I may do (into lib/me.ts), and everybody's name and color by id, also of
// those who left. Both are kept per account, so names and rights are there from the first frame. lib/store.ts asks for
// them after connecting and whenever the live connection comes back; that is also how changed rights arrive.
import { useEffect, useSyncExternalStore } from 'react'
import { isOwnCard, type CardPeople, type PersonColor } from '@shared/rights'
import { readCache, writeCache } from './cache'
import { api, ApiError, onMissingRight } from './connection'
import { getMe, setMe, useMe, useSeveralPeople, type Me } from './me'
import { t } from './i18n'

export type Person = { id: string; name: string; color: PersonColor; gone: boolean }
type Known = { me: Me | null; people: Person[] }

let people: Record<string, Person> = {}
/** Ids nobody knows even after asking: not asked for again until the next connection. */
const unknown = new Set<string>()
/** Whose cards I am told about (GET /api/people/prefs). */
export type Notify = 'mine' | 'all'
let notify: Notify = 'all'
const listeners = new Set<() => void>()
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }

function put({ me, people: list }: Known) {
  if (JSON.stringify(me) !== JSON.stringify(getMe())) setMe(me)
  people = Object.fromEntries(list.map((p) => [p.id, p]))
  listeners.forEach((l) => l())
}
const keep = () => writeCache<Known>('people', { me: getMe(), people: Object.values(people) })

/** Another account opens: nobody until `showPeople`. */
export const forgetPeople = () => { unknown.clear(); notify = 'all'; put({ me: null, people: [] }) }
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

/** Everybody's name and color, and whose cards I am told about; does nothing without a team. */
export async function loadPeople() {
  if (!getMe()) return
  const answer = await api<{ json: Person[] }>('/api/box/members/directory').catch(() => null)
  if (!answer) return
  notify = (await api<{ notify: Notify }>('/api/people/prefs').catch(() => null))?.notify ?? 'all'
  put({ me: getMe(), people: answer.json })
  keep()
}

export const useNotify = () => useSyncExternalStore(subscribe, () => notify, () => notify)
export async function setNotify(next: Notify) {
  await api('/api/people/prefs', { method: 'POST', json: { notify: next } })
  notify = next
  listeners.forEach((l) => l())
}
/** Whether a notice about this card is for me. Cards that belong to nobody are for everybody. */
export function isForMe(card: CardPeople | undefined) {
  const me = getMe()
  return !me || notify === 'all' || !card || (!card.createdBy && !card.assignee) || isOwnCard(me.id, card)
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

/** The name to show for somebody else; null for me, alone on the box and for an id nobody knows. */
export function useOtherName(id: string | null | undefined): string | null {
  const several = useSeveralPeople()
  const me = useMe()
  const person = usePerson(several ? id : null)
  return several && person && person.id !== me?.id ? person.name : null
}

/** "Erstellt von Mara, zuständig Diana"; '' alone on the box and for cards from before the team. */
export function useCardPeopleText(card: CardPeople | undefined): string {
  const several = useSeveralPeople()
  const creator = usePerson(several ? card?.createdBy : null)?.name
  const assignee = usePerson(several ? card?.assignee : null)?.name
  if (creator && assignee) return t('Erstellt von {creator}, zuständig {assignee}', { creator, assignee })
  if (creator) return t('Erstellt von {creator}, niemand zuständig', { creator })
  return assignee ? t('Zuständig {assignee}', { assignee }) : ''
}
