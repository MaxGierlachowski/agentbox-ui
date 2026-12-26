import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Onboarding, SetupArea, SetupId } from '../src/lib/box-api.ts'
import { modelName } from '../src/lib/models.ts'
import { chatPosition, chatSteps, firstTasks, roleIn, roleOf, ROLES, withMainRole } from '../src/lib/setup-roles.ts'

const onboarding = (patch: Partial<Onboarding> = {}): Onboarding => ({
  completed: [], later: [], dismissed: [], name: '', roles: [], about: '', language: '', timezone: '',
  selection: { skills: [], mcps: [], clis: [] }, introSeen: true, finishedAt: null, ...patch,
})
const areas = (done: SetupId[] = []): SetupArea[] => (['ai', 'you', 'repos', 'accounts', 'toolkit', 'routines', 'devices'] as const).map((id) => ({ id, done: done.includes(id), later: false, card: false, names: [] }))
const at = (o: Onboarding, done: SetupId[] = []) => { const steps = chatSteps(o); return steps[chatPosition(steps, areas(done), o)] }

test('people describe their work in their own words', () => {
  for (const [text, role] of Object.entries({
    'Ich bin Softwareentwickler': 'developer', 'I am the CFO of a small company': 'finance', 'Ich mache die Buchhaltung': 'finance', 'I run a startup': 'founder-ops',
    'Ich beantworte Kundenanfragen': 'support', 'Social Media und Kampagnen': 'designer-marketer', 'Für Zuhause und die Familie': 'personal', 'Hallo': undefined,
  })) assert.equal(roleIn(text), role, text)
})

test('only software is asked for code, everybody else for apps', () => {
  assert.equal(chatSteps(onboarding({ roles: ['developer'] }))[2], 'repos')
  for (const r of ROLES.filter((x) => x.id !== 'developer')) assert.equal(chatSteps(onboarding({ roles: [r.id] }))[2], 'accounts')
  assert.equal(chatSteps(onboarding({ roles: ['custom'] }))[2], 'accounts')
})

test('several kinds of work: the first one counts most, another answer loses none of the others', () => {
  assert.equal(roleOf(onboarding({ roles: ['data', 'support', 'developer'] })), 'support')
  assert.equal(roleOf(onboarding({ roles: ['custom', 'support'] })), undefined)
  assert.deepEqual(withMainRole([], 'finance'), ['finance'])
  assert.deepEqual(withMainRole(['developer', 'finance'], 'developer'), ['developer', 'finance'])
  assert.deepEqual(withMainRole(['developer', 'finance'], 'finance'), ['finance', 'developer'])
  assert.deepEqual(withMainRole(['developer', 'data', 'finance'], 'support'), ['support', 'data', 'finance'])
})

test('the chat goes on at the first step that is not behind', () => {
  assert.equal(at(onboarding()), 'ai')
  assert.equal(at(onboarding({ later: ['ai'] })), 'you')
  const dev = { roles: ['developer'], completed: ['ai', 'role'] } satisfies Partial<Onboarding>
  // Signed in to GitHub, but the projects are not picked yet; the skills a box comes with do not count.
  assert.equal(at(onboarding(dev), ['ai', 'you', 'repos', 'toolkit']), 'repos')
  assert.equal(at(onboarding({ ...dev, completed: ['ai', 'role', 'repos'] }), ['ai', 'you', 'repos', 'toolkit']), 'toolkit')
  assert.equal(at(onboarding({ ...dev, completed: ['ai', 'role', 'repos', 'toolkit'], dismissed: ['routines'] }), ['ai', 'you', 'devices']), undefined)
})

test('two first tasks for every kind of work, with the project where there is one', () => {
  const fill = (s: string, vars?: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k) => String(vars?.[k]))
  for (const role of [undefined, ...ROLES.map((r) => r.id)]) assert.equal(firstTasks(role, undefined, fill).length, 2)
  assert.match(firstTasks('developer', 'webshop', fill)[0].title, /webshop/)
})

test('Claude models by their name, others as they are', () => {
  assert.equal(modelName('claude-opus-5'), 'Claude Opus 5')
  assert.equal(modelName('claude-haiku-4-5-20251001'), 'Claude Haiku 4.5')
  assert.equal(modelName('anthropic/claude-sonnet-5.6'), 'Claude Sonnet 5.6')
  assert.equal(modelName('gpt-5.5'), 'gpt-5.5')
})
