// A car's QR code (ADR 0057) from opening or scanning it until app/car.tsx pairs it or it is dropped. It holds a
// one-time secret, so it stays in memory and never becomes part of an address. Small on purpose: +native-intent loads it.
import { useSyncExternalStore } from 'react'
import { readCarLink, type CarLink } from '@shared/car-link'

let held: CarLink | null = null
/** The demo's made-up car (/demo?car=…): '' for a real one. */
let demo = ''
const listeners = new Set<() => void>()
const set = (car: CarLink | null, variant = '') => { held = car; demo = variant; listeners.forEach((l) => l()) }
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }

/** False: this is no car's code. */
export function holdCarLink(text: string) {
  const car = readCarLink(text)
  if (car) set(car)
  return !!car
}
export const heldCar = () => held
export const dropCar = () => set(null)
export const useHeldCar = () => useSyncExternalStore(subscribe, heldCar, heldCar)

/** The demo: "Polestar 4", which answers after a moment; `unreachable` never does, `refused` was not let in. */
export const holdDemoCar = (variant: string) => set({ endpointId: 'd'.repeat(64), name: 'Polestar 4', secret: 'a'.repeat(32) }, variant || 'ok')
export const demoCar = () => demo
