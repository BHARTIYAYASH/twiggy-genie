import assert from 'node:assert/strict'
import test from 'node:test'
import { shares, ledger, summary, monthly, receipt, statement, settle } from '../public/money.js'

const meal = (day, total, status = 'DELIVERED', restaurant = 'Patio') => ({
  restaurant,
  city: 'Pune',
  address: 'PRIVATE',
  order_id: 'SECRET',
  status,
  created_at: day + 'T13:30:00+05:30',
  total,
  budget: 500,
  items: [
    { name: 'Tea', quantity: 2, subtotal: 20, allergens: ['PRIVATE'] },
    { name: 'Rice', quantity: 1, subtotal: total - 20 },
  ],
})
const orders = [
  meal('2026-05-12', 161),
  meal('2026-05-10', 100, 'PREPARING', 'Garden'),
  meal('2026-05-09', 120, 'CANCELLED'),
  meal('2026-04-30', 150),
]
test('even shares conserve every paisa across all supported group sizes', () => {
  for (let n = 2; n <= 12; n++) {
    const parts = shares(orders[0], n)
    assert.equal(parts.length, n)
    assert.equal(
      parts.reduce((a, b) => a + b),
      16100,
    )
    assert.ok(Math.max(...parts) - Math.min(...parts) <= 1)
  }
})
test('each dish can go to one or several people, with everyone as fallback', () => {
  assert.deepEqual(shares(orders[0], 3, [[0, 2], [1]]), [1000, 14100, 1000])
  assert.deepEqual(shares(orders[0], 3, [[], [2]]), [667, 667, 14766])
  assert.deepEqual(shares(orders[0], 3, [[1], [0, 1, 2]]), [4700, 6700, 4700])
})
test('settlement excludes payer, flags individual caps and suggests minimum equal group size', () => {
  assert.deepEqual(settle([1100, 2000, 2500], 1, 20), { owed: 3600, over: [2], minimum: 3 })
  assert.equal(settle([300, 0], 0, 0).minimum, null)
})
test('history combines dish, venue, amount, status, date, city, sorting and active states', () => {
  assert.deepEqual(
    ledger(orders, { query: '  tea ', city: 'Pune', venue: 'Patio', min: 121, max: 161, sort: 'low' }),
    [orders[3], orders[0]],
  )
  assert.deepEqual(ledger(orders, { from: '2026-05-10', to: '2026-05-10', status: 'active' }), [
    orders[1],
  ])
  assert.deepEqual(ledger(orders, { status: 'CANCELLED' }), [orders[2]])
  assert.deepEqual(ledger(orders, { query: 'garden' }), [orders[1]])
  assert.deepEqual(ledger(orders, { city: 'Delhi' }), [])
})
test('IST midnight is inclusive even when the browser runs in UTC', () => {
  const midnight = { ...orders[0], created_at: '2026-05-31T18:30:00Z' }
  assert.deepEqual(ledger([midnight], { from: '2026-06-01' }), [midnight])
})
test('spend summary includes commitments, skips cancellations and ranks dishes by quantity', () => {
  const s = summary(orders)
  assert.equal(s.total, 411)
  assert.equal(s.count, 3)
  assert.equal(s.mean, 137)
  assert.equal(s.pending, 100)
  assert.equal(s.cancelled, 120)
  assert.equal(s.portions, 9)
  assert.deepEqual(s.venues, [
    ['Patio', 311],
    ['Garden', 100],
  ])
  assert.deepEqual(s.dishes, [
    ['Tea', 6],
    ['Rice', 3],
  ])
  assert.equal(summary([]).mean, 0)
})
test('monthly plan includes current cart once, tracks month-end and allows overruns', () => {
  const now = '2026-05-31T17:00:00Z'
  const s = monthly(orders, 400, 20, 3, now)
  assert.equal(s.spent, 261)
  assert.equal(s.previous, 150)
  assert.equal(s.left, 139)
  assert.equal(s.daily, 119)
  assert.equal(s.perMeal, 39)
  assert.equal(s.days, 1)
  assert.equal(s.projected, 261)
  assert.equal(s.partial, false)
  const over = monthly(orders, 270, 20, 2, now)
  assert.equal(over.after, -11)
  assert.equal(over.daily, 0)
  assert.equal(over.perMeal, 0)
  assert.equal(monthly(Array(30).fill(orders[0]), 500, 0, 1, now).partial, true)
})
test('shareable receipt only contains merchant, food, date, status and price details', () => {
  const txt = receipt(orders[0])
  assert.match(txt, /Patio/)
  assert.match(txt, /2 × Tea/)
  assert.match(txt, /161/)
  assert.match(txt, /2026-05-12/)
  assert.doesNotMatch(txt, /Pune|SECRET|PRIVATE|500/)
})
test('numeric statement neutralizes merchant text by omission and zeroes cancelled spend', () => {
  const csv = statement([meal('2026-05-01', 100, 'CANCELLED', '=SUM(2)'), orders[0]])
  assert.equal(
    csv,
    'Date IST,Status,Portions,Bill INR,Spend INR\r\n2026-05-01,CANCELLED,3,100,0\r\n2026-05-12,DELIVERED,3,161,161',
  )
})
