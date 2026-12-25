// A box hosted by Agentbox Cloud knows the dashboard with its server, subscription and invoices
// (agentbox: /api/box/cloud, null when self-hosted; a box from before that answers 404).
import { useEffect, useState } from 'react'
import { api } from './connection'
import { useStore } from './store'

export type CloudLinks = { dashboard: string; billing: string; newBox: string }

export function useCloudLinks() {
  const onBox = useStore((s) => s.auth === 'ok' && s.backend?.install === 'agentbox')
  const [links, setLinks] = useState<CloudLinks | null>(null)
  useEffect(() => {
    if (!onBox) return
    api<{ json: CloudLinks | null }>('/api/box/cloud').then((r) => setLinks(r.json), () => {})
  }, [onBox])
  return onBox ? links : null
}
