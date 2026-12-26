// A box hosted by Agentbox Cloud knows the pages of the owner's Agentbox account: boxes, access, billing, profile
// (agentbox: /api/box/cloud, null when self-hosted; a box from before that answers 404).
import { useEffect, useState } from 'react'
import { api } from './connection'
import { boxGet } from './box-api'
import { useStore } from './store'

/** Boxes from before the account pages send no `access` and `account`. */
export type CloudLinks = { dashboard: string; billing: string; newBox: string; access?: string; account?: string }

/** The name the owner gave the box when ordering it; null when self-hosted, where the machine's name is nobody's choice. */
export const loadBoxName = () => Promise.all([boxGet<CloudLinks | null>('cloud'), boxGet<{ hostname: string }>('system/info')])
  .then(([cloud, info]) => (cloud && info.hostname) || null, () => null)

// The last answer and whose it is: several parts of Settings ask for it.
let cached: { account: string | null; links: CloudLinks | null } | null = null

export function useCloudLinks() {
  const account = useStore((s) => s.account)
  const onBox = useStore((s) => s.auth === 'ok' && s.backend?.install === 'agentbox')
  const [loaded, setLoaded] = useState(cached)
  useEffect(() => {
    if (!onBox) return
    api<{ json: CloudLinks | null }>('/api/box/cloud').then((r) => setLoaded((cached = { account, links: r.json })), () => {})
  }, [onBox, account])
  return onBox && loaded?.account === account ? loaded.links : null
}
