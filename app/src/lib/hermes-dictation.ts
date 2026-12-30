// Live dictation through Hermes' own speech to text, for devices whose recognizer is missing or switched off
// (Firefox, a Mac before macOS 26 with Dictation off). It cannot stream, and on a box it shares the CPU with
// everything else, so it gets little to do: the take is cut into parts of at most 28 s (lib/phrases.ts), a finished
// part is transcribed once, only the part being spoken again and again, and after each request the box gets a longer
// break than the request took. On stop only the rest is left; a short take is transcribed once more as a whole.
// Phones have no audio while recording (expo-audio): there the text arrives when the take ends.
import { useInsertionEffect, useRef, useState } from 'react'
import type { Upload } from '@shared/types'
import { api } from './connection'
import { joinWords } from './dictation.shared'
import { Phrases, wav } from './phrases'
import type { StartResult, VoiceRecorder } from './recorder'
import { blobToBase64 } from './upload.web'

export type LivePhase = 'idle' | 'listening' | 'finishing'

const PAUSE_MS = 1500
export const transcribe = async (audio: Upload, signal?: AbortSignal) => (await api<{ text: string }>('/api/transcribe', { method: 'POST', json: audio, signal, timeoutMs: 120_000 })).text
const transcribePart = async (part: Float32Array[], signal: AbortSignal) =>
  transcribe({ name: 'voice.wav', type: 'audio/wav', data: await blobToBase64(new Blob([wav(part)], { type: 'audio/wav' })) }, signal)
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

type Job = {
  alive: boolean
  signal: AbortSignal
  /** null: no live audio here, the recording so far is sent instead. */
  phrases: Phrases | null
  /** How many pieces of the open part the last request had. */
  heard: number
  /** The text of the finished parts. */
  done: string
  /** A finished part on its way. */
  part?: Promise<void>
  /** A finished part could not be transcribed: its words are missing in `done`. */
  failed?: boolean
}

export function useHermesDictation(rec: VoiceRecorder, cancelFinalOnClose: boolean) {
  const [phase, setPhase] = useState<LivePhase>('idle')
  const job = useRef<Job | null>(null)

  const controller = useRef<AbortController | null>(null)
  const end = () => {
    const j = job.current
    job.current = null
    if (j) j.alive = false
    return j
  }

  // Closing the chat ends it; a hidden tab keeps its composer and only stops the microphone.
  useInsertionEffect(() => () => { controller.current?.abort(); end() }, [])

  const finishPart = async (j: Job, part: Float32Array[]) => {
    try { j.done = joinWords(j.done, await transcribePart(part, j.signal)) } catch { j.failed = true }
  }

  /** One request: the next finished part, else what is being spoken. */
  const step = async (j: Job, onText: (text: string) => void) => {
    const part = j.phrases?.next()
    if (part) {
      j.part = finishPart(j, part)
      await j.part
      j.heard = 0
      if (j.alive) onText(j.done)
      return
    }
    const open = j.phrases?.current()
    if (open?.length === j.heard) return
    j.heard = open?.length ?? 0
    const recorded = j.phrases ? null : await rec.snapshot()
    const text = open ? await transcribePart(open, j.signal) : recorded && (await transcribe(recorded, j.signal))
    if (j.alive && text) onText(joinWords(j.done, text))
  }

  const follow = async (j: Job, onText: (text: string) => void) => {
    while (j.alive) {
      const asked = Date.now()
      // The final transcription reports errors.
      await step(j, onText).catch(() => {})
      await sleep(Math.max(PAUSE_MS, (Date.now() - asked) * 1.5))
    }
  }

  /** What is left of a long take; '' for a short one, or when a part is missing: then the whole take is transcribed. */
  const rest = async (j: Job) => {
    await j.part
    if (!j.phrases || !j.done) return ''
    j.phrases.close()
    for (let part = j.phrases.next(); part && !j.failed; part = j.phrases.next()) await finishPart(j, part)
    return j.failed ? '' : j.done
  }

  return {
    phase,
    async start(onText: (text: string) => void): Promise<StartResult> {
      const capture = new AbortController()
      controller.current = capture
      if ((await rec.start()) === 'denied') return 'denied'
      if (capture.signal.aborted) { await rec.cancel(); return 'denied' }
      const phrases = new Phrases()
      const j: Job = { alive: true, signal: capture.signal, phrases: (await rec.listen((piece) => phrases.push(piece))) ? phrases : null, heard: 0, done: '' }
      if (capture.signal.aborted) { await rec.cancel(); return 'denied' }
      job.current = j
      setPhase('listening')
      follow(j, onText)
      return 'recording'
    },
    /** Ends the take; returns the audio and why when it could not be transcribed (to send as a voice message). */
    async stop(onText: (text: string) => void): Promise<{ audio: Upload; error: unknown } | null> {
      const j = end()
      if (!j) return null
      // An ordinary reply can still finish into its saved draft after leaving the thread.
      if (!cancelFinalOnClose) controller.current = null
      setPhase('finishing')
      try {
        const audio = await rec.stop()
        if (!audio || j.signal.aborted) return null
        const text = await rest(j)
        if (j.signal.aborted) return null
        try {
          const result = text || await transcribe(audio, j.signal)
          if (!j.signal.aborted) onText(result)
          return null
        } catch (error) { return j.signal.aborted ? null : { audio, error } }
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
