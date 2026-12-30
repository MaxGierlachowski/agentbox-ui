import test from 'node:test'
import assert from 'node:assert/strict'
import { speechBytes, speechPath, speechRequest } from '../src/lib/speech-audio.ts'

test('native read aloud uses the saved reply and joins binary transport chunks', async () => {
  const { signal } = new AbortController()
  assert.equal(speechPath('room/one'), '/api/sessions/room%2Fone/speech')
  assert.deepEqual(speechRequest(5, 2, signal).json, { message: 5, chunk: 2 })
  for (const [mime, extension] of Object.entries({ mpeg: 'mp3', wav: 'wav', ogg: 'ogg', flac: 'flac' })) {
    const chunks = [Uint8Array.of(0, 255), Uint8Array.of(12)]
    const result = await speechBytes({
      header: () => 'audio/' + mime, read: async () => chunks.shift() ?? null, cancel: () => assert.fail(),
    }, signal)
    assert.equal(result.extension, extension)
    assert.deepEqual(result.bytes, Uint8Array.of(0, 255, 12))
  }
})

test('native read aloud rejects missing, oversized, cancelled or non-audio responses', async () => {
  for (const size of [0, 2_000_001, 1, 2]) {
    const controller = new AbortController()
    let cancelled = false
    await assert.rejects(speechBytes({
      header: () => size === 1 ? 'text/html' : 'audio/wav',
      read: async () => {
        if (size === 2) controller.abort()
        return size ? new Uint8Array(size) : null
      },
      cancel: () => { cancelled = true },
    }, controller.signal))
    assert.ok(cancelled)
  }
})
