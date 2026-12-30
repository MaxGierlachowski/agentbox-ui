export type Playback = 'idle' | 'loading' | 'playing' | 'blocked' | 'retry' | 'unavailable'
export type Reading = { cancel: () => void; resume?: () => void }

// A recorder and the player share the device's audio session, even across composers.
let captures = 0
const listeners = new Set<() => void>()
export const microphoneBusy = () => captures > 0
export function onMicrophoneChange(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
export function suspendReading() {
  captures++
  listeners.forEach((listener) => listener())
  return () => {
    captures--
    listeners.forEach((listener) => listener())
  }
}

export const speechPath = (session: string) => '/api/sessions/' + encodeURIComponent(session) + '/speech'
export const speechRequest = (message: number, chunk: number, signal: AbortSignal) =>
  ({ method: 'POST', json: { message, chunk }, signal, timeoutMs: 120_000 })

// Native iroh returns bytes in chunks. Keep the same per-excerpt limit as the backend.
type AudioResponse = {
  read?(): Promise<Uint8Array | null>
  header?(name: string): string | null
  cancel(): void
}
const formats = new Map([
  ['audio/mpeg', 'mp3'], ['audio/ogg', 'ogg'], ['audio/wav', 'wav'], ['audio/flac', 'flac'],
])
export async function speechBytes(response: AudioResponse, signal: AbortSignal) {
  try {
    const extension = formats.get(response.header?.('content-type') ?? '')
    if (!extension || !response.read) throw new Error('Unsupported audio')
    const chunks: Uint8Array[] = []
    let size = 0
    while (!signal.aborted) {
      const chunk = await response.read()
      if (!chunk) break
      size += chunk.length
      if (size > 2_000_000) throw new Error('Audio too large')
      chunks.push(chunk)
    }
    if (!size || signal.aborted) throw new Error('Missing audio')
    const bytes = new Uint8Array(size)
    let offset = 0
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length }
    return { bytes, extension }
  } catch (error) {
    response.cancel()
    throw error
  }
}
