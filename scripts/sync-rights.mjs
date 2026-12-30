// shared/rights.ts is a copy of agentbox's packages/contract/src/rights.ts (who may do what on a box), so that the
// box, this backend and the app decide the same and this repository builds without the other one.
//
//   node scripts/sync-rights.mjs           copy agentbox main (or: a commit, a branch)
//   node scripts/sync-rights.mjs --check   fail when the copy differs from the commit in its first line
import { readFile, writeFile } from 'node:fs/promises'

const REPO = 'MaxGierlachowski/agentbox'
const COPY = new URL('../shared/rights.ts', import.meta.url)

async function get(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000) })
  if (!res.ok) throw new Error(`${url}: ${res.status}`)
  return res
}

async function copyOf(commit) {
  const text = await (await get(`https://raw.githubusercontent.com/${REPO}/${commit}/packages/contract/src/rights.ts`)).text()
  return `// Copy of agentbox packages/contract/src/rights.ts @ ${commit}. Do not edit, run \`node scripts/sync-rights.mjs\`.\n${text}`
}

const arg = process.argv[2]
if (arg === '--check') {
  const text = await readFile(COPY, 'utf8')
  const commit = text.match(/@ ([0-9a-f]{40})\./)?.[1]
  if (!commit || text !== await copyOf(commit)) {
    console.error(`shared/rights.ts differs from ${REPO}. Change it there, then run: node scripts/sync-rights.mjs`)
    process.exit(1)
  }
  console.log(`shared/rights.ts is ${REPO}@${commit}`)
} else {
  const full = /^[0-9a-f]{40}$/.test(arg ?? '')
  const { sha } = full ? { sha: arg } : await (await get(`https://api.github.com/repos/${REPO}/commits/${arg ?? 'main'}`)).json()
  await writeFile(COPY, await copyOf(sha))
  console.log(`shared/rights.ts ← ${REPO}@${sha}`)
}
