// Default device names (lib/device-name.ts): devices of different kinds get different names.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nativeDeviceName, webDeviceName } from '../src/lib/device-name.ts'

test('web: browser and system from the user agent', () => {
  assert.equal(webDeviceName('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15', false), 'Safari · macOS')
  assert.equal(webDeviceName('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36', false), 'Chrome · Windows')
  assert.equal(webDeviceName('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36 Edg/130.0', false), 'Edge · Windows')
  assert.equal(webDeviceName('Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0', false), 'Firefox · Linux')
  assert.equal(webDeviceName('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1', false), 'Safari · iPhone')
  assert.equal(webDeviceName('Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36', false), 'Chrome · Android')
  assert.equal(webDeviceName('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)', true), 'Desktop app · macOS')
  assert.equal(webDeviceName('', false), 'Browser · Agentbox')
})

test('native: iPhone or iPad, the Android model', () => {
  assert.equal(nativeDeviceName('ios'), 'iPhone · Agentbox app')
  assert.equal(nativeDeviceName('ios', { isPad: true }), 'iPad · Agentbox app')
  assert.equal(nativeDeviceName('android', { model: 'Pixel 8' }), 'Pixel 8 · Agentbox app')
  assert.equal(nativeDeviceName('android', { model: '' }), 'Android · Agentbox app')
})
