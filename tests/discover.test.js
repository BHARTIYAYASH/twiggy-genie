import assert from 'node:assert/strict'
import test from 'node:test'
import * as tools from '../public/discover.js'

const venue = { id: 'R1', name: 'South Kitchen', cuisine: 'Indian', rating: 4.2, distance_km: 2 }
const rice = {
  id: 'D1',
  venue,
  name: 'Lemon Rice',
  veg_type: 'veg',
  allergens: [],
  jain_friendly: true,
  price: 145,
  eta_minutes: 22,
  spice_level: 2,
  rating: 4.8,
}
const dosa = {
  ...rice,
  id: 'D2',
  name: 'Dosa',
  allergens: ['dairy'],
  jain_friendly: false,
  price: 92,
  eta_minutes: 32,
  spice_level: 4,
  rating: 4.6,
}
const egg = {
  ...rice,
  id: 'D3',
  name: 'Egg rice',
  veg_type: 'egg',
  jain_friendly: false,
  price: 85,
  rating: 3.4,
  venue: { ...venue, name: 'East', id: 'R2', distance_km: 3 },
}
const dishes = [dosa, rice, egg]
const cart = { items: [], budget: 350, total: 0, eta_minutes: 0, revision: 9 }
const line = (dish, quantity = 1) => ({ dish, quantity })
test('intersect search terms on one dish and venue', () => {
  assert.deepEqual(tools.matches(dishes, { q: 'souTH lemon indian' }), [rice])
  assert.deepEqual(tools.matches(dishes, { q: 'dosa rice' }), [])
  assert.deepEqual(tools.matches(dishes, { q: 'd3' }), [egg])
})
test('intersect diet, exclusions and delivery constraints', () => {
  for (const f of [
    { diet: 'jain' },
    { diet: 'veg', eta: 25 },
    { distance: 2, avoid: ['dairy'] },
    { spice: 2, rating: 4 },
    { venue: 'R1', spice: 3 },
    { minSpice: 2, maxPrice: 145, rating: 4.7 },
  ]) {
    assert.deepEqual(tools.matches(dishes, f), [rice])
  }
  assert.deepEqual(tools.matches(dishes, { minSpice: 3, maxPrice: 91 }), [])
  assert.deepEqual(tools.matches(dishes, { cuisine: 'Chinese' }), [])
})
test('rank without mutating the source', () => {
  assert.deepEqual(tools.matches(dishes, { sort: 'price' }), [egg, dosa, rice])
  assert.deepEqual(tools.matches(dishes, { sort: 'rating' }), [rice, dosa, egg])
  assert.equal(dishes[0], dosa)
})
test('keep a draft within the existing venue, accumulated quantity and budget', () => {
  const filled = { ...cart, items: [{ ...rice, quantity: 1 }], venue, total: 145, eta_minutes: 22 }
  const plan = tools.planBill(filled, [line(dosa, 2)], 329)
  assert.equal(plan.total, 329)
  assert.equal(plan.left, 0)
  assert.equal(plan.eta, 32)
  assert.equal(plan.problem, '')
  assert.ok(tools.planBill(filled, [line(dosa, 2)], 328).problem)
  assert.ok(tools.planBill(filled, [line(egg)]).problem)
  assert.ok(tools.planBill(cart, [line(rice), line(egg)]).problem)
  assert.ok(tools.planBill({ ...filled, budget: 100000 }, [line(rice, 50)]).problem)
  assert.ok(tools.planBill(cart, [line(rice, 3)], 999).problem)
  assert.ok(tools.planBill(cart, [line(rice, 0.5)]).problem)
})
test('find a varied menu with distinct dishes from a single venue', () => {
  assert.deepEqual(
    tools
      .suggest(dishes, 2, cart, 237)
      .map((l) => l.dish.id)
      .sort(),
    ['D1', 'D2'],
  )
  assert.deepEqual(tools.suggest(dishes, 2, cart, 236), [])
  assert.deepEqual(tools.suggest(dishes, 2, { ...cart, venue: egg.venue }), [])
})
test('split the projected bill to the last rupee', () => {
  assert.deepEqual(tools.splitBill(202, 3), [68, 67, 67])
})
