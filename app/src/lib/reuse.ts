// Structural sharing for data from the backend (docs/performance.md): a refetch that brings the same values
// keeps the previous objects, so memo'd rows, list items and store selectors see "unchanged" and skip their
// render. Plain JSON data only (objects, arrays, primitives).

const plain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype

/** `next`, with every part that deep-equals the same part of `prev` replaced by `prev`'s object. */
export function reuse<T>(prev: unknown, next: T): T {
  if (Object.is(prev, next)) return next
  if (Array.isArray(prev) && Array.isArray(next)) {
    let same = prev.length === next.length
    const out = next.map((x, i) => { const r = reuse(prev[i], x); if (r !== prev[i]) same = false; return r })
    return (same ? prev : out) as T
  }
  if (plain(prev) && plain(next)) {
    const keys = Object.keys(next)
    let same = keys.length === Object.keys(prev).length
    const out: Record<string, unknown> = {}
    for (const k of keys) {
      const r = reuse(prev[k], next[k])
      if (r !== prev[k] || !(k in prev)) same = false
      out[k] = r
    }
    return (same ? prev : out) as T
  }
  return next
}
