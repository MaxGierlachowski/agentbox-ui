// Agentbox keeps its place in Ace's instructions with comment lines (<!-- agentbox:… -->). The editors hide them
// and put them back when the text is saved.
const MARK = /^\s*<!--.*-->\s*$/

export const hideMarks = (text: string) => text.split('\n').filter((l) => !MARK.test(l)).join('\n').replace(/^\n+/, '')

/** For every line of `a` the line of `b` it became, or -1 (longest common subsequence). */
function matches(a: string[], b: string[]) {
  const len = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1))
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) len[i][j] = a[i] === b[j] ? len[i + 1][j + 1] + 1 : Math.max(len[i + 1][j], len[i][j + 1])
  }
  const to = a.map(() => -1)
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    if (a[i] === b[j]) to[i++] = j++
    else if (len[i + 1][j] >= len[i][j + 1]) i++
    else j++
  }
  return to
}

/** The edited text with the hidden lines of `original`, each before the line that followed it. */
export function restoreMarks(original: string, edited: string) {
  const before = original.split('\n')
  const lines = edited.split('\n')
  const kept = matches(before, lines)
  const out: string[] = []
  let done = 0
  before.forEach((line, i) => {
    if (!MARK.test(line)) return
    const next = kept.findIndex((to, k) => k > i && to >= 0)
    const until = next < 0 ? lines.length : kept[next]
    out.push(...lines.slice(done, until), line)
    done = until
  })
  return [...out, ...lines.slice(done)].join('\n')
}
