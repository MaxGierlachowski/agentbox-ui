import { suspendReading } from '../src/lib/speech-audio.ts'
import { registerHooks } from 'node:module'
import { setImmediate } from 'node:timers/promises'
import test from 'node:test'
import assert from 'node:assert/strict'

// Exercise the native player with the same status events and byte stream as Expo and iroh.
const files = new Set<string>()
const events: string[] = []
let visibility: (state: string) => void
let status: (value: object) => void
let modeReady: Promise<void>
let responseStatus = 200
export const AppState = {
  addEventListener(_name: string, listener: typeof visibility) {
    visibility = listener
    return { remove() { events.push('unsubscribe') } }
  },
}
export const Paths = { cache: 'cache' }
export class File {
  uri: string
  constructor(_directory: string, name: string) { this.uri = name }
  get exists() { return files.has(this.uri) }
  async write() { files.add(this.uri) }
  delete() { files.delete(this.uri) }
}
export const setAudioModeAsync = async (mode: { playsInSilentMode: boolean }) => {
  if (mode.playsInSilentMode) events.push('playback mode')
  await modeReady
}
export function createAudioPlayer(uri: string) {
  assert.ok(files.has(uri))
  return {
    addListener(_name: string, listener: typeof status) { status = listener },
    play() { events.push('play') },
    remove() { events.push('remove') },
  }
}
const backend = {
  async fetch() {
    const chunks = [Uint8Array.of(12)]
    return { ok: responseStatus === 200, status: responseStatus, header: () => 'audio/mpeg',
      read: async () => chunks.shift() ?? null, cancel() {} }
  },
}
export const getBackend = () => backend

async function loadPlayer() {
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (['react-native', 'expo-audio', 'expo-file-system', './connection'].includes(specifier)) {
        return { url: import.meta.url, shortCircuit: true }
      }
      return next(specifier === './speech-audio' ? './speech-audio.ts' : specifier, context)
    },
  })
  try { return await import('../src/lib/read-aloud.ts') }
  finally { hooks.deregister() }
}
async function start(context: test.TestContext, code = 200, ready = Promise.resolve()) {
  const player = await loadPlayer()
  context.after(player.stopReading)
  responseStatus = code
  modeReady = ready
  events.length = 0
  const reading = player.readAnswer('report', 1, ['First.', 'Second.'], 'en', true, (state) => events.push(state))
  await setImmediate()
  return reading
}

test('native read aloud switches to playback mode and releases each finished excerpt', async (context) => {
  await start(context)
  assert.ok(events.includes('playback mode') && events.indexOf('playback mode') < events.indexOf('play'))
  status({ playing: true })
  assert.equal(events.at(-1), 'playing')
  status({ didJustFinish: true })
  await setImmediate()
  assert.equal(files.size, 1)
  assert.equal(events.filter((event) => event === 'play').length, 2)
  status({ didJustFinish: true })
  assert.equal(files.size, 0)
  assert.equal(events.at(-1), 'idle')
})

test('native decoder errors allow retry immediately', async (context) => {
  await start(context)
  status({ playbackState: 'failed', error: 'decode failed' })
  assert.equal(events.at(-1), 'retry')
  assert.equal(files.size, 0)
})

test('leaving the app stops playback and ignores late events', async (context) => {
  await start(context)
  visibility('background')
  status({ didJustFinish: true })
  await setImmediate()
  assert.equal(events.at(-1), 'idle')
  assert.equal(files.size, 0)
})

test('cancellation while setting audio mode never starts a player', async (context) => {
  const gate = Promise.withResolvers<void>()
  const reading = await start(context, 200, gate.promise)
  reading.cancel()
  gate.resolve()
  await setImmediate()
  assert.ok(!events.includes('play'))
  assert.equal(files.size, 0)
})

test('native and web treat a missing speech provider as unavailable', async (context) => {
  await start(context, 503)
  assert.equal(events.at(-1), 'unavailable')
})

test('reading during dictation cannot switch the active audio session', async (context) => {
  context.after(suspendReading())
  await start(context)
  assert.ok(!events.includes('playback mode') && !events.includes('play'))
  assert.equal(events.at(-1), 'idle')
})
