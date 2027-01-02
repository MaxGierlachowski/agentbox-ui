// How large the text of a chat is, in points: messages, code, tool output and the message field. One choice per
// device (Settings → General), kept in AsyncStorage: three steps down and three up from the default. Texts outside
// a chat (settings, board, documents) keep their size.
import { useSyncExternalStore } from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { useCarMode } from './car-mode'
import { isWebDesktop } from './web-input'

// 17 on a phone (Apple's Body, Material's Body Large is 16), 15 with a mouse (docs/design.md "Typography").
export const DEFAULT_CHAT_SIZE = isWebDesktop ? 15 : 17
export const CHAT_SIZES: readonly number[] = [-3, -2, -1, 0, 1, 2, 3].map((step) => DEFAULT_CHAT_SIZE + step)
/** Code and tool output get no smaller than this. */
export const MIN_CODE_SIZE = 11
const KEY = 'hk_chat_size'

let size = DEFAULT_CHAT_SIZE
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())
// A size chosen before the default moved (16 on a phone until 0.41) may be outside the steps now: the nearest one.
const nearest = (n: number) => Math.min(CHAT_SIZES[CHAT_SIZES.length - 1], Math.max(CHAT_SIZES[0], Math.round(n)))
AsyncStorage.getItem(KEY).then((v) => {
  const n = v == null ? NaN : Number(v)
  if (!Number.isFinite(n)) return
  const next = nearest(n)
  if (next !== size) { size = next; emit() }
}, () => {})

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
/** The text of a tool card in a chat: 3 points under the messages on a phone (17 → 14), 2 with a mouse (15 → 13). */
export function useToolText() {
  const fontSize = Math.max(MIN_CODE_SIZE, useChatSize() - (isWebDesktop ? 2 : 3))
  return { fontSize, lineHeight: Math.round(fontSize * 1.35) }
}
/** The style of raw text in a chat: commands, tool output. */
export function useChatMono() {
  const fontSize = Math.max(MIN_CODE_SIZE, Math.round(useChatSize() * 0.8))
  return { fontSize, lineHeight: Math.round(fontSize * 1.4) }
}
