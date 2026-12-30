import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { FIXED_ROLES, RIGHTS, type FixedRole } from '../../shared/rights.ts'
import { can, canAnswer, canAssign, canChangeCard, canSeeProject, setMe, severalPeople, type Me } from '../src/lib/me.ts'

const as = (role: FixedRole, more: Partial<Me> = {}): Me => ({
  id: 'jonas', name: 'Jonas', email: null, username: null, color: 'amber', role, roleName: null, adjusted: false,
  rights: [...FIXED_ROLES[role]], projects: null, source: 'box', hasPassword: false,
  team: { name: 'Studio', people: 2, cloud: null }, ...more,
})
afterEach(() => setMe(null))

test('without a team everything is allowed, as before', () => {
  assert.ok(RIGHTS.every((right) => can(right)))
  assert.ok(canChangeCard({}) && canAnswer({}) && canAssign({}, 'x') && canSeeProject('x'))
  assert.equal(severalPeople(), false)
})

test('a member works on own cards and changes no settings', () => {
  setMe(as('member'))
  assert.equal(can('cards.create'), true)
  assert.equal(can('ai.manage'), false)
  assert.deepEqual([{ createdBy: 'jonas' }, { assignee: 'jonas' }, { createdBy: 'max' }].map((card) => canChangeCard(card)), [true, true, false])
  assert.equal(canAnswer({ createdBy: 'max' }), false)
  assert.equal(canAssign({ createdBy: 'max' }, 'jonas'), true)
})

test('somebody with chosen projects sees only those', () => {
  setMe(as('viewer', { projects: ['default'] }))
  assert.equal(canSeeProject('default'), true)
  assert.equal(canSeeProject('other'), false)
  assert.equal(can('cards.write'), false)
})

test('names show from the second person on', () => {
  setMe(as('owner', { team: { name: 'Studio', people: 1, cloud: null } }))
  assert.equal(severalPeople(), false)
  setMe(as('owner'))
  assert.equal(severalPeople(), true)
})
