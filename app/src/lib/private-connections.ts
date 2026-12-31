// The private connections of the owner's Claude accounts (Gmail, Notion and so on in claude.ai): the coding agents
// that work with an account can use them. The box asks each account in the background.
import { useEffect, useState, useSyncExternalStore } from 'react'
import { boxPost, tryBox, useBox } from './box-api'

export type PrivateConnection = { name: string; state: 'connected' | 'needs-login' | 'failed' }
export type PrivateConnections = {
  enabled: boolean
  accounts: { slug: string; /** null: not asked yet. */ connections: PrivateConnection[] | null }[]
  /** Names the coding agents use without asking, in every account. Missing on a box from before: no switch then. */
  trusted?: string[]
}

// The switch and the list are on different screens that both stay open: a change counts up, both read again.
let changes = 0
const listeners = new Set<() => void>()
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f) } }

export async function allowPrivateConnections(enabled: boolean) {
  await tryBox(boxPost('ai/setConnections', { enabled }))
  changes++
  listeners.forEach((f) => f())
}

/** Only the owner; the box refuses everybody else and Ace. Counts at once, also for agents that already run. */
export async function trustPrivateConnection(name: string, trusted: boolean) {
  await tryBox(boxPost('ai/setConnectionTrust', { name, trusted }))
  changes++
  listeners.forEach((f) => f())
}

/** Undefined off a box, on a box from before this, and until it is loaded. */
export function usePrivateConnections() {
  const [waiting, setWaiting] = useState(false)
  const { data, error, old, reload } = useBox<PrivateConnections>('ai/connections', undefined, waiting ? 5000 : undefined)
  const change = useSyncExternalStore(subscribe, () => changes)
  useEffect(() => { if (change) reload() }, [change])
  useEffect(() => setWaiting(!!data?.accounts.some((a) => !a.connections)), [data])
  return { data, waiting, missing: !data && !!(old || error) }
}
