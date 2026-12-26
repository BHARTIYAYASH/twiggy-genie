import { test } from 'node:test'
import assert from 'node:assert/strict'
import { week, readPlan, calendar, summary, shift } from '../public/shortcuts.js'
test('plan follows India midnight across month and year boundaries', () => {
  const days = week(new Date('2026-12-31T18:31Z'))
  assert.equal(days[0], '2027-01-01')
  assert.equal(days[6], '2027-01-07')
  assert.equal(shift('2028-02-28', 1), '2028-02-29')
})
test('planner validates stored data, stale entries, duplicates, account-independent format', () => {
  const entry = { date: '2026-12-31', meal: 'Lunch', time: '12:30', idea: 'Two dosas', limit: 450 }
  const plan = readPlan(
    JSON.stringify([
      entry,
      entry,
      { ...entry, meal: 'Bad' },
      { ...entry, time: '31:00' },
      { ...entry, limit: -1 },
      { ...entry, date: '2025-02-03' },
    ]),
    ['2026-12-31'],
  )
  assert.deepEqual(plan, [entry])
  assert.deepEqual(readPlan('invalid', []), [])
  assert.deepEqual(readPlan('[null]', []), [])
  assert.equal(summary(plan).total, 450)
  const file = calendar(plan, new Date('2026-12-26T02:00:00Z'))
  assert.match(file, /DTSTART:20261231T070000Z/)
  assert.doesNotMatch(file, /dosas|450|address|BEGIN:VALARM/i)
  assert.equal(file.split('BEGIN:VEVENT').length, 2)
})
