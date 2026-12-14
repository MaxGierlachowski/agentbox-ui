// node --test (Node strips the types): Snooze's quick picks (shared/snooze.ts), in the device's time zone.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseClock, snoozePicks } from '../../shared/snooze.ts'

const picks = (d: Date) => Object.fromEntries(snoozePicks(d).map((p) => [p.id, `${p.at.getDate()}. ${p.at.getHours()}:${String(p.at.getMinutes()).padStart(2, '0')}`]))

test('Monday morning: later today 18:00, tomorrow, later this week (Wednesday), next Monday', () => {
  assert.deepEqual(picks(new Date(2026, 11, 14, 10, 20)), { later: '14. 18:00', tomorrow: '15. 9:00', week: '16. 9:00', 'next-week': '21. 9:00' })
})

test('afternoon: in three hours on the full hour; late evening: no "later today"', () => {
  assert.equal(picks(new Date(2026, 11, 15, 16, 10)).later, '15. 20:00')
  assert.equal(picks(new Date(2026, 11, 15, 16, 0)).later, '15. 19:00')
  assert.equal(picks(new Date(2026, 11, 15, 21, 30)).later, undefined)
})

test('Thursday to Sunday: no "later this week"; Sunday: tomorrow is Monday, shown once', () => {
  assert.equal(picks(new Date(2026, 11, 17, 9)).week, undefined)
  const sunday = snoozePicks(new Date(2026, 11, 20, 11))
  assert.deepEqual(sunday.map((p) => p.id), ['later', 'tomorrow'])
  assert.equal(picks(new Date(2026, 11, 19, 11))['next-week'], '21. 9:00', 'Saturday: the Monday after')
})

test('month end rolls over', () => {
  assert.equal(snoozePicks(new Date(2026, 11, 31, 8))[1].at.getMonth(), 0)
})

test('parseClock', () => {
  assert.deepEqual(parseClock('09:00'), [9, 0])
  assert.deepEqual(parseClock('9.30'), [9, 30])
  assert.deepEqual(parseClock('1745'), [17, 45])
  assert.equal(parseClock('24:00'), null)
  assert.equal(parseClock('abc'), null)
})
