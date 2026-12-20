// node --test: when the app says its backend is older (shared/backend-version.ts, BackendVersionHint).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { backendBehind, UPDATE_COMMAND } from '../../shared/backend-version.ts'

test('backendBehind: an older x.y.z, or no version at all, is behind; the same or newer is not', () => {
  assert.equal(backendBehind('0.17.0', '0.12.1'), true)
  assert.equal(backendBehind('0.17.0', '0.16.9'), true)
  assert.equal(backendBehind('1.0.0', '0.99.99'), true)
  assert.equal(backendBehind('0.17.0', undefined), true, 'a backend before 0.17.1 names no version')
  assert.equal(backendBehind('0.17.0', '0.17.0'), false)
  assert.equal(backendBehind('0.17.0', '0.17.1'), false)
  assert.equal(backendBehind('0.17.0', '0.18.0-rc.1'), false)
  assert.equal(backendBehind('0.17.0', '0.17.0-rc.2'), false, 'only x.y.z counts')
})

test('UPDATE_COMMAND: agentbox re-runs its installer, a checkout updates itself, anything else gets the release', () => {
  assert.match(UPDATE_COMMAND.agentbox!, /install\.sh \| sudo AGENTBOX_UP=1 sh$/)
  assert.equal(UPDATE_COMMAND.git, 'agentbox-ui update')
  assert.equal(UPDATE_COMMAND.other, null)
})
