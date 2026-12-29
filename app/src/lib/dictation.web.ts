// Live dictation in the browser and the desktop app: the Web Speech API (Chrome, Edge, Safari, the
// macOS WebView). Firefox has none: the composer records a voice message there instead.
import { useEffect, useRef, useState } from 'react'
import { speechLang } from './dictation.shared'
import type { Dictation, DictationStart } from './dictation.shared'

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

type Session = { rec: Recognizer; onText: (text: string) => void; onEnd: (error?: string) => void; error?: string }

export function useDictation(): Dictation {
  const [listening, setListening] = useState(false)
  const generation = useRef(0)
  const session = useRef<Session | null>(null)
  useEffect(() => () => { generation.current++; const s = session.current; session.current = null; s?.rec.abort() }, [])

  return {
    available: !!Recognizer,
    listening,
    async start(onText, onEnd): Promise<DictationStart> {
      const attempt = ++generation.current
      if (!Recognizer) throw new Error('Speech recognition is not available here')
      // Ask for the microphone first: a refusal here is the user's, an error from the recognizer
      // afterwards means its service is not usable (the composer then records a voice message).
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
        stream.getTracks().forEach((t) => t.stop())
      } catch (e) {
        if (e instanceof Error && /NotAllowed|Permission|denied|Security/i.test(`${e.name} ${e.message}`)) return 'denied'
        throw e
      }
      if (generation.current !== attempt) return 'denied'
      const rec = new Recognizer()
      rec.lang = navigator.language || speechLang
      rec.continuous = true
      rec.interimResults = true
      const s: Session = { rec, onText, onEnd }
      // results holds the whole session: final parts and the one still changing.
      rec.onresult = (e) => {
        if (session.current !== s) return
        onText(Array.from(e.results, (r) => r[0]?.transcript.trim() || '').filter(Boolean).join(' '))
      }
      rec.onerror = (e) => { s.error = e.error }
      rec.onend = () => {
        if (session.current !== s) return
        session.current = null
        setListening(false)
        // WebKit may report the error after "end": give it a moment to arrive.
        setTimeout(() => { if (generation.current === attempt) onEnd(s.error) }, 100)
      }
      session.current = s
      setListening(true)
      rec.start()
      return 'listening'
    },
    stop() { session.current?.rec.stop() },
    cancel() {
      generation.current++
      const s = session.current
      if (!s) return
      session.current = null
      setListening(false)
      s.rec.abort()
    },
  }
}
