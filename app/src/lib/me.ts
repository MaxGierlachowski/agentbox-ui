// Who uses the app on this box and what they may do (agentbox: /api/box/members/me, shared/rights.ts). It only hides
// what somebody may not do; the servers refuse it (409, `missing_right`). Without a team everything is allowed: off a
// box, on a box from before the team, and until the box has answered.
import { useSyncExternalStore } from 'react'
import { can as has, mayAnswer, mayAssign, mayChangeCard, seesProject, type CardPeople, type PersonColor, type Right } from '../../../shared/rights.ts'

export type Team = { name: string; people: number; cloud: { access: string; syncedAt: string | null } | null }
export type Me = {
  id: string; name: string; email: string | null; username: string | null; color: PersonColor
  /** A fixed role (shared/rights.ts) or the id of an own one, then with `roleName`. */
  role: string; roleName: string | null; adjusted: boolean
  rights: Right[]; projects: string[] | null
  source: 'box' | 'cloud'; hasPassword: boolean; team: Team
  /** The device that asks, null in a browser. `confirmed: false`: from before the team, nobody has said it is theirs. */
  device?: { id: string; name: string; confirmed: boolean } | null
}

let me: Me | null = null
const listeners = new Set<() => void>()
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }

/** Null without a team. */
export const getMe = () => me
export const useMe = () => useSyncExternalStore(subscribe, getMe, getMe)
export function setMe(next: Me | null) {
  me = next
  listeners.forEach((l) => l())
}

export const can = (right: Right) => !me || has(me, right)
/** `can` for a component: it renders again when the rights change. */
export const useCan = (right: Right) => { const who = useMe(); return !who || has(who, right) }

export const canChangeCard = (card: CardPeople) => !me || mayChangeCard(me, card)
export const canAnswer = (card: CardPeople) => !me || mayAnswer(me, card)
export const canAssign = (card: CardPeople, to: string | null) => !me || mayAssign(me, card, to)
export const canSeeProject = (project: string) => !me || seesProject(me, project)

/** What I may do with one card; renders again when my rights change. */
export function useCardRights(card: CardPeople | undefined) {
  useMe()
  return { change: canChangeCard(card ?? {}), answer: canAnswer(card ?? {}), take: canAssign(card ?? {}, me?.id ?? null), assign: can('cards.all'), write: can('cards.write') }
}
/** One of several rights, e.g. for what a whole area needs. */
export const useCanAny = (rights: readonly Right[]) => { const who = useMe(); return !who || rights.some((r) => has(who, r)) }

/** Only then names and pictures of people show: alone on a box everything looks as it always did. */
export const severalPeople = () => !!me && me.team.people > 1
export const useSeveralPeople = () => (useMe()?.team.people ?? 1) > 1
