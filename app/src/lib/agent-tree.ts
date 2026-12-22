// The agents of a chat as a tree (Doop: Paseo-Agents, Agent-Detail, Desktop · Agents · Übersicht): Hermes is the
// root, under it the agents of the chat, a successor under the agent it continues, and under each agent what it
// still runs in the background (subagents, shells, monitors). Pure, so node --test can check it.
import type { AgentInfo, AgentState } from '@shared/types'

export type BackgroundTask = NonNullable<AgentInfo['backgroundTaskList']>[number]
export type TreeNode =
  | { kind: 'agent'; key: string; agent: AgentInfo; children: TreeNode[] }
  | { kind: 'task'; key: string; task: BackgroundTask; parent: AgentInfo; children: TreeNode[] }

export type AgentFilter = 'all' | 'active' | 'waiting' | 'done'
type Group = 'active' | 'waiting' | 'done' | 'other'

const GROUP: Partial<Record<AgentState, Group>> = {
  running: 'active', background: 'active',
  'needs-attention': 'waiting',
  finished: 'done', closed: 'done', idle: 'done',
}

/** A background task has no state of its own: it runs as long as it is in the list. */
export const nodeGroup = (n: TreeNode): Group => (n.kind === 'task' ? 'active' : GROUP[n.agent.state] ?? 'other')

const taskKey = (a: AgentInfo, t: BackgroundTask) => `${a.id}/task/${t.id}`
const started = (a: AgentInfo) => (a.createdAt ? Date.parse(a.createdAt) : 0)

/** True when following successorOf from `a` comes back to `a` (a broken link must not hide agents). */
function inLoop(a: AgentInfo, byId: Map<string, AgentInfo>) {
  let cur = a.successorOf ? byId.get(a.successorOf) : undefined
  for (let i = 0; cur && i < 50; i++) {
    if (cur.id === a.id) return true
    cur = cur.successorOf ? byId.get(cur.successorOf) : undefined
  }
  return false
}

/** Tree of a chat's agents, in start order; archived agents last. */
export function buildAgentTree(agents: AgentInfo[]): TreeNode[] {
  const byId = new Map(agents.map((a) => [a.id, a]))
  const sorted = [...agents].sort((a, b) => Number(a.archived) - Number(b.archived) || started(a) - started(b))
  const nodes = new Map<string, TreeNode>()
  for (const a of sorted) {
    const tasks: TreeNode[] = (a.backgroundTaskList || []).map((t) => ({ kind: 'task', key: taskKey(a, t), task: t, parent: a, children: [] }))
    nodes.set(a.id, { kind: 'agent', key: a.id, agent: a, children: tasks })
  }
  const roots: TreeNode[] = []
  for (const a of sorted) {
    const parent = a.successorOf && a.successorOf !== a.id && !inLoop(a, byId) ? nodes.get(a.successorOf) : undefined
    ;(parent ? parent.children : roots).push(nodes.get(a.id)!)
  }
  return roots
}

export function countNodes(roots: TreeNode[]): Record<AgentFilter, number> {
  const n = { all: 0, active: 0, waiting: 0, done: 0 }
  const walk = (list: TreeNode[]) => list.forEach((x) => {
    n.all++
    const g = nodeGroup(x)
    if (g !== 'other') n[g]++
    walk(x.children)
  })
  walk(roots)
  return n
}

/** Nodes that match the filter, with the path to them (a parent stays when one of its children matches). */
export function filterTree(roots: TreeNode[], filter: AgentFilter): TreeNode[] {
  if (filter === 'all') return roots
  const keep = (list: TreeNode[]): TreeNode[] => list.flatMap((x) => {
    const children = keep(x.children)
    return nodeGroup(x) === filter || children.length ? [{ ...x, children }] : []
  })
  return keep(roots)
}

/** The nodes from a root down to the node with this key (empty when there is none). */
export function pathTo(roots: TreeNode[], key: string): TreeNode[] {
  for (const x of roots) {
    if (x.key === key) return [x]
    const rest = pathTo(x.children, key)
    if (rest.length) return [x, ...rest]
  }
  return []
}

/** Finished branches start folded, running and waiting ones open. */
export function initiallyFolded(roots: TreeNode[]): Set<string> {
  const out = new Set<string>()
  const walk = (list: TreeNode[]) => list.forEach((x) => {
    if (x.children.length && nodeGroup(x) === 'done' && !x.children.some((c) => nodeGroup(c) === 'active' || nodeGroup(c) === 'waiting')) out.add(x.key)
    walk(x.children)
  })
  walk(roots)
  return out
}

/** One row of the drawn tree: depth, the connector lines left of it and whether it can fold. */
export type TreeRow = { node: TreeNode; depth: number; last: boolean; rails: boolean[]; open: boolean }

/** The tree as rows in reading order; folded nodes hide their children. `rails[i]`: the line of level i goes on. */
export function treeRows(roots: TreeNode[], folded: Set<string>): TreeRow[] {
  const out: TreeRow[] = []
  const walk = (list: TreeNode[], depth: number, rails: boolean[]) => list.forEach((node, i) => {
    const last = i === list.length - 1
    const open = node.children.length > 0 && !folded.has(node.key)
    out.push({ node, depth, last, rails, open })
    if (open) walk(node.children, depth + 1, [...rails, !last])
  })
  walk(roots, 1, [])
  return out
}
