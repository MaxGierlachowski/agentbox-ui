// The Skills & MCPs tab's state: the inventory from GET /api/library (refetched on the `library` live
// event), the view's search and filters, which item or dialog is open, and the actions. Every action
// answers with an undo id; the toast offers "Undo" for it.
import { useSyncExternalStore } from 'react'
import { router } from 'expo-router'
import type { ActionResult, LibraryInventory, LibraryTarget, McpInput, McpRow, McpTestResult, SkillDetail, SkillRow, SyncPlan } from '@shared/library'
import { api, ApiError } from './connection'
import { toast, toastAction } from './store'
import { onLibraryEvent } from './library-events'
import type { FinderView } from '@/components/library/Finder'
import type { FinderKind } from './finder'
import { t } from './i18n'
import { isWide, showTab } from './nav'

export type Segment = 'skills' | 'mcps'
export type Item = { kind: 'skill' | 'mcp'; name: string }
export type Dialog =
  | { kind: 'new-skill' }
  | { kind: 'edit-skill'; name: string; target: string }
  | { kind: 'import-skill' }
  | { kind: 'add-mcp' }
  /** On a box: its search for apps and skills. */
  | { kind: 'find'; what: FinderKind; start?: FinderView }
  | { kind: 'edit-mcp'; name: string; target: string }
  | { kind: 'sync'; item: Item; source?: string; targets?: string[] }

type State = {
  inv: LibraryInventory | null
  loading: boolean
  error: string | null
  segment: Segment
  q: string
  /** Only items present on this target (null = all). */
  target: string | null
  drift: boolean
  enabled: 'all' | 'on' | 'off'
  open: Item | null
  dialog: Dialog | null
}

/** A stable empty list for selectors (a new [] each time would re-render forever). */
export const NO_TARGETS: LibraryTarget[] = []

let state: State = { inv: null, loading: false, error: null, segment: 'skills', q: '', target: null, drift: false, enabled: 'all', open: null, dialog: null }
const listeners = new Set<() => void>()
const set = (patch: Partial<State>) => { state = { ...state, ...patch }; listeners.forEach((l) => l()) }
export const getLibrary = () => state
export function useLibrary<T>(select: (s: State) => T): T {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l) }, () => select(state))
}
export const setLibrary = (patch: Partial<Pick<State, 'segment' | 'q' | 'target' | 'drift' | 'enabled' | 'open' | 'dialog'>>) => set(patch)
/** The demo or a re-pairing: what the last backend showed must go. */
export const resetLibrary = () => { inflight = null; set({ inv: null, loading: false, error: null, open: null, dialog: null }) }

/** Opens the editor for a new skill in Skills & MCPs, from wherever. */
export function writeSkill() {
  showTab('library')
  if (!isWide() && router.canGoBack()) router.dismissTo('/')
  // The editor offers every target, so it needs to know them.
  loadLibrary().then(() => set({ segment: 'skills', dialog: { kind: 'new-skill' } }))
}

let inflight: Promise<void> | null = null
/** quiet: the live refresh after a `library` event (no spinner). */
export function loadLibrary(quiet = false) {
  if (inflight) return inflight
  if (!quiet) set({ loading: true, error: null })
  const run: Promise<void> = api<LibraryInventory>('/api/library')
    .then((inv) => set({ inv, loading: false, error: null }))
    .catch((err) => { if (inflight === run) set({ loading: false, error: err instanceof Error ? err.message : String(err) }) })
    .finally(() => { if (inflight === run) inflight = null })
  return (inflight = run)
}
onLibraryEvent((d) => { if (d.reason === 'reset') resetLibrary(); else if (state.inv) loadLibrary(true) })

const enc = encodeURIComponent
const base = (kind: Item['kind']) => (kind === 'skill' ? '/api/library/skills' : '/api/library/mcps')

/** Runs an action, toasts its result with "Undo", refreshes the inventory. Throws to the caller's form. */
async function run<T extends ActionResult>(req: Promise<T>, done: string): Promise<T> {
  const r = await req
  if (r.undo) toastAction(done, 'success', { label: t('Rückgängig'), run: () => undo(r.undo!) })
  else toast(done, 'success')
  await loadLibrary(true)
  return r
}
export async function undo(id: string, quiet = false) {
  try {
    await api('/api/library/undo', { method: 'POST', json: { id } })
    if (!quiet) toast(t('Rückgängig gemacht'), 'success')
  } catch (err) { toast(errorText(err), 'error') }
  loadLibrary(true)
}
export const errorText = (err: unknown) => (err instanceof ApiError || err instanceof Error ? err.message : String(err))

/** Fire-and-forget actions (switches, menu entries): errors become a toast. */
async function quietly<T>(fn: () => Promise<T>) {
  try { return await fn() } catch (err) { toast(errorText(err), 'error'); loadLibrary(true); return null }
}

