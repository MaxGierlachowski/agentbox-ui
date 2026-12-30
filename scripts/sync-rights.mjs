// Copies from agentbox (packages/contract/src): shared/rights.ts, who may do what on a box, and shared/peer.ts, what two
// connected boxes say to each other. So the box, this backend and the app decide the same, and this repository builds
// without the other one.
//
//   node scripts/sync-rights.mjs           copy agentbox main (or: a commit, a branch)
//   node scripts/sync-rights.mjs --check   fail when a copy differs from the commit in its first line
import { readFile, writeFile } from 'node:fs/promises'

const REPO = 'MaxGierlachowski/agentbox'
const FILES = ['rights.ts', 'peer.ts']
const copyAt = (file) => new URL(`../shared/${file}`, import.meta.url)

async function get(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000) })
  if (!res.ok) throw new Error(`${url}: ${res.status}`)
  return res
}

async function copyOf(file, commit) {
  const text = await (await get(`https://raw.githubusercontent.com/${REPO}/${commit}/packages/contract/src/${file}`)).text()
  return `// Copy of agentbox packages/contract/src/${file} @ ${commit}. Do not edit, run \`node scripts/sync-rights.mjs\`.\n${text}`
}

const arg = process.argv[2]
if (arg === '--check') {
  for (const file of FILES) {
    const text = await readFile(copyAt(file), 'utf8')
    const commit = text.match(/@ ([0-9a-f]{40})\./)?.[1]
    if (!commit || text !== await copyOf(file, commit)) {
      console.error(`shared/${file} differs from ${REPO}. Change it there, then run: node scripts/sync-rights.mjs`)
      process.exit(1)
    }
    console.log(`shared/${file} is ${REPO}@${commit}`)
  }
} else {
  const full = /^[0-9a-f]{40}$/.test(arg ?? '')
  const { sha } = full ? { sha: arg } : await (await get(`https://api.github.com/repos/${REPO}/commits/${arg ?? 'main'}`)).json()
  const copies = await Promise.all(FILES.map((file) => copyOf(file, sha)))
  await Promise.all(FILES.map((file, i) => writeFile(copyAt(file), copies[i])))
  console.log(`shared/{${FILES}} ← ${REPO}@${sha}`)
}
