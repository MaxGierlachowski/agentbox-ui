import { AppState } from 'react-native'
import { createAudioPlayer, setAudioModeAsync } from 'expo-audio'
import { File, Paths } from 'expo-file-system'
import { getBackend } from './connection'
import { speechBytes, speechPath, speechRequest, type Playback, type Reading } from './speech-audio'

// Phones use the paired backend. Only the current excerpt needs a temporary file.
export const useLocalLanguages = () => ''
let active: Reading | undefined
let sequence = 0
let captures = 0
// Switching the iOS audio session to playback would stop a recorder in progress.
export function suspendReading() {
  captures++
  stopReading()
  return () => { captures-- }
}
export function stopReading() { active?.cancel() }

export function readAnswer(session: string, message: number | undefined, parts: string[], _language: string, host: boolean, update: (state: Playback) => void): Reading {
  stopReading()
  const controller = new AbortController()
  const { signal } = controller
  const backend = getBackend()
  let player: ReturnType<typeof createAudioPlayer> | undefined
  let file: File | undefined
  let timer: ReturnType<typeof setTimeout>
  const clear = () => {
    clearTimeout(timer)
    const previous = player
    player = undefined
    previous?.remove()
    if (file?.exists) file.delete()
    file = undefined
  }
  const done = (state: Playback) => {
    if (signal.aborted) return
    active = undefined
    controller.abort()
    visibility.remove()
    clear()
    update(state)
  }
  const reading = { cancel: () => done('idle') }
  active = reading
  const visibility = AppState.addEventListener('change', (state) => { if (state !== 'active') reading.cancel() })

  async function play(index: number) {
    if (!backend || backend !== getBackend() || !host || !message) return done('unavailable')
    if (captures) return done('unavailable')
    update('loading')
    try {
      if (!index) {
        await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true })
        if (signal.aborted || backend !== getBackend()) return done('idle')
      }
      const response = await backend.fetch(speechPath(session), speechRequest(message, index, signal))
      if (!response.ok) { response.cancel(); return done([404, 503].includes(response.status) ? 'unavailable' : 'retry') }
      const { bytes, extension } = await speechBytes(response, signal)
      if (signal.aborted || backend !== getBackend()) return done('idle')
      const excerpt = new File(Paths.cache, `speech-${Date.now()}-${++sequence}.${extension}`)
      file = excerpt
      await excerpt.write(bytes)
      if (signal.aborted || backend !== getBackend()) {
        if (excerpt.exists) excerpt.delete()
        return done('idle')
      }
      const current = player = createAudioPlayer(excerpt.uri)
      timer = setTimeout(() => done('retry'), 60_000)
      current.addListener('playbackStatusUpdate', (status) => {
        if (signal.aborted || player !== current) return
        if (status.error) return done('retry')
        if (status.didJustFinish) {
          clear()
          if (index + 1 === parts.length) done('idle')
          else play(index + 1)
        } else if (status.playing) update('playing')
      })
      current.play()
    } catch { done('retry') }
  }
  play(0)
  return reading
}
