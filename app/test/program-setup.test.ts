// node --test: the setup of the owner's own program (src/lib/program-setup.ts, ADR 0030 of agentbox) and its texts.
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'
import { EN } from '../../shared/i18n-en.ts'
import { canRenew, configureInput, DOWNLOAD_WARNING, draftOf, guessesCommand, isCommandName, isOwner, knowsSetup, otherWarning, pageAddress, SCRIPT_WARNING, secretsAfter, setupProblem } from '../src/lib/program-setup.ts'
import type { FoundProgram, Program, ProgramSetup } from '../src/lib/programs.ts'

const SETUP: ProgramSetup = { command: 'login', check: 'info', signOut: null, env: { PROTON_PASS_KEY_PROVIDER: 'fs' }, secrets: ['PROTON_PASS_PERSONAL_ACCESS_TOKEN'], renew: true }

test('an untouched draft sends nothing, a change sends only itself', () => {
  assert.equal(configureInput('cli.x', SETUP, draftOf(SETUP)), null)
  assert.deepEqual(configureInput('cli.x', SETUP, { ...draftOf(SETUP), command: ' login --pat ' }), { id: 'cli.x', command: 'login --pat' })
  assert.deepEqual(configureInput('cli.x', SETUP, { ...draftOf(SETUP), signOut: 'logout --force' }), { id: 'cli.x', signOut: 'logout --force' })
  // A box from before the sign-out command leaves it out and is sent none.
  const { signOut: _, ...before } = SETUP
  assert.equal(configureInput('cli.x', before, draftOf(before)), null)
  // An empty check is none: the box takes "" for that.
  assert.deepEqual(configureInput('cli.x', SETUP, { ...draftOf(SETUP), check: '', renew: false }), { id: 'cli.x', check: '', renew: false })
  const env = [{ name: 'PROTON_PASS_KEY_PROVIDER', value: 'fs' }, { name: 'REGION', value: 'eu' }, { name: ' ', value: 'dropped' }]
  assert.deepEqual(configureInput('cli.x', SETUP, { ...draftOf(SETUP), env }), { id: 'cli.x', env: { PROTON_PASS_KEY_PROVIDER: 'fs', REGION: 'eu' } })
})

test('secrets are set or removed by name, never sent back, and an empty field is nothing', () => {
  const draft = { ...draftOf(SETUP), secrets: { PROTON_PASS_PERSONAL_ACCESS_TOKEN: null, OTHER_TOKEN: 'abc', NEVER_SAVED: null, EMPTY: '' } }
  assert.deepEqual(configureInput('cli.x', SETUP, draft)?.secrets, { PROTON_PASS_PERSONAL_ACCESS_TOKEN: null, OTHER_TOKEN: 'abc' })
  assert.deepEqual(secretsAfter(SETUP, draft.secrets), ['OTHER_TOKEN'])
  assert.deepEqual(secretsAfter(SETUP, { PROTON_PASS_PERSONAL_ACCESS_TOKEN: '' }), ['PROTON_PASS_PERSONAL_ACCESS_TOKEN'])
})

test('renewing needs a check and a secret, and is turned off with the last of them', () => {
  const none = { ...SETUP, check: null, secrets: [], renew: false }
  assert.equal(canRenew(none, draftOf(none)), false)
  assert.equal(canRenew(none, { ...draftOf(none), check: 'whoami', secrets: { TOKEN: 'x' } }), true)
  assert.equal(configureInput('cli.x', none, { ...draftOf(none), renew: true }), null)
  assert.deepEqual(configureInput('cli.x', SETUP, { ...draftOf(SETUP), secrets: { PROTON_PASS_PERSONAL_ACCESS_TOKEN: null } }), { id: 'cli.x', secrets: { PROTON_PASS_PERSONAL_ACCESS_TOKEN: null }, renew: false })
})

