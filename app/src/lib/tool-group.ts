// Consecutive tool calls of a chat shown as one card (docs/design.md, "Tool calls"): from two calls in a row.
// The status comes from the backend (server/src/tool-status.mjs); an older backend sends none: then a live call
// counts as running and a stored one has no status (the card shows only the count).
import type { ThreadMessage, ToolStatus } from '../../../shared/types.ts'

/** A call's status; undefined: the backend does not say (before 0.41). */
export const toolStatus = (m: ThreadMessage): ToolStatus | undefined => m.status ?? (m.live ? 'running' : undefined)

/**
 * The calls of a run without doubles: a live call (from the gateway) and its stored row (from the transcript)
 * share the call id; the stored one stays.
 */
export function dedupeCalls(ms: ThreadMessage[]): ThreadMessage[] {
  const stored = new Set(ms.filter((m) => !m.live && m.callId).map((m) => m.callId))
  return ms.filter((m) => !(m.live && m.callId && stored.has(m.callId)))
}

export type ToolCounts = { total: number; done: number; error: number; running: number }

export function countCalls(ms: ThreadMessage[]): ToolCounts {
  const c: ToolCounts = { total: ms.length, done: 0, error: 0, running: 0 }
  for (const m of ms) {
    const s = toolStatus(m)
    if (s) c[s]++
  }
  return c
}

/** The tool names of a run, each once, in the order they were first called. */
export const distinctTools = (ms: ThreadMessage[]) => [...new Set(ms.map((m) => m.toolName || ''))].filter(Boolean)

/**
 * Where the runs of tool calls are in a chat (oldest first): [start, end) of each run of two or more.
 * A single call stays a message of its own.
 */
export function toolRuns(ms: ThreadMessage[]): [number, number][] {
  const out: [number, number][] = []
  let i = 0
  while (i < ms.length) {
    if (ms[i].role !== 'tool') { i++; continue }
    let j = i
    while (j < ms.length && ms[j].role === 'tool') j++
    if (dedupeCalls(ms.slice(i, j)).length >= 2) out.push([i, j])
    i = j
  }
  return out
}
