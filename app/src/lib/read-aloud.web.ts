import { getBackend } from './connection'

export type Playback = 'idle' | 'loading' | 'playing' | 'blocked' | 'retry' | 'unavailable'
type Reading = { cancel: () => void; resume?: () => void }
let active: Reading | undefined
export function stopReading() { active?.cancel() }

export function readAnswer(session: string, message: number | undefined, parts: string[], language: string, host: boolean, update: (state: Playback) => void) {
  stopReading()
  const controller = new AbortController()
  const { signal } = controller
  let timer: ReturnType<typeof setTimeout>
  let player: HTMLAudioElement | undefined
  let url: string | undefined
  let utterance: SpeechSynthesisUtterance | undefined
  let index = 0
  const backend = getBackend()
  let prefetched: Promise<Blob | 'unavailable' | 'retry'> | undefined

  const clearAudio = () => {
    player?.pause()
    if (url) URL.revokeObjectURL(url)
    url = undefined
  }
  const done = (state: Playback) => {
    if (signal.aborted) return
    active = undefined
    controller.abort()
    clearTimeout(timer)
    clearAudio()
    player = undefined
    prefetched = undefined
    if (utterance) window.speechSynthesis?.cancel()
    update(state)
  }
  const reading: Reading = { cancel: () => done('idle') }
  active = reading
  document.addEventListener('visibilitychange', () => { if (document.hidden) reading.cancel() }, { signal })
  window.addEventListener('pagehide', reading.cancel, { signal })

  const next = () => {
    if (signal.aborted) return
    clearTimeout(timer)
    clearAudio()
    utterance = undefined
    if (++index === parts.length) done('idle')
    else if (host) playHost()
    else speak()
  }
  async function fetchChunk(chunk: number): Promise<Blob | 'unavailable' | 'retry'> {
    try {
      const response = await backend?.fetch('/api/sessions/' + encodeURIComponent(session) + '/speech', {
        method: 'POST', json: { message, chunk, language }, signal,
      })
      if (!response?.ok || !response.blob) {
        response?.cancel()
        return !response || [404, 503].includes(response.status) ? 'unavailable' : 'retry'
      }
      return await response.blob()
    } catch { return 'retry' }
  }
  async function playHost() {
    if (!message || signal.aborted) return done('unavailable')
    host = true
    update('loading')
    try {
      const audio = await (prefetched ?? fetchChunk(index))
      prefetched = undefined
      if (signal.aborted || backend !== getBackend()) return done('idle')
      if (typeof audio === 'string') return done(audio)
      url = URL.createObjectURL(audio)
      // Reuse the element that received the tap. Fetch at most one sentence ahead.
      const element = player ??= new Audio()
      element.src = url
      element.onended = next
      element.onerror = () => done('retry')
      const play = async () => {
        reading.resume = undefined
        try {
          await element.play()
          if (signal.aborted || player !== element) return
          update('playing')
          if (index + 1 < parts.length) prefetched = fetchChunk(index + 1)
        } catch (error) {
          if (signal.aborted) return
          if (!(error instanceof Error && error.name === 'NotAllowedError')) return done('retry')
          reading.resume = play
          update('blocked')
        }
      }
      await play()
    } catch { done('retry') }
  }
  function speak() {
    if (signal.aborted) return
    let started = false
    const engine = window.speechSynthesis
    const fail = () => {
      if (signal.aborted || host) return
      clearTimeout(timer)
      if (started || index) return done('retry')
      host = true
      if (utterance) engine?.cancel()
      playHost()
    }
    try {
      const voices = engine?.getVoices()
      const voice = voices?.find((voice) => voice.localService && voice.lang.toLowerCase().split(/[-_]/)[0] === language)
      if (!voice) return fail()
      const sentence = utterance = new SpeechSynthesisUtterance(parts[index])
      sentence.voice = voice
      sentence.lang = voice.lang
      sentence.onstart = () => {
        if (signal.aborted || host) return
        started = true
        clearTimeout(timer)
        timer = setTimeout(fail, 60000)
      }
      sentence.onerror = fail
      sentence.onend = () => { if (!host && utterance === sentence) next() }
      timer = setTimeout(fail, 4000)
      update('playing')
      engine.speak(sentence)
    } catch { fail() }
  }
  // An empty inventory at startup is common. Wait briefly for the local voice list.
  if (host) playHost()
  else {
    try {
      const engine = window.speechSynthesis
      if (engine && !engine.getVoices().length) {
        update('loading')
        const ready = () => {
          engine.removeEventListener('voiceschanged', ready)
          clearTimeout(timer)
          speak()
        }
        engine.addEventListener('voiceschanged', ready, { once: true, signal })
        timer = setTimeout(ready, 800)
      } else speak()
    } catch { playHost() }
  }
  return reading
}
