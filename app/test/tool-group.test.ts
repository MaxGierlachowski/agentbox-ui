import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { ThreadMessage } from '../../shared/types.ts'
import { countCalls, dedupeCalls, distinctTools, toolRuns, toolStatus } from '../src/lib/tool-group.ts'

const tool = (toolName: string, extra: Partial<ThreadMessage> = {}): ThreadMessage => ({ role: 'tool', toolName, text: '', ...extra })
const say = (text: string): ThreadMessage => ({ role: 'assistant', text })

test('runs of two or more tool calls in a row form a group; a single call stays alone', () => {
  const ms = [say('a'), tool('terminal'), say('b'), tool('read_file'), tool('terminal'), tool('patch'), say('c'), tool('x'), tool('y')]
  assert.deepEqual(toolRuns(ms), [[3, 6], [7, 9]])
})

test('a live call and its stored row count once', () => {
  const ms = [tool('terminal', { id: 4, callId: 'c1', status: 'done' }), tool('terminal', { live: true, callId: 'c1', status: 'running' })]
  assert.equal(dedupeCalls(ms).length, 1)
  assert.deepEqual(toolRuns(ms), [])
  assert.deepEqual(toolRuns([...ms, tool('read_file', { live: true, callId: 'c2' })]), [[0, 3]])
})

test('status: from the backend; an older backend: live is running, stored has none', () => {
  assert.equal(toolStatus(tool('a', { status: 'error' })), 'error')
  assert.equal(toolStatus(tool('a', { live: true })), 'running')
  assert.equal(toolStatus(tool('a')), undefined)
  const c = countCalls([tool('a', { status: 'done' }), tool('b', { status: 'error' }), tool('c', { status: 'running' }), tool('d')])
  assert.deepEqual(c, { total: 4, done: 1, error: 1, running: 1 })
})

test('the tools of a group, each once, in call order', () => {
  assert.deepEqual(distinctTools([tool('terminal'), tool('read_file'), tool('terminal')]), ['terminal', 'read_file'])
})
