// How large the text of a chat is, in points: messages, code, tool output and the message field. One choice per
// device (Settings → General), kept in AsyncStorage: three steps down and three up from the default. Texts outside
// a chat (settings, board, documents) keep their size.
import { useSyncExternalStore } from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { useCarMode } from './car-mode'
import { isWebDesktop } from './web-input'

export const DEFAULT_CHAT_SIZE = isWebDesktop ? 15 : 16
export const CHAT_SIZES: readonly number[] = [-3, -2, -1, 0, 1, 2, 3].map((step) => DEFAULT_CHAT_SIZE + step)
/** Code and tool output get no smaller than this. */
export const MIN_CODE_SIZE = 11
const KEY = 'hk_chat_size'

let size = DEFAULT_CHAT_SIZE
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())
AsyncStorage.getItem(KEY).then((v) => { const n = Number(v); if (CHAT_SIZES.includes(n) && n !== size) { size = n; emit() } }, () => {})

export function setChatSize(next: number) {
  if (!CHAT_SIZES.includes(next) || next === size) return
  size = next
  emit()
  AsyncStorage.setItem(KEY, String(next)).catch(() => {})
}
// Keep the same step on this device when the browser switches to larger text.
export function useChatSizeOffset() {
  return useCarMode() ? 20 - DEFAULT_CHAT_SIZE : 0
}

export function useChatSize(): number {
  const offset = useChatSizeOffset()
  return offset + useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l) }, () => size)
}

/** The style of a chat text; `smaller`: points below the messages. */
export function useChatText({ leading = 1.4, smaller = 0 } = {}) {
  const fontSize = useChatSize() - smaller
  return { fontSize, lineHeight: Math.round(fontSize * leading) }
}
/** The style of raw text in a chat: commands, tool output. */
export function useChatMono() {
  const fontSize = Math.max(MIN_CODE_SIZE, Math.round(useChatSize() * 0.8))
  return { fontSize, lineHeight: Math.round(fontSize * 1.4) }
}
