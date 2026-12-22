// node --test (Node strips the types): the desktop app's self-update state (lib/desktop-update-core.ts).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { UpdateController, progressPercent, type UpdateCheck, type UpdateDeps } from '../src/lib/desktop-update-core.ts'

const available = (version: string): UpdateCheck => ({ state: 'available', version, currentVersion: '0.16.0', notes: null, date: null })

function controller(results: (UpdateCheck | null)[], deps: Partial<Omit<UpdateDeps, 'check'>> = {}) {
  const changes: number[] = []
  const c = new UpdateController({
    check: async () => results.shift() ?? null,
    download: async () => null, mayRestart: async () => true, install: async () => null, ...deps,
  }, () => changes.push(1))
  return { c, changes }
}

test('a found update shows until dismissed; a newer one shows again', async () => {
  const { c, changes } = controller([available('0.17.0'), available('0.17.0'), available('0.18.0')])
  assert.equal(await c.check(), 'available')
  assert.equal(c.notice()?.version, '0.17.0')
  assert.ok(changes.length > 0)
  c.dismiss()
  assert.equal(c.notice(), null)
  assert.equal(await c.check(), 'available')
  assert.equal(c.notice(), null, 'the dismissed version is not offered again')
  assert.equal(await c.check(), 'available')
  assert.equal(c.notice()?.version, '0.18.0')
})

test('asking by hand offers a dismissed version again', async () => {
  const { c } = controller([available('0.17.0'), available('0.17.0')])
  await c.check()
  c.dismiss()
  assert.equal(await c.check(true), 'available')
  assert.equal(c.notice()?.version, '0.17.0')
})

test('asking by hand while a check runs waits for its answer', async () => {
  let answer: (r: UpdateCheck) => void = () => {}
  const c = new UpdateController({
    check: () => new Promise((r) => { answer = r }),
    download: async () => null, mayRestart: async () => true, install: async () => null,
  }, () => {})
  const automatic = c.check()
  const byHand = c.check(true)
  answer(available('0.17.0'))
  assert.equal(await automatic, 'available')
  assert.equal(await byHand, 'available')
})

test('a build without the update key is off; up to date clears an old offer', async () => {
  const off = controller([{ state: 'off' }]).c
  assert.equal(await off.check(), 'off')
  assert.equal(off.state.off, true)
  assert.equal(off.notice(), null)

  const { c } = controller([available('0.17.0'), { state: 'none' }])
  await c.check()
  assert.equal(await c.check(), 'none')
  assert.equal(c.notice(), null)
})

test('a failed check keeps what was found before', async () => {
  const { c } = controller([available('0.17.0'), null])
  await c.check()
  assert.equal(await c.check(), 'failed')
  assert.equal(c.notice()?.version, '0.17.0')
  assert.equal(c.state.phase, 'idle')
})

test('install: progress while downloading, the error and back to idle when it fails', async () => {
  let finish: (err: string | null) => void = () => {}
  const { c } = controller([available('0.17.0')], { download: () => new Promise((r) => { finish = r }) })
  await c.check()
  const running = c.install()
  assert.equal(c.state.phase, 'installing')
  c.progress(50, 200)
  assert.equal(c.state.progress, 25)
  finish('signature mismatch')
  assert.equal(await running, false)
  assert.equal(c.state.phase, 'idle')
  assert.equal(c.state.error, 'signature mismatch')
  assert.equal(c.state.progress, null)
})

test('whether it may restart is asked after the download; no keeps the offer and installs nothing', async () => {
  const steps: string[] = []
  let unsent = false
  const { c } = controller([available('0.17.0')], {
    download: async () => { steps.push('download'); unsent = true; return null }, // typed while it downloads
    mayRestart: async () => { steps.push(unsent ? 'ask' : 'nothing unsent'); return !unsent },
    install: async () => { steps.push('install'); return null },
  })
  await c.check()
  assert.equal(await c.install(), false)
  assert.deepEqual(steps, ['download', 'ask'])
  assert.equal(c.state.phase, 'idle')
  assert.equal(c.state.error, null)
  assert.equal(c.notice()?.version, '0.17.0')
})

test('install without an offer does nothing; a second click while installing neither', async () => {
  let calls = 0
  const { c } = controller([available('0.17.0')], { download: () => { calls++; return new Promise(() => {}) } })
  assert.equal(await c.install(), false)
  await c.check()
  void c.install()
  assert.equal(await c.install(), false)
  assert.equal(calls, 1)
})

test('Install while a background check runs waits for it, then installs', async () => {
  let answer: (r: UpdateCheck | null) => void = () => {}
  let installs = 0
  const c = new UpdateController({
    check: () => new Promise((r) => { answer = r }),
    download: async () => null, mayRestart: async () => true, install: async () => { installs++; return null },
  }, () => {})
  const first = c.check(); answer(available('0.17.0')); await first
  const background = c.check()
  const clicks = [c.install(), c.install()]
  answer(null) // the check itself fails (offline for a moment): the offer stays
  await background
  assert.deepEqual(await Promise.all(clicks), [true, false])
  assert.equal(installs, 1)

  const again = c.check(); answer({ state: 'none' }); await again
  assert.equal(await c.install(), false, 'the offer is gone')
})

test('progress in percent, unknown without a total', () => {
  assert.equal(progressPercent(0, 100), 0)
  assert.equal(progressPercent(33, 100), 33)
  assert.equal(progressPercent(250, 100), 100)
  assert.equal(progressPercent(10, null), null)
  assert.equal(progressPercent(10, 0), null)
})
