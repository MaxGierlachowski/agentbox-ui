// node --test: announcing a TestFlight build (.github/scripts/testflight-feed.mjs) against a stand-in for GitHub's API.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
// @ts-expect-error a plain script without types
import { nextFeed, publish, readBuild } from '../../.github/scripts/testflight-feed.mjs'

const answer = (processingState: string, internalBuildState: string) => ({
  data: [{ attributes: { version: '191', processingState, minOsVersion: '16.4', expirationDate: '2027-03-01T00:00:00Z' } }],
  included: [{ type: 'preReleaseVersions', attributes: { version: '0.21.0' } }, { type: 'buildBetaDetails', attributes: { internalBuildState } }],
})
const build = { version: '0.21.0', build: 191, minOs: '16.4', expires: '2027-03-01T00:00:00Z' }

test('a build is announced only once Apple has processed it and testers can install it', () => {
  assert.equal(readBuild({ data: [] }).state, 'wait')
  assert.equal(readBuild(answer('PROCESSING', 'PROCESSING')).state, 'wait')
  assert.equal(readBuild(answer('VALID', 'MISSING_EXPORT_COMPLIANCE')).state, 'wait')
  assert.equal(readBuild(answer('INVALID', 'PROCESSING')).state, 'failed')
  assert.deepEqual(readBuild(answer('VALID', 'IN_BETA_TESTING')), { state: 'ready', build })
})

test('the feed never goes back to an older build', () => {
  const at = (n: number, bundleId = 'com.example.app') => ({ bundleId, build: n })
  assert.equal(nextFeed(at(191), 'com.example.app', '123', build), null)
  assert.equal(nextFeed(at(192), 'com.example.app', '123', build), null)
  assert.equal(nextFeed(at(190), 'com.example.app', '123', build).build, 191)
  assert.equal(nextFeed(at(500, 'com.example.old'), 'com.example.app', '123', build).build, 191)
})

test('the first announcement makes a branch of its own, the next ones update the file', async () => {
  let file: string | null = null
  let branch = false
  const writes: string[] = []
  const server = createServer(async (req, res) => {
    let raw = ''
    for await (const c of req) raw += c
    const body = raw ? JSON.parse(raw) : null
    const path = req.url!.replace('/repos/acme/app', '')
    const send = (v: unknown, status = 200) => { res.writeHead(status); res.end(JSON.stringify(v)) }
    if (req.method !== 'GET') writes.push(`${req.method} ${path}`)
    if (path.startsWith('/contents/') && req.method === 'GET') return file ? send({ sha: 'f1', content: Buffer.from(file).toString('base64') }) : send({}, 404)
    if (path.startsWith('/git/ref/')) return branch ? send({}) : send({}, 404)
    if (path === '/git/trees') { file = body.tree[0].content; return send({ sha: 't1' }) }
    if (path === '/git/commits') { assert.deepEqual(body.parents, []); return send({ sha: 'c1' }) }
    if (path === '/git/refs') { assert.equal(body.ref, 'refs/heads/app-updates'); branch = true; return send({}) }
    assert.equal(body.sha, 'f1')
    assert.equal(body.branch, 'app-updates')
    file = Buffer.from(body.content, 'base64').toString()
    send({})
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  Object.assign(process.env, { GITHUB_API_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, GITHUB_REPOSITORY: 'acme/app', GITHUB_TOKEN: 'x' })
  try {
    assert.equal(await publish('com.example.app', '123', build), true)
    assert.deepEqual(JSON.parse(file!), { bundleId: 'com.example.app', appId: '123', ...build })
    assert.equal(await publish('com.example.app', '123', build), false)
    assert.equal(await publish('com.example.app', '123', { ...build, build: 192 }), true)
    assert.equal(JSON.parse(file!).build, 192)
    assert.deepEqual(writes, ['POST /git/trees', 'POST /git/commits', 'POST /git/refs', 'PUT /contents/testflight.json'])
  } finally { server.close() }
})
