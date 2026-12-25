import assert from 'node:assert/strict'
import test from 'node:test'
import { scheduleText } from '../src/lib/schedule.ts'

const t = (key: string, vars: Record<string, string | number> = {}) => key.replace(/\{(\w+)\}/g, (_, name) => String(vars[name]))
const text = (schedule: string | null) => scheduleText(schedule, t, 'de-DE')

test('common schedules read as words, the rest stays as it is', () => {
  assert.equal(text('0 8 * * 1-5'), 'Werktags um 08:00')
  assert.equal(text('30 7 * * *'), 'Täglich um 07:30')
  assert.equal(text('0 9 * * 1'), 'Jeden Montag um 09:00')
  assert.equal(text('0 17 * * FRI'), 'Jeden Freitag um 17:00')
  assert.equal(text('0 9 * * 7'), 'Jeden Sonntag um 09:00')
  assert.equal(text('*/15 * * * *'), 'Alle 15 Minuten')
  assert.equal(text('0 * * * *'), 'Jede Stunde')
  assert.equal(text('0 6 1 * *'), 'Am 1. im Monat um 06:00')
  for (const other of ['every 30m', '0 9,17 * * *', '0 9 1 1 *', '0 9 * * 1,3', '0 9 1 * 1']) assert.equal(text(other), other)
  assert.equal(text(null), null)
})
