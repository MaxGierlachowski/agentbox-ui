// Live dictation on phones: the system's speech recognizer (iOS SFSpeechRecognizer, Android
// SpeechRecognizer) through expo-speech-recognition. Web / desktop: dictation.web.ts.
// The composer shows the words while they are spoken; where no recognizer works it falls back to a
// voice message (recorder.ts).
import { useEffect, useRef, useState } from 'react'
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition'
import { joinWords, speechLang, type Dictation } from './dictation.shared'

export type { Dictation, DictationStart } from './dictation.shared'
export { joinWords, speechLang } from './dictation.shared'

type Session = { final: string; onText: (text: string) => void; onEnd: (error?: string) => void; error?: string }

export function useDictation(): Dictation {
  const [available] = useState(() => { try { return ExpoSpeechRecognitionModule.isRecognitionAvailable() } catch { return false } })
  const [listening, setListening] = useState(false)
  const session = useRef<Session | null>(null)

  // Continuous mode works in segments: a final result closes one, interim results cover the next.
  useSpeechRecognitionEvent('result', (e) => {
    const s = session.current
    if (!s) return
    const text = joinWords(s.final, (e.results[0]?.transcript || '').trim())
    if (e.isFinal) s.final = text
    s.onText(text)
  })
  useSpeechRecognitionEvent('error', (e) => { if (session.current) session.current.error = e.error })
  useSpeechRecognitionEvent('end', () => {
    const s = session.current
    session.current = null
    setListening(false)
    s?.onEnd(s.error)
  })
  // Closing the chat mid-sentence must not leave the microphone on.
  useEffect(() => () => { if (session.current) { session.current = null; ExpoSpeechRecognitionModule.abort() } }, [])

  return {
    available,
    listening,
    async start(onText, onEnd) {
      const perm = await ExpoSpeechRecognitionModule.requestPermissionsAsync()
      if (!perm.granted) return 'denied'
      session.current = { final: '', onText, onEnd }
      setListening(true)
      ExpoSpeechRecognitionModule.start({ lang: speechLang, interimResults: true, continuous: true, addsPunctuation: true, iosTaskHint: 'dictation' })
      return 'listening'
    },
    stop() { ExpoSpeechRecognitionModule.stop() },
    cancel() {
      if (!session.current) return
      session.current = null
      setListening(false)
      ExpoSpeechRecognitionModule.abort()
    },
  }
}
