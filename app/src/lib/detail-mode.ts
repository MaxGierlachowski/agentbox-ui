// How a detail (a board chat, a Chat-tab thread, a plugin item, a chat's agents and artifacts) opens in the wide
// layout (ADR 0045): next to the tab as today (side), as a large dialog over the dimmed tab (popover) or over the whole
// area under the header (full), like Notion's page-open menu. One choice per device, kept in AsyncStorage; switching
// only restyles the pane's container in DesktopHome, so the detail is not remounted. Phone and narrow windows ignore it.
import { useSyncExternalStore } from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'

export type DetailMode = 'side' | 'popover' | 'full'
export const DETAIL_MODES: readonly DetailMode[] = ['side', 'popover', 'full']
const KEY = 'hk_detail_mode'
export const isDetailMode = (v: unknown): v is DetailMode => DETAIL_MODES.includes(v as DetailMode)

let mode: DetailMode = 'side'
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())
AsyncStorage.getItem(KEY).then((v) => { if (isDetailMode(v) && v !== mode) { mode = v; emit() } }, () => {})

export const getDetailMode = () => mode
export function setDetailMode(next: DetailMode) {
  if (!isDetailMode(next) || next === mode) return
  mode = next
  emit()
  AsyncStorage.setItem(KEY, next).catch(() => {})
}
export function useDetailMode(): DetailMode {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l) }, () => mode)
}
