// Live dictation in the browser and the desktop app. The Mac app uses Apple's on-device recognizer
// (mac-dictation.web.ts, macOS 26); everything else the Web Speech API (Chrome, Edge, Safari, the macOS WebView).
// Firefox has none: Hermes' speech to text fills the field instead (hermes-dictation.ts).
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { fluent, speechLang } from './dictation.shared'
import type { Dictation, DictationStart } from './dictation.shared'
import { cancelMac, macReady, onMacReady, startMac, stopMac } from './mac-dictation.web'

export type { Dictation, DictationStart } from './dictation.shared'
export { joinWords, speechLang } from './dictation.shared'

// lib.dom has the events but not the recognizer itself (still prefixed in WebKit).
type Recognizer = {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: ((e: SpeechRecognitionEvent) => void) | null
  onerror: ((e: SpeechRecognitionErrorEvent) => void) | null
  onend: (() => void) | null
  start(): void
  stop(): void
  abort(): void
}
type RecognizerClass = new () => Recognizer

const Recognizer: RecognizerClass | undefined = typeof window === 'undefined'
  ? undefined
  : ((window as unknown as { SpeechRecognition?: RecognizerClass }).SpeechRecognition
    || (window as unknown as { webkitSpeechRecognition?: RecognizerClass }).webkitSpeechRecognition)

type Session = { stop(): void; abort(): void; text: ReturnType<typeof fluent>; error?: string }

export function useDictation(): Dictation {
  const [listening, setListening] = useState(false)
  const onDevice = useSyncExternalStore(onMacReady, macReady, macReady)
  const session = useRef<Session | null>(null)
  const drop = () => {
    const s = session.current
    session.current = null
    setListening(false)
    s?.text.drop()
    s?.abort()
  }
  useEffect(() => drop, [])

  return {
    available: !!Recognizer || onDevice,
    onDevice,
    listening,
    async start(onText, onEnd): Promise<DictationStart> {
      if (session.current) return 'listening'
      const text = fluent(onText)
      const finish = (s: Session, error?: string) => {
        if (session.current !== s) return
        session.current = null
        setListening(false)
        text.flush()
        onEnd(error)
      }

      const mac: Session = { stop: stopMac, abort: cancelMac, text }
      session.current = mac
      const started = await startMac({
        onText: (all) => { if (session.current === mac) text.push(all.trim()) },
        onEnd: (error) => finish(mac, error),
      })
      if (session.current !== mac) return 'listening' // cancelled meanwhile
      if (started === 'listening') { setListening(true); return started }
      if (started === 'denied') { session.current = null; return started }

      if (!Recognizer) { session.current = null; throw new Error('Speech recognition is not available here') }
      // Ask for the microphone first: a refusal here is the user's, an error from the recognizer
      // afterwards means its service is not usable (the composer then records a voice message).
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
        stream.getTracks().forEach((t) => t.stop())
      } catch (e) {
        session.current = null
        if (e instanceof Error && /NotAllowed|Permission|denied|Security/i.test(`${e.name} ${e.message}`)) return 'denied'
        throw e
      }
      if (session.current !== mac) return 'listening'
      const rec = new Recognizer()
      rec.lang = navigator.language || speechLang
      rec.continuous = true
      rec.interimResults = true
      const s: Session = { stop: () => rec.stop(), abort: () => rec.abort(), text }
      // results holds the whole session: final parts and the one still changing.
      rec.onresult = (e) => {
        if (session.current !== s) return
        text.push(Array.from(e.results, (r) => r[0]?.transcript.trim() || '').filter(Boolean).join(' '))
      }
      rec.onerror = (e) => { s.error = e.error }
      // WebKit may report the error after "end": give it a moment to arrive.
      rec.onend = () => { if (session.current === s) { setListening(false); setTimeout(() => finish(s, s.error), 100) } }
      session.current = s
      setListening(true)
      rec.start()
      return 'listening'
    },
    stop() { session.current?.stop() },
    cancel() {
      if (session.current) drop()
    },
  }
}
