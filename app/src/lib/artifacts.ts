// The artifact views' data (ADR 0044): pages of GET /api/artifacts for the Artifacts tab and a chat's artifacts,
// refetched when the live event `artifacts` names a chat the view shows, and every 2 s while the index is still
// being built. Search is debounced; paging goes by the backend's cursor.
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Artifact, ArtifactIndexState, ArtifactKind, ArtifactPage } from '@shared/types'
import { api } from './connection'
import { useStore } from './store'
import { onArtifactsEvent } from './artifacts-events'

/** The kind filter's labels (German source strings, lib/i18n.ts). */
export const KIND_LABEL: Record<ArtifactKind | 'all', string> = {
  all: 'Alle', image: 'Bilder', html: 'HTML', pdf: 'PDF', document: 'Dokumente', table: 'Tabellen', media: 'Audio/Video', other: 'Sonstige',
}
/** The kind of one entry, singular ("Bild", "Tabelle"), for its meta line. */
export const KIND_ONE: Record<ArtifactKind, string> = {
  image: 'Bild', html: 'HTML', pdf: 'PDF', document: 'Dokument', table: 'Tabelle', media: 'Audio/Video', other: 'Datei',
}

export type ArtifactScope = 'delivered' | 'all'
export type ArtifactQuery = { session?: string; q: string; kind: ArtifactKind | null; scope: ArtifactScope }
type Data = { items: Artifact[]; counts: ArtifactPage['counts']; index: ArtifactIndexState | null; nextCursor: string | null; loading: boolean; loadingMore: boolean; error: string | null }
const EMPTY: Data = { items: [], counts: {}, index: null, nextCursor: null, loading: true, loadingMore: false, error: null }
const PAGE = 60

function useDebounced<T>(value: T, ms: number) {
  const [v, setV] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setV(value), ms)
    return () => clearTimeout(timer)
  }, [value, ms])
  return v
}

const pathFor = ({ session, q, kind, scope }: ArtifactQuery, project: string | null, cursor: string | null, limit = PAGE) => {
  const p = new URLSearchParams({ limit: String(limit) })
  if (session) p.set('session', session)
  if (q.trim()) p.set('q', q.trim())
  if (kind) p.set('kind', kind)
  if (scope === 'all') p.set('scope', 'all')
  if (project) p.set('project', project)
  if (cursor) p.set('cursor', cursor)
  return `/api/artifacts?${p}`
}

/** The artifacts for a query: first page, more on demand, live refetches. */
export function useArtifacts(query: ArtifactQuery) {
  // The Artifacts tab follows the board's project (ADR 0038); a chat's own list needs none.
  const project = useStore((s) => (query.session || !s.places ? null : s.project))
  const q = useDebounced(query.q, 200)
  const key = JSON.stringify({ ...query, q, project })
  const [data, setData] = useState<Data>(EMPTY)
  const seq = useRef(0)
  const loaded = useRef(0)

  const load = useCallback(async (quiet = false) => {
    const n = ++seq.current
    if (!quiet) setData((d) => ({ ...d, loading: true, error: null }))
    try {
      // A quiet reload keeps what was paged in (up to 200 rows), so a live change does not jump back to the top.
      const r = await api<ArtifactPage>(pathFor({ ...query, q }, project, null, quiet ? Math.min(200, Math.max(PAGE, loaded.current)) : PAGE))
      if (n !== seq.current) return
      loaded.current = r.items.length
      setData({ items: r.items, counts: r.counts, index: r.index, nextCursor: r.nextCursor, loading: false, loadingMore: false, error: null })
    } catch (e) {
      if (n !== seq.current) return
      setData((d) => ({ ...d, loading: false, error: e instanceof Error ? e.message : String(e) }))
    }
  }, [key])

  const more = useCallback(async () => {
    const cursor = data.nextCursor
    if (!cursor || data.loadingMore) return
    const n = seq.current
    setData((d) => ({ ...d, loadingMore: true }))
    try {
      const r = await api<ArtifactPage>(pathFor({ ...query, q }, project, cursor))
      if (n !== seq.current) return
      setData((d) => {
        const seen = new Set(d.items.map((x) => x.id))
        const items = [...d.items, ...r.items.filter((x) => !seen.has(x.id))]
        loaded.current = items.length
        return { ...d, items, nextCursor: r.nextCursor, loadingMore: false }
      })
    } catch { setData((d) => ({ ...d, loadingMore: false })) }
  }, [key, data.nextCursor, data.loadingMore])

  useEffect(() => { load() }, [load])

  // Live: a change in a chat this view shows (any chat for the tab) reloads quietly, at most once a second.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null
    const off = onArtifactsEvent((d) => {
      if (query.session && !d.ids.includes(query.session)) return
      if (!timer) timer = setTimeout(() => { timer = null; load(true) }, 1000)
    })
    return () => { off(); if (timer) clearTimeout(timer) }
  }, [load, query.session])

  // While the first build runs: what is there so far, every 2 s.
  const building = data.index?.state === 'building'
  useEffect(() => {
    if (!building) return
    const timer = setInterval(() => load(true), 2000)
    return () => clearInterval(timer)
  }, [building, load])

  return { ...data, reload: load, more, searching: q !== query.q }
}
