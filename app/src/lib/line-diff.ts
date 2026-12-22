// A line diff for short texts (the SOUL editor of Settings → Agents shows what the last save changed): longest
// common subsequence over lines, kept lines outside the changes folded to a little context.

export type DiffLine = { op: ' ' | '+' | '-'; text: string } | { op: '…'; skipped: number }

/** The lines of `a` → `b`; unchanged runs longer than 2 × `context` are folded. Over 2000 lines: whole-text swap. */
export function lineDiff(a: string, b: string, context = 2): DiffLine[] {
  const x = a.split('\n')
  const y = b.split('\n')
  if (x.length * y.length > 2000 * 2000) return [...x.map((text) => ({ op: '-' as const, text })), ...y.map((text) => ({ op: '+' as const, text }))]
  const n = x.length
  const m = y.length
  // lcs[i][j]: the common length of x[i..] and y[j..].
  const lcs = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) lcs[i][j] = x[i] === y[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1])
  const all: { op: ' ' | '+' | '-'; text: string }[] = []
  let i = 0
  let j = 0
  while (i < n || j < m) {
    if (i < n && j < m && x[i] === y[j]) { all.push({ op: ' ', text: x[i] }); i++; j++ }
    else if (j < m && (i >= n || lcs[i][j + 1] >= lcs[i + 1][j])) { all.push({ op: '+', text: y[j] }); j++ }
    else { all.push({ op: '-', text: x[i] }); i++ }
  }
  const out: DiffLine[] = []
  for (let k = 0; k < all.length;) {
    if (all[k].op !== ' ') { out.push(all[k]); k++; continue }
    let end = k
    while (end < all.length && all[end].op === ' ') end++
    const run = all.slice(k, end)
    const head = k === 0 ? 0 : context
    const tail = end === all.length ? 0 : context
    if (run.length > head + tail + 1) {
      out.push(...run.slice(0, head), { op: '…', skipped: run.length - head - tail }, ...run.slice(run.length - tail))
    } else out.push(...run)
    k = end
  }
  return out
}
