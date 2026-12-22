// node --test (Node strips the types): the agents of a chat as a tree (src/lib/agent-tree.ts).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { AgentInfo } from '../../shared/types.ts'
import { buildAgentTree, countNodes, filterTree, initiallyFolded, pathTo, treeRows } from '../src/lib/agent-tree.ts'

const agent = (id: string, p: Partial<AgentInfo> = {}): AgentInfo => ({
  id, title: id, state: 'running', status: 'running', rel: 'created', account: null, kind: 'claude', archived: false, pendingCount: 0, known: true, ...p,
})
const iso = (s: number) => new Date(s * 1000).toISOString()

const agents = [
  agent('lint', { state: 'error', createdAt: iso(40) }),
  agent('fix', { state: 'needs-attention', createdAt: iso(10), backgroundTaskList: [
    { id: 't1', kind: 'agent', description: 'review-tests', startedAt: iso(12) },
    { id: 't2', kind: 'shell', description: 'npm test', startedAt: iso(13) },
  ] }),
  agent('repro', { state: 'finished', createdAt: iso(20) }),
  agent('repro-2', { state: 'finished', createdAt: iso(30), successorOf: 'repro' }),
  agent('old', { state: 'archived', archived: true, createdAt: iso(1) }),
]

test('start order, archived last; successors and background tasks become children', () => {
  const roots = buildAgentTree(agents)
  assert.deepEqual(roots.map((r) => r.key), ['fix', 'repro', 'lint', 'old'])
  assert.deepEqual(roots[0].children.map((c) => c.key), ['fix/task/t1', 'fix/task/t2'])
  assert.deepEqual(roots[1].children.map((c) => c.key), ['repro-2'])
})

test('a successor loop does not hide agents', () => {
  const roots = buildAgentTree([agent('a', { successorOf: 'b' }), agent('b', { successorOf: 'a' })])
  assert.deepEqual(roots.map((r) => r.key).sort(), ['a', 'b'])
})

test('counts and filters; a parent stays when a child matches', () => {
  const roots = buildAgentTree(agents)
  assert.deepEqual(countNodes(roots), { all: 7, active: 2, waiting: 1, done: 2 })
  const active = filterTree(roots, 'active')
  assert.deepEqual(active.map((r) => r.key), ['fix'])
  assert.equal(active[0].children.length, 2)
  assert.deepEqual(filterTree(roots, 'done').map((r) => r.key), ['repro'])
})

test('path, folding and rows with their connector lines', () => {
  const roots = buildAgentTree(agents)
  assert.deepEqual(pathTo(roots, 'fix/task/t2').map((n) => n.key), ['fix', 'fix/task/t2'])
  assert.deepEqual(pathTo(roots, 'nope'), [])
  const folded = initiallyFolded(roots)
  assert.deepEqual([...folded], ['repro'])
  const rows = treeRows(roots, folded)
  assert.deepEqual(rows.map((r) => `${r.node.key}:${r.depth}:${r.last ? 'last' : 'mid'}:${r.rails.join(',')}`), [
    'fix:1:mid:', 'fix/task/t1:2:mid:true', 'fix/task/t2:2:last:true', 'repro:1:mid:', 'lint:1:mid:', 'old:1:last:',
  ])
  assert.equal(rows.find((r) => r.node.key === 'repro')!.open, false)
})
