// The link of another box (shared/peer.ts), from opening it until Settings → Connected boxes takes it. It works once and
// holds a key, so it stays in memory and never becomes part of an address.
import { useSyncExternalStore } from 'react'
import { readBoxLink } from '../../../shared/peer.ts'

let held = ''
const listeners = new Set<() => void>()
const set = (link: string) => { held = link; listeners.forEach((l) => l()) }
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }

/** False: this is no link for connecting boxes. */
export function holdBoxLink(link: string) {
  if (!readBoxLink(link)) return false
  set(link)
  return true
}
export const heldBoxLink = () => held
export const dropBoxLink = () => set('')
export const useHeldBoxLink = () => useSyncExternalStore(subscribe, heldBoxLink, heldBoxLink)
