// Dictation in the desktop app with Apple's on-device recognizer (macOS 26, desktop-app/dictation/main.swift).
import { Channel } from '@tauri-apps/api/core'
import { invoke, isDesktop, isMac } from './desktop.web'
import { speechLang, type DictationStart } from './dictation.shared'

type Message = { type: 'unavailable' | 'installed' | 'denied' | 'listening' | 'end' | 'closed' } | { type: 'text'; text: string }
type Take = { onText: (text: string) => void; onEnd: (error?: string) => void }

// null: not tried yet. False while macOS downloads the language, or where there is none.
let ready: boolean | null = isDesktop && isMac ? null : false
const listeners = new Set<() => void>()
const setReady = (v: boolean) => { ready = v; listeners.forEach((fn) => fn()) }

export const macReady = () => ready === true
export const onMacReady = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn) } }

/** 'unavailable': dictate another way this time. */
export function startMac({ onText, onEnd }: Take): Promise<DictationStart | 'unavailable'> {
  if (ready === false) return Promise.resolve('unavailable')
  return new Promise((resolve) => {
    let over = false
    let heard = false
    const end = (error?: string) => {
      if (over) return
      over = true
      // Failed without a word: not usable here, dictate another way from now on.
      if (error && !heard) setReady(false)
      onEnd(error)
    }
    const events = new Channel<Message & { error?: string }>()
    events.onmessage = (m) => {
      if (m.type === 'listening') { setReady(true); resolve('listening') }
      if (m.type === 'text') { heard = true; onText(m.text) }
      if (m.type === 'denied') resolve('denied')
      if (m.type === 'unavailable') { setReady(false); resolve('unavailable') }
      if (m.type === 'installed') setReady(true)
      if (m.type === 'end') end(m.error)
      // The helper is gone without an answer or an end.
      if (m.type === 'closed') { resolve('unavailable'); end('interrupted') }
    }
    // An older shell or a failed start answers null.
    invoke<boolean>('dictation_start', { lang: speechLang, events }).then((started) => { if (!started) resolve('unavailable') })
  })
}
export const stopMac = () => { invoke('dictation_stop') }
export const cancelMac = () => { invoke('dictation_cancel') }
