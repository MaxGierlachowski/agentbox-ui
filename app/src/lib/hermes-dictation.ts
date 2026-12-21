// Live dictation through Hermes' own speech to text, for devices whose recognizer is missing or switched
// off (Firefox, macOS with Dictation off): the recording so far goes to POST /api/transcribe every few
// seconds and its text replaces what was shown; on stop the whole take is transcribed once more.
// Phones have no snapshots (expo-audio): there the text arrives when the take ends.
import { useRef, useState } from 'react'
import type { Upload } from '@shared/types'
import { api } from './connection'
import type { StartResult, VoiceRecorder } from './recorder'

export type LivePhase = 'idle' | 'listening' | 'finishing'

const EVERY_MS = 2500
const transcribe = async (audio: Upload) => (await api<{ text: string }>('/api/transcribe', { method: 'POST', json: audio, timeoutMs: 120_000 })).text

type Job = { alive: boolean; busy: boolean; timer?: ReturnType<typeof setInterval> }

export function useHermesDictation(rec: VoiceRecorder) {
  const [phase, setPhase] = useState<LivePhase>('idle')
  const job = useRef<Job | null>(null)

  const end = () => {
    const j = job.current
    job.current = null
    if (j) { j.alive = false; clearInterval(j.timer) }
    return j
  }

  return {
    phase,
    async start(onText: (text: string) => void): Promise<StartResult> {
      if ((await rec.start()) === 'denied') return 'denied'
      const j: Job = { alive: true, busy: false }
      // One request at a time: a slow speech to text skips a beat instead of piling up.
      j.timer = setInterval(async () => {
        if (j.busy) return
        j.busy = true
        try {
          const audio = await rec.snapshot()
          const text = audio && (await transcribe(audio))
          if (j.alive && text) onText(text)
        } catch { /* the final transcription reports errors */ } finally { j.busy = false }
      }, EVERY_MS)
      job.current = j
      setPhase('listening')
      return 'recording'
    },
    /** Ends the take; returns the audio and why when it could not be transcribed (to send as a voice message). */
    async stop(onText: (text: string) => void): Promise<{ audio: Upload; error: unknown } | null> {
      if (!end()) return null
      setPhase('finishing')
      try {
        const audio = await rec.stop()
        if (!audio) return null
        try { onText(await transcribe(audio)); return null } catch (error) { return { audio, error } }
      } finally { setPhase('idle') }
    },
    cancel() {
      if (!end()) return
      setPhase('idle')
      rec.cancel().catch(() => {})
    },
  }
}