// ---------- skills ----------
export const skillDetail = (name: string, target: string) => api<SkillDetail>(`/api/library/skills/${enc(name)}?target=${enc(target)}`)
export const skillTemplate = (name: string) => api<{ skillMd: string }>(`/api/library/template?name=${enc(name)}`)
export const createSkill = (body: { name: string; category?: string | null; skillMd: string; targets: string[]; mode?: 'copy' | 'symlink' }) =>
  run(api<ActionResult>('/api/library/skills', { method: 'POST', json: body }), t('Skill „{name}“ angelegt', { name: body.name }))
export const saveSkill = (name: string, target: string, files: Record<string, string | null>) =>
  run(api<ActionResult>(`/api/library/skills/${enc(name)}`, { method: 'PUT', json: { target, files } }), t('Skill „{name}“ gespeichert', { name }))
export type ImportBody = { source: 'paste' | 'upload' | 'git' | 'registry'; targets: string[]; skillMd?: string; zip?: string; files?: { path: string; base64?: string; text?: string }[]; url?: string; subdir?: string; id?: string }
export async function importSkill(body: ImportBody) {
  const r = await api<ActionResult & { name?: string; candidates?: { rel: string; name: string }[] }>('/api/library/skills/import', { method: 'POST', json: body, timeoutMs: 180_000 })
  if (r.candidates) return r
  if (r.undo) toastAction(t('Skill „{name}“ importiert', { name: r.name ?? '' }), 'success', { label: t('Rückgängig'), run: () => undo(r.undo!) })
  await loadLibrary(true)
  return r
}
export const registrySearch = (q: string) => api<{ results: { id: string; name: string; description: string; source: string }[] }>(`/api/library/registry?q=${enc(q)}`, { timeoutMs: 60_000 })

// ---------- MCP servers ----------
export const addMcp = (body: { name?: string; input?: McpInput; paste?: string; targets: string[] }) =>
  run(api<ActionResult & { names: string[] }>('/api/library/mcps', { method: 'POST', json: body }), t('MCP-Server hinzugefügt'))
export const saveMcp = (name: string, target: string, input: McpInput) =>
  run(api<ActionResult>(`/api/library/mcps/${enc(name)}`, { method: 'PUT', json: { target, input } }), t('„{name}“ gespeichert', { name }))
export const testMcp = (name: string, target: string) => api<McpTestResult>(`/api/library/mcps/${enc(name)}/test`, { method: 'POST', json: { target }, timeoutMs: 90_000 })

// ---------- both ----------
export const setEnabled = (item: Item, target: string, enabled: boolean) => quietly(() =>
  run(api<ActionResult>(`${base(item.kind)}/${enc(item.name)}/enabled`, { method: 'POST', json: { target, enabled } }), enabled ? t('„{name}“ eingeschaltet', { name: item.name }) : t('„{name}“ ausgeschaltet', { name: item.name })))
export const syncPlan = (item: Item, source: string, targets: string[], mode?: 'copy' | 'symlink') =>
  api<SyncPlan>(`${base(item.kind)}/${enc(item.name)}/sync`, { method: 'POST', json: { source, targets, mode, dryRun: true } })
export const sync = (item: Item, source: string, targets: string[], mode?: 'copy' | 'symlink') =>
  run(api<ActionResult>(`${base(item.kind)}/${enc(item.name)}/sync`, { method: 'POST', json: { source, targets, mode } }), t('„{name}“ synchronisiert', { name: item.name }))
export const remove = (item: Item, targets: string[]) =>
  run(api<ActionResult>(`${base(item.kind)}/${enc(item.name)}?targets=${enc(targets.join(','))}`, { method: 'DELETE' }), t('„{name}“ entfernt', { name: item.name }))
export const setTargets = (item: Item, body: { targets?: string[] | null; autoSync?: boolean; mode?: 'copy' | 'symlink' }) => quietly(() =>
  run(api<ActionResult>(`/api/library/items/${item.kind}/${enc(item.name)}`, { method: 'PUT', json: body }), t('Ziele von „{name}“ gespeichert', { name: item.name })))

/** The row of an item in the current inventory. */
export function rowOf(item: Item | null): SkillRow | McpRow | null {
  if (!item || !state.inv) return null
  return (item.kind === 'skill' ? state.inv.skills : state.inv.mcps).find((r) => r.name === item.name) ?? null
}

/** The card's switch: every copy of an item on or off at once, one toast whose Undo reverts them all. */
export async function setEnabledAll(item: Item, targets: string[], enabled: boolean) {
  const undos: string[] = []
  try {
    for (const target of targets) {
      const r = await api<ActionResult>(`${base(item.kind)}/${enc(item.name)}/enabled`, { method: 'POST', json: { target, enabled } })
      if (r.undo) undos.push(r.undo)
    }
    const text = enabled ? t('„{name}“ eingeschaltet', { name: item.name }) : t('„{name}“ ausgeschaltet', { name: item.name })
    if (undos.length) toastAction(text, 'success', { label: t('Rückgängig'), run: async () => { for (const id of undos.reverse()) await undo(id, true); toast(t('Rückgängig gemacht'), 'success') } })
  } catch (err) { toast(errorText(err), 'error') }
  loadLibrary(true)
}
