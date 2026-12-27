// Ace's settings and status as the backend has them, one copy for everything on the screen that shows or changes them.
import { useEffect, useSyncExternalStore } from 'react'
import type { SettingsView, SystemBotStatus } from '@shared/types'
import { loadBotSettings, saveBotSettings } from '@/lib/store'

type State = { view: SettingsView | null; error: string }
let state: State = { view: null, error: '' }
const listeners = new Set<() => void>()
const set = (next: State) => { state = next; listeners.forEach((f) => f()) }
const fail = (e: unknown) => set({ ...state, error: String((e as Error)?.message || e) })
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f) } }

const reload = () => loadBotSettings().then((view) => set({ view, error: '' }))
export const saveBot = (patch: Parameters<typeof saveBotSettings>[0]) => saveBotSettings(patch).then((view) => set({ view, error: '' })).catch(fail)
/** After an answer that carries only his status. */
export const setBotStatus = (change: Promise<SystemBotStatus>) => change.then((systemBot) => { if (state.view) set({ ...state, view: { ...state.view, systemBot } }) }).catch(fail)

const PENDING_MS = 2000

/** Loads fresh when the screen opens, and again and again while his profile is being created. */
export function useBotSettings() {
  const now = useSyncExternalStore(subscribe, () => state)
  useEffect(() => { reload().catch(fail) }, [])
  const pending = now.view?.systemBot.profile.mode === 'pending'
  useEffect(() => {
    if (!pending) return
    const timer = setInterval(() => reload().catch(() => { /* next time */ }), PENDING_MS)
    return () => clearInterval(timer)
  }, [pending])
  return now
}

