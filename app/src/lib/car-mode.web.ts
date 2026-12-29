import { useSyncExternalStore } from 'react'
import { isDesktop } from './desktop'

function preference(key: string, apply?: (value: boolean) => void) {
  const listeners = new Set<() => void>()
  let value = false
  const get = () => value
  const update = (next: boolean) => {
    value = next
    apply?.(next)
    listeners.forEach((listener) => listener())
  }
  if (typeof window !== 'undefined' && !isDesktop) {
    try { update(localStorage.getItem(key) === '1') } catch { update(false) }
    window.addEventListener('storage', (event) => {
      if (event.key === key || event.key === null) update(event.newValue === '1')
    })
  }
  const subscribe = (listener: () => void) => {
    listeners.add(listener)
    return () => { listeners.delete(listener) }
  }
  return {
    get,
    useValue: () => useSyncExternalStore(subscribe, get, get),
    set(next: boolean) {
      update(next)
      try { localStorage.setItem(key, next ? '1' : '0'); return true } catch { return false }
    },
  }
}

const car = preference('hk_car_mode', (value) => document.documentElement.toggleAttribute('data-car', value))
const host = preference('hk_car_speech_host')
export const carMode = car.get
export const useCarMode = car.useValue
export const setCarMode = car.set
export const useHostSpeech = host.useValue
export const setHostSpeech = host.set