test('a draft the box would refuse says why before it is sent', () => {
  const draft = draftOf(SETUP)
  assert.equal(setupProblem(draft), null)
  assert.deepEqual(setupProblem({ ...draft, command: ' ' }), { kind: 'command' })
  assert.deepEqual(setupProblem({ ...draft, env: [{ name: 'MY VAR', value: '1' }] }), { kind: 'name', name: 'MY VAR' })
  assert.deepEqual(setupProblem({ ...draft, env: [{ name: 'my_var', value: '1' }] }), { kind: 'name', name: 'my_var' })
  assert.deepEqual(setupProblem({ ...draft, env: [{ name: 'LD_PRELOAD', value: '/x' }] }), { kind: 'reserved', name: 'LD_PRELOAD' })
  assert.deepEqual(setupProblem({ ...draft, env: [{ name: 'API_KEY', value: '1' }] }), { kind: 'secret', name: 'API_KEY' })
  assert.deepEqual(setupProblem({ ...draft, env: [{ name: 'REGION', value: 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5' }] }), { kind: 'value', name: 'REGION' })
  assert.deepEqual(setupProblem({ ...draft, env: [{ name: 'A', value: '1' }, { name: 'A', value: '2' }] }), { kind: 'twice', name: 'A' })
})

test('only the owner adds and sets up programs; alone on a box that is everybody', () => {
  assert.equal(isOwner(null), true)
  assert.equal(isOwner({ role: 'owner' }), true)
  assert.equal(isOwner({ role: 'admin' }), false)
})

test('an older box sends no setup and gets none of the new things', () => {
  const old = { id: 'cli.gh', setup: undefined } as Program
  assert.equal(knowsSetup([old]), false)
  assert.equal(knowsSetup(undefined), false)
  assert.equal(knowsSetup([old, { ...old, setup: null }]), true)
})

test('only downloads and scripts guess their command, and a command is one plain name', () => {
  const found = (source: FoundProgram['source']) => ({ source }) as FoundProgram
  assert.deepEqual(['npm', 'pypi', 'download', 'script', undefined].map((s) => guessesCommand(found(s as FoundProgram['source']))), [false, false, true, true, false])
  assert.equal(isCommandName('pass-cli'), true)
  assert.equal(isCommandName('pass cli'), false)
  assert.equal(isCommandName('../x'), false)
})

test('the box\'s known warnings are said in the app\'s words, another one is shown as it came', () => {
  assert.equal(otherWarning({ warning: SCRIPT_WARNING }), null)
  assert.equal(otherWarning({ warning: ` ${DOWNLOAD_WARNING}\n` }), null)
  assert.equal(otherWarning({ warning: null }), null)
  assert.equal(otherWarning({ warning: 'This release is older than a year.' }), 'This release is older than a year.')
})

test('the address of the page is shown only when it is not what is fetched', () => {
  const url = 'https://proton.me/download/pass-cli/install.sh'
  assert.equal(pageAddress({ homepage: url, runs: url }), null)
  assert.equal(pageAddress({ homepage: 'https://github.com/acme/acme-tool', runs: `${url}.tar.gz` }), 'https://github.com/acme/acme-tool')
  assert.equal(pageAddress({ homepage: null, runs: url }), null)
})

test('every text of the programs is translated, with the same placeholders', () => {
  const dir = new URL('../src/components/programs/', import.meta.url)
  const files = [...readdirSync(dir).map((f) => new URL(f, dir)), new URL('../src/lib/programs.ts', import.meta.url), new URL('../src/components/settings/work/CliTools.tsx', import.meta.url)]
  const used = [...new Set(files.flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/\bt\('([^']+)'/g)].map((m) => m[1])))]
  assert.ok(used.length > 60)
  assert.deepEqual(used.filter((de) => !EN[de]), [])
  const names = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort()
  for (const de of used) assert.deepEqual(names(de.replace(/@@.*/, '')), names(EN[de]), de)
})
