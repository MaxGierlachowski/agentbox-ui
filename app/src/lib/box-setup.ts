// What is still open in the box's setup (agentbox: /api/box/setup). Each open part that fits the owner's work waits
// as a card in the board's first column (components/setup/SetupCards.tsx) until it is done or put away.
import { useSyncExternalStore } from 'react'
import { DEFAULT_PROJECT } from '@shared/types'
import { api, currentTarget } from '@/lib/connection'
import { useStore } from '@/lib/store'

export type SetupId = 'ai' | 'repos' | 'accounts' | 'toolkit' | 'soul' | 'browser' | 'devices'
type Area = { id: SetupId; card: boolean }

let cards: SetupId[] = []
let open: SetupId | null = null
const listeners = new Set<() => void>()
const changed = () => listeners.forEach((l) => l())
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }
const NONE: SetupId[] = []
// A newer box names parts this app has no card for yet (components/setup/SetupCards.tsx).
const WITH_CARD: SetupId[] = ['ai', 'repos', 'accounts', 'toolkit', 'soul', 'browser', 'devices']

/** The open parts as cards: on the default project's board, not among filtered cards. */
export function useSetupCards() {
  const list = useSyncExternalStore(subscribe, () => cards)
  const shown = useStore((s) => s.project === DEFAULT_PROJECT && !s.labelFilter.length)
  return shown ? list.filter((id) => WITH_CARD.includes(id)) : NONE
}
/** The same parts for Settings, whatever the board shows. */
export const useOpenSetups = () => useSyncExternalStore(subscribe, () => cards)
/** The part whose view is open. */
export const useOpenSetup = () => useSyncExternalStore(subscribe, () => open)
export const showSetup = (id: SetupId | null) => { open = id; changed() }

// Apps built before this break on parts they do not know, so the box names its newer ones only when asked for all.
const ALL = encodeURIComponent('{"json":{"all":true}}')

export async function loadSetup() {
  // A box before this feature answers 404.
  const areas = await api<{ json: Area[] }>(`/api/box/setup?data=${ALL}`).then((r) => r.json, () => null)
  if (areas) { cards = areas.filter((a) => a.card).map((a) => a.id); changed() }
}
export function clearSetup() {
  cards = NONE
  open = null
  changed()
}
export async function dismissSetup(id: SetupId) {
  await api('/api/box/setup/dismiss', { method: 'POST', json: { json: { id } } })
  cards = cards.filter((c) => c !== id)
  showSetup(null)
}

/** Only a page served by the box shares its address with the box's setup. */
export const servedByBox = () => currentTarget()?.kind === 'origin'
/** Opens the box's own page for one part; it comes back here when it is done. */
export const openSetupPage = (id: SetupId) => window.location.assign(id === 'devices' ? '/devices/?pair=1' : `/onboarding/?step=${id}&from=agentbox`)
