// The box's setup (agentbox: /api/box/setup and /api/box/onboarding), the same on every device: which parts are done,
// left for later or still open. Each open part that fits the owner's work waits as a card in the board's first
// column (components/setup/SetupCards.tsx) until it is done or put away. The chat with Ace (app/setup.tsx) and every
// place that finishes a part call loadSetup(), so it is gone everywhere at once.
import { useSyncExternalStore } from 'react'
import { router } from 'expo-router'
import { DEFAULT_PROJECT } from '@shared/types'
import { boxGet, boxPost, type AiStatus, type Onboarding, type SetupArea, type SetupId } from '@/lib/box-api'
import { ApiError, currentTarget } from '@/lib/connection'
import { can, useCanAny } from '@/lib/me'
import { showNewColumn, useStore } from '@/lib/store'

export type { SetupId }
/** A newer box may name parts this app has no card or step for: they are left out. */
export const SETUP_IDS: SetupId[] = ['ai', 'you', 'repos', 'accounts', 'toolkit', 'soul', 'routines', 'browser', 'devices']

/** `onboarding` is null on a box from before the setup in the app. `aceNeedsKey`: a Claude plan is for the coding agents
 *  only, Ace thinks with an API key. */
export type Setup = { areas: SetupArea[]; onboarding: Onboarding | null; aceNeedsKey: boolean }

/** Whoever has none of these cannot see or do anything of the setup. */
const RIGHTS = ['ace.manage', 'apps.manage', 'code.manage', 'ai.manage'] as const
const NONE: SetupId[] = []
let setup: Setup | null = null
let cards = NONE
const listeners = new Set<() => void>()
const changed = () => listeners.forEach((l) => l())
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }

/** The state of the whole setup; null until it is loaded. */
export const useSetup = () => useSyncExternalStore(subscribe, () => setup)
/** The open parts as cards: on the default project's board, not among filtered cards. */
export function useSetupCards() {
  const list = useSyncExternalStore(subscribe, () => cards)
  const shown = useStore((s) => s.project === DEFAULT_PROJECT && !s.labelFilter.length)
  return useCanAny(RIGHTS) && shown ? list : NONE
}
/** The same parts for Settings, whatever the board shows. */
export function useOpenSetups() {
  const list = useSyncExternalStore(subscribe, () => cards)
  return useCanAny(RIGHTS) ? list : NONE
}
/** Opens a part's page (app/step/[id].tsx); `instead` of the one that is shown. */
export const showSetup = (id: SetupId, instead?: boolean) => router[instead ? 'replace' : 'push'](`/step/${id}`)

/** Null when the box has no such setup, or cannot be reached. */
export async function loadSetup(): Promise<Setup | null> {
  if (!RIGHTS.some((right) => can(right))) return null
  // A box before this feature answers 404.
  const [areas, onboarding, aceNeedsKey] = await Promise.all([
    // Apps built before this break on parts they do not know, so the box names its newer ones only when asked for all.
    boxGet<SetupArea[]>('setup', { all: true }).catch(() => null),
    boxGet<Onboarding>('onboarding/get').catch((e) => (e instanceof ApiError && e.status === 404 ? null : setup?.onboarding ?? null)),
    // Does not change while the app is open.
    setup?.aceNeedsKey ?? boxGet<AiStatus>('ai/status').then((ai) => ai.planForAce !== 'shared', () => false),
  ])
  if (!areas) return null
  setup = { areas: areas.filter((a) => SETUP_IDS.includes(a.id)), onboarding, aceNeedsKey }
  // A box that cannot do the steps from here gets no cards for them.
  cards = onboarding ? setup.areas.filter((a) => a.card).map((a) => a.id) : NONE
  if (cards.length) showNewColumn()
  changed()
  return setup
}
export function clearSetup() {
  setup = null
  cards = NONE
  changed()
}
/** Saves answers or progress. `completed` and `later` are added to what the box knows. */
export async function saveSetup(patch: Partial<Onboarding>) {
  await boxPost<Onboarding>('onboarding/save', patch)
  await loadSetup()
}
/** "I don't need this": its card is gone on every device; the settings still have it. */
export async function dismissSetup(id: SetupId) {
  await boxPost('setup/dismiss', { id })
  cards = cards.filter((c) => c !== id)
  changed()
  loadSetup()
}

/** Only a page served by the box shares its address with the box's setup. */
export const servedByBox = () => currentTarget()?.kind === 'origin'
/** Opens the box's own page for one part; it comes back here when it is done. */
export const openSetupPage = (id: SetupId) => window.location.assign(id === 'devices' ? '/devices/?pair=1' : `/onboarding/?step=${id}&from=agentbox`)
