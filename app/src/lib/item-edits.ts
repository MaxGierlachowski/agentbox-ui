// What the user changed in a plugin item's detail and has not sent yet (draft fields, ticks, feedback, typed
// text), kept per item while the app runs: it survives a new revision of the view (an analysis, a sync, Hermes
// working in the item's chat), switching to another item and back, and collapsing the context area (ADR 0046).
// Each edited field remembers the server's value it started from. A new view keeps the edit when the server's
// value of that field is unchanged; when it is the edit itself, the edit is settled; when the server changed the
// same field to something else, that is a conflict the user decides (never overwritten silently).
// No platform imports: unit-tested with node --test (app/test/item-edits.test.ts).

export type Leaf = string | number | boolean | null
type Tree = { [k: string]: Tree | Leaf }
type Edit = { base: Leaf | undefined; local: Leaf }
export type Conflict = { path: string[]; mine: Leaf; theirs: Leaf | undefined }

const SEP = '\u0001'
const edits = new Map<string, Map<string, Edit>>()

const isTree = (v: unknown): v is Tree => !!v && typeof v === 'object' && !Array.isArray(v)
/** Every leaf of the inputs under its path (joined with a separator no id contains). */
export function flatten(v: unknown, prefix: string[] = [], out = new Map<string, Leaf>()) {
  if (isTree(v)) { for (const [k, x] of Object.entries(v)) flatten(x, [...prefix, k], out); return out }
  if (prefix.length && (v == null || typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean')) out.set(prefix.join(SEP), v ?? null)
  return out
}
function put(tree: Tree, path: string[], v: Leaf) {
  let at = tree
  for (const k of path.slice(0, -1)) { if (!isTree(at[k])) at[k] = {}; at = at[k] as Tree }
  at[path[path.length - 1]] = v
}
const clone = <T>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)))

/** The user changed one field: `server` is the value the view has for it now (the edit's base, once). */
export function recordEdit(key: string, path: string[], value: Leaf, server: Leaf | undefined) {
  const p = path.join(SEP)
  const m = edits.get(key) ?? new Map<string, Edit>()
  const prev = m.get(p)
  const base = prev ? prev.base : server
  if (value === base) m.delete(p)
  else m.set(p, { base, local: value })
  if (m.size) edits.set(key, m)
  else edits.delete(key)
}

/** Records every field that differs between two input states (what an onChange of a whole section did). */
export function recordChanges(key: string, before: unknown, after: unknown, server: unknown) {
  const a = flatten(before)
  const b = flatten(after)
  const s = flatten(server)
  for (const [p, v] of b) if (a.get(p) !== v) recordEdit(key, p.split(SEP), v, s.get(p))
}

/**
 * The inputs to show for a new view of the item: the server's, with every edit that still holds on top.
 * Conflicts (the server changed a field the user edited) keep the user's value and are listed.
 */
export function merge<T>(key: string, server: T): { inputs: T; conflicts: Conflict[] } {
  const out = clone(server) as unknown as Tree
  const m = edits.get(key)
  const conflicts: Conflict[] = []
  if (!m || !isTree(out)) return { inputs: out as unknown as T, conflicts }
  const s = flatten(server)
  for (const [p, e] of [...m]) {
    const theirs = s.get(p)
    if (theirs === e.local) { m.delete(p); continue } // the server has the edit now (sent, adopted)
    put(out, p.split(SEP), e.local)
    if (theirs !== e.base) conflicts.push({ path: p.split(SEP), mine: e.local, theirs })
  }
  if (!m.size) edits.delete(key)
  return { inputs: out as unknown as T, conflicts }
}

/** A conflict decided: `theirs` drops the edit (the server's value shows), `mine` keeps it against the new value. */
export function resolve(key: string, path: string[], pick: 'mine' | 'theirs', theirs: Leaf | undefined) {
  const p = path.join(SEP)
  const m = edits.get(key)
  const e = m?.get(p)
  if (!m || !e) return
  if (pick === 'theirs') m.delete(p)
  else m.set(p, { base: theirs, local: e.local })
  if (!m.size) edits.delete(key)
}

/** Forgets the edits under a path prefix (a text field whose content was sent), or all of an item's. */
export function forget(key: string, prefix?: string[]) {
  const m = edits.get(key)
  if (!m) return
  if (!prefix) { edits.delete(key); return }
  const p = prefix.join(SEP)
  for (const k of [...m.keys()]) if (k === p || k.startsWith(p + SEP)) m.delete(k)
  if (!m.size) edits.delete(key)
}

export const hasEdits = (key: string) => !!edits.get(key)?.size
/** Any item has edits that are not sent (an app restart would lose them). */
export const hasAnyEdits = () => edits.size > 0
/** Tests only. */
export const resetEdits = () => edits.clear()
