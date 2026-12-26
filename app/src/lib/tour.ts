// The tab tour after the onboarding (components/Tour.tsx, design-changes/onboarding-tour.md): five coach marks on
// the real tabs. Pending until it is finished or skipped, so an app closed during the tour shows it again.
import { useSyncExternalStore, type ComponentRef } from 'react'
import type { View } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'

const KEY = 'hk_tour'
let step: number | null = null
let after: (() => void) | undefined
const listeners = new Set<() => void>()
const set = (s: number | null) => { step = s; listeners.forEach((l) => l()) }

/** The step shown (0-based), null while no tour runs. */
export const useTourStep = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l) }, () => step)

/** Starts the tour; `then` runs once it ends (the onboarding's first task). */
export function startTour(then?: () => void) {
  after = then
  planTour()
  set(0)
}
/** Leaves the tour for the next time the board opens. */
export const planTour = () => AsyncStorage.setItem(KEY, '1').catch(() => {})
const planned = async () => (await AsyncStorage.getItem(KEY).catch(() => null)) === '1'
/** A tour that was planned or left unfinished (the app closed during it) starts. */
export async function resumeTour() {
  if (step === null && (await planned())) set(0)
}
/** Runs `then` once a tour that is still to come has ended, else at once. */
export async function afterTour(then: () => void) {
  if (await planned()) after = then
  else then()
}
export const goTour = (s: number) => set(s)
/** Finished or skipped: seen, and what was waiting for it runs. */
export function endTour() {
  AsyncStorage.removeItem(KEY).catch(() => {})
  set(null)
  const then = after
  after = undefined
  then?.()
}

// The elements the tour points at, by their testID: the tabs register themselves with `ref={tourTarget(id)}`.
export type Node = ComponentRef<typeof View>
const targets = new Map<string, Node>()
const refs = new Map<string, (v: Node | null) => void>()
export function tourTarget(id: string) {
  let ref = refs.get(id)
  if (!ref) { ref = (v) => { if (v) targets.set(id, v); else targets.delete(id) }; refs.set(id, ref) }
  return ref
}
export type Rect = { x: number; y: number; width: number; height: number }
const measure = (v: Node) => new Promise<Rect>((res) => v.measureInWindow((x, y, width, height) => res({ x, y, width, height })))
/** The first of `ids` that is on screen, in window coordinates. */
export async function measureTarget(ids: string[]): Promise<(Rect & { id: string }) | null> {
  for (const id of ids) {
    const v = targets.get(id)
    if (!v) continue
    const r = await measure(v)
    if (r.width > 0 && r.height > 0) return { ...r, id }
  }
  return null
}
export const measureView = measure
