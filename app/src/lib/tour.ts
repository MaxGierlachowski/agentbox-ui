// The tour after the onboarding (components/Tour.tsx, design-changes/onboarding-tour.md): coach marks on the real
// app. Pending until it is finished or skipped, so an app closed during the tour shows it again.
import { useSyncExternalStore, type ComponentRef } from 'react'
import { Dimensions, type View } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'

const KEY = 'hk_tour'
let step: number | null = null
/** The first task: only the button of the last step opens it. */
let first: (() => void) | undefined
/** What waits for the end of the tour, finished or skipped. */
let after: (() => void) | undefined
const listeners = new Set<() => void>()
const set = (s: number | null) => { step = s; listeners.forEach((l) => l()) }

/** The step shown (its place in the tour's list), null while no tour runs. */
export const useTourStep = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l) }, () => step)

/** Starts the tour. Its last button opens the new chat with ideas, or runs `firstTask`; skipping stays on the board. */
export function startTour(firstTask?: () => void) {
  first = firstTask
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
/** Finished or skipped: seen, and what was waiting for it runs. `begin`: the first task was asked for. */
export function endTour(begin?: () => void) {
  AsyncStorage.removeItem(KEY).catch(() => {})
  set(null)
  const then = after ?? (begin && (first ?? begin))
  after = first = undefined
  then?.()
}

// The elements the tour points at, by their testID: they register themselves with `ref={tourTarget(id)}`.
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
/** Where an element is, in window coordinates; null while it is not on screen. */
export async function measureTarget(id: string): Promise<Rect | null> {
  const v = targets.get(id)
  if (!v) return null
  const r = await measure(v)
  const { width, height } = Dimensions.get('window')
  return r.width > 0 && r.height > 0 && r.x >= 0 && r.x < width && r.y >= 0 && r.y < height ? r : null
}
export const measureView = measure
