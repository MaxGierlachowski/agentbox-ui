// Live dictation through Hermes' own speech to text, for devices whose recognizer is missing or switched
// off (Firefox, macOS with Dictation off): the recording so far goes to POST /api/transcribe every few
// seconds and its text replaces what was shown; on stop the whole take is transcribed once more.
// Phones have no snapshots (expo-audio): there the text arrives when the take ends.
import { useInsertionEffect, useRef, useState } from 'react'
import type { Upload } from '@shared/types'
import { api } from './connection'
import type { StartResult, VoiceRecorder } from './recorder'

export type LivePhase = 'idle' | 'listening' | 'finishing'

const EVERY_MS = 2500
export const transcribe = async (audio: Upload, signal?: AbortSignal) => (await api<{ text: string }>('/api/transcribe', { method: 'POST', json: audio, signal, timeoutMs: 120_000 })).text

type Job = { alive: boolean; busy: boolean; timer?: ReturnType<typeof setInterval> }

export function useHermesDictation(rec: VoiceRecorder, cancelFinalOnClose: boolean) {
  const [phase, setPhase] = useState<LivePhase>('idle')
  const job = useRef<Job | null>(null)

  const controller = useRef<AbortController | null>(null)
  // Hidden tabs keep their state. Only dispose of the job when the composer unmounts.
  useInsertionEffect(() => () => {
    controller.current?.abort()
    end()
  }, [])
  const end = () => {
    const j = job.current
    job.current = null
    if (j) { j.alive = false; clearInterval(j.timer) }
    return j
  }

  return {
    phase,
    async start(onText: (text: string) => void): Promise<StartResult> {
      const capture = new AbortController()
      controller.current = capture
      if ((await rec.start()) === 'denied') return 'denied'
      if (capture.signal.aborted) { await rec.cancel(); return 'denied' }
      const j: Job = { alive: true, busy: false }
      // One request at a time: a slow speech to text skips a beat instead of piling up.
      j.timer = setInterval(async () => {
        if (j.busy) return
        j.busy = true
        try {
          const audio = await rec.snapshot()
          const text = audio && j.alive && (await transcribe(audio, capture.signal))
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
      const signal = controller.current?.signal
      // Ordinary replies finish into the saved draft even after leaving the thread.
      if (!cancelFinalOnClose) controller.current = null
      setPhase('finishing')
      try {
        const audio = await rec.stop()
        if (!audio || signal?.aborted) return null
        try {
          const result = await transcribe(audio, signal)
          if (!signal?.aborted) onText(result)
          return null
        } catch (error) { return signal?.aborted ? null : { audio, error } }
      } finally { setPhase('idle') }
    },
    cancel() {
      controller.current?.abort()
      if (!end()) return
      setPhase('idle')
      rec.cancel().catch(() => {})
    },
  }
}
