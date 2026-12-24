#!/usr/bin/env node
// Announces a TestFlight build to installed TestFlight copies of the app (docs/app-updates.md): waits until Apple has
// processed the build and internal testers can install it, then writes testflight.json to the branch `app-updates`.
// Never goes back to an older build. Run by .github/workflows/testflight-feed.yml.
//
//   ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_P8 (content of the .p8)   App Store Connect API key
//   BUNDLE_ID, BUILD_NUMBER                                       the uploaded build
//   GITHUB_TOKEN, GITHUB_REPOSITORY                               contents: write
//   WAIT_MINUTES                                                  how long to wait for Apple (default 60)
import crypto from 'node:crypto'
import { pathToFileURL } from 'node:url'

const BRANCH = 'app-updates'
const FILE = 'testflight.json'

/** One App Store Connect answer to /v1/builds (include preReleaseVersion, buildBetaDetail): what to do now. */
export function readBuild(answer) {
  const build = answer.data?.[0]
  if (!build) return { state: 'wait', why: 'not in App Store Connect yet' }
  const { processingState, minOsVersion, expirationDate, version } = build.attributes
  if (processingState === 'FAILED' || processingState === 'INVALID') return { state: 'failed', why: `Apple's processing ended with ${processingState}` }
  const included = (type) => answer.included?.find((x) => x.type === type)?.attributes
  const beta = included('buildBetaDetails')?.internalBuildState
  if (processingState !== 'VALID' || beta !== 'IN_BETA_TESTING') return { state: 'wait', why: `processing ${processingState}, internal testing ${beta}` }
  return { state: 'ready', build: { version: included('preReleaseVersions')?.version ?? '', build: Number(version), minOs: minOsVersion ?? '', expires: expirationDate ?? '' } }
}

/** The new feed, or null when the published one is already at this build or a newer one. */
export function nextFeed(old, bundleId, appId, build) {
  if (old?.bundleId === bundleId && Number(old.build) >= build.build) return null
  return { bundleId, appId: String(appId), ...build }
}

const env = (name) => { const v = process.env[name]; if (!v) throw new Error(`${name} is not set`); return v }

function jwt() {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
  const now = Math.floor(Date.now() / 1000)
  const unsigned = `${b64({ alg: 'ES256', kid: env('ASC_KEY_ID'), typ: 'JWT' })}.${b64({ iss: env('ASC_ISSUER_ID'), iat: now, exp: now + 600, aud: 'appstoreconnect-v1' })}`
  return `${unsigned}.${crypto.sign('sha256', Buffer.from(unsigned), { key: env('ASC_KEY_P8'), dsaEncoding: 'ieee-p1363' }).toString('base64url')}`
}

async function asc(path) {
  const r = await fetch(`https://api.appstoreconnect.apple.com${path}`, { headers: { authorization: `Bearer ${jwt()}` } })
  if (!r.ok) throw Object.assign(new Error(`App Store Connect: HTTP ${r.status}`), { retry: r.status === 429 || r.status >= 500 })
  return r.json()
}

/** GitHub's API of this repository; null for 404. */
async function github(method, path, body) {
  const r = await fetch(`${process.env.GITHUB_API_URL || 'https://api.github.com'}/repos/${env('GITHUB_REPOSITORY')}${path}`, {
    method, headers: { authorization: `Bearer ${env('GITHUB_TOKEN')}`, accept: 'application/vnd.github+json' }, body: body && JSON.stringify(body),
  })
  if (r.status === 404) return null
  if (!r.ok) throw new Error(`GitHub ${method} ${path}: HTTP ${r.status} ${(await r.text()).slice(0, 300)}`)
  return r.json()
}

export async function publish(bundleId, appId, build) {
  const current = await github('GET', `/contents/${FILE}?ref=${BRANCH}`)
  const old = current ? JSON.parse(Buffer.from(current.content, 'base64').toString('utf8')) : null
  const feed = nextFeed(old, bundleId, appId, build)
  if (!feed) return false
  const content = `${JSON.stringify(feed, null, 2)}\n`
  const message = `TestFlight ${feed.version} (${feed.build})`
  if (await github('GET', `/git/ref/heads/${BRANCH}`)) {
    const put = await github('PUT', `/contents/${FILE}`, { branch: BRANCH, message, content: Buffer.from(content).toString('base64'), sha: current?.sha })
    if (!put) throw new Error('GitHub: could not write the feed')
    return true
  }
  // The first time: a branch of its own with only this file, no history of main.
  const tree = await github('POST', '/git/trees', { tree: [{ path: FILE, mode: '100644', type: 'blob', content }] })
  const commit = tree && await github('POST', '/git/commits', { message, tree: tree.sha, parents: [] })
  if (!commit || !(await github('POST', '/git/refs', { ref: `refs/heads/${BRANCH}`, sha: commit.sha }))) throw new Error(`GitHub: could not create the branch ${BRANCH}`)
  return true
}

async function main() {
  const bundleId = env('BUNDLE_ID')
  const number = env('BUILD_NUMBER')
  if (!/^\d+$/.test(number)) throw new Error(`BUILD_NUMBER is not a number: ${number}`)
  const app = (await asc(`/v1/apps?filter[bundleId]=${encodeURIComponent(bundleId)}`)).data.find((a) => a.attributes.bundleId === bundleId)
  if (!app) throw new Error(`no app with bundle id ${bundleId} in App Store Connect`)
  const until = Date.now() + Number(process.env.WAIT_MINUTES || 60) * 60_000
  let last = ''
  for (;;) {
    let now = { state: 'wait', why: 'App Store Connect does not answer' }
    try {
      now = readBuild(await asc(`/v1/builds?filter[app]=${app.id}&filter[version]=${number}&filter[preReleaseVersion.platform]=IOS&sort=-uploadedDate&limit=1&include=preReleaseVersion,buildBetaDetail`))
    } catch (e) { if (e.retry === false) throw e }
    if (now.state === 'failed') throw new Error(`build ${number}: ${now.why}`)
    if (now.state === 'ready') {
      console.log(await publish(bundleId, app.id, now.build) ? `announced ${now.build.version} (${number})` : `not announced: the feed already has build ${number} or a newer one`)
      return
    }
    if (now.why !== last) console.log(`build ${number}: ${last = now.why}`)
    if (Date.now() > until) {
      console.log(`::warning title=TestFlight build not announced::Build ${number}: ${now.why}. Once testers have it, run this workflow by hand with the build number.`)
      return
    }
    await new Promise((r) => setTimeout(r, 30_000))
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
