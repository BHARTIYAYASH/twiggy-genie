import test from 'node:test'
import assert from 'node:assert/strict'
import { app } from '../src/server.js'
import { fresh } from './client.js'

async function setup(t, profile = {}, options = {}) {
  let time = Date.now()
  const server = app({ path: ':memory:', now: () => time, ...options })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const base = 'http://127.0.0.1:' + server.address().port
  const token = await fresh(base, { city: 'Bengaluru', budget: 3000, ...profile })
  const request = (route, body, auth = token) =>
    fetch(base + '/api/' + route, {
      ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }),
      headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: 'Bearer ' + auth } : {}) },
    })
  const api = async (...args) => (await request(...args)).json()
  const say = async (message, allow_external_inference = false) => {
    const response = await request('chat', { message, allow_external_inference })
    assert.equal(response.status, 200)
    return JSON.parse((await response.text()).trim().split('\n\n').at(-1).split('data: ')[1])
  }
  return { api, request, say, token, base, advance: (ms) => (time += ms) }
}

test('home reset removes pending confirmation even across clients, preserving cart and hard restrictions', async (t) => {
  const { api, say, request, base } = await setup(t, { budget: 800 })
  assert.equal((await request('chat/reset', {}, null)).status, 401)
  const state = await say('order something from Dosa Junction 7 no dairy under 700')
  assert.equal(state.kind, 'preview')
  const otherPreview = await api('preview_order', {})
  const reset = await api('chat/reset', {})
  assert.deepEqual(reset.cart.items, state.cart.items)
  assert.equal(reset.cart.budget, 699)
  assert.ok(reset.cart.request_restrictions.exclude_allergens.includes('dairy'))
  assert.ok(reset.cart.revision > state.cart.revision)
  assert.equal((await say('yes')).kind, 'clarify')
  assert.equal((await api('place_order', { confirmation_id: otherPreview.confirmation_id })).code, 'CONFIRMATION')
  assert.equal((await api('add_to_cart', { dish_id: 'D0151' })).code, 'RESTRICTED')
  assert.equal((await api('me')).orders.length, 0)
  const stranger = await fresh(base)
  await api('chat/reset', {}, stranger)
  assert.deepEqual((await api('me')).cart, reset.cart)
})

test('explicit cap reset preserves restrictions and cart, clears stale preview, enforces cart revision', async (t) => {
  const { api, say } = await setup(t, { budget: 800 })
  const preview = await say('order something from Dosa Junction 7 no dairy under 500')
  assert.equal(preview.kind, 'preview')
  const external = await api('preview_order', {})
  assert.equal((await api('cart/reset-cap', { expected_revision: preview.cart.revision - 1 })).code, 'STALE')
  const cart = await api('cart/reset-cap', { expected_revision: preview.cart.revision })
  assert.equal(cart.budget, 800)
  assert.equal(cart.profile_budget, 800)
  assert.deepEqual(cart.items, preview.cart.items)
  assert.ok(cart.request_restrictions.exclude_allergens.includes('dairy'))
  assert.equal((await api('place_order', { confirmation_id: external.confirmation_id })).code, 'CONFIRMATION')
  assert.equal((await say('yes')).kind, 'clarify')
  assert.equal((await api('add_to_cart', { dish_id: 'D0151' })).code, 'RESTRICTED')
  const cleared = await api('cart/clear', { expected_revision: cart.revision })
  assert.deepEqual(cleared.items, [])
  assert.equal(cleared.request_restrictions, undefined)
})

test('a home or inline cart reset cannot race a pending chat', async (t) => {
  let enteredResolve, finish
  const entered = new Promise((resolve) => (enteredResolve = resolve))
  const gate = new Promise((resolve) => (finish = resolve))
  const { api, say, request } = await setup(t, {}, { interpreter: async () => {
    enteredResolve()
    await gate
    return { query: 'dosa' }
  } })
  const reply = say('I fancy a crispy fermented pancake', true)
  try {
    await entered
    assert.equal((await request('chat/reset', {})).status, 409)
    assert.equal((await request('cart/clear', { expected_revision: 0 })).status, 409)
    assert.equal((await request('cart/reset-cap', { expected_revision: 0 })).status, 409)
    const me = await api('me')
    assert.equal((await request('profile', { ...me.profile, city: 'Pune' })).status, 409)
    assert.equal((await api('me')).profile.city, 'Bengaluru')
  } finally { finish() }
  const end = await reply
  assert.equal(end.kind, 'options')
  await api('chat/reset', {})
  assert.equal((await say('choose ' + end.options[0].id)).kind, 'clarify')
  assert.equal((await api('me')).cart.items.length, 0)
})

test('repeat multi-item order atomically; hide and refuse the full repeat when changed profile conflicts', async (t) => {
  const { api, say } = await setup(t)
  await api('add_to_cart', { dish_id: 'D0001', quantity: 2 })
  // Exact second dish from the same restaurant, still safe under profile.
  const menu = await api('get_menu', { restaurant_id: 'R001' })
  const extra = menu.dishes.find((d) => d.id !== 'D0001' && d.veg_type === 'veg' && d.allergens.includes('gluten')) ?? menu.dishes.find((d) => d.id !== 'D0001' && d.allergens.length)
  assert.ok(extra)
  // Choose a changed allergen that blocks at least one item of this order.
  const allergen = extra.allergens[0]
  await api('add_to_cart', { dish_id: extra.id })
  const first = await api('preview_order', {})
  const order = await api('place_order', { confirmation_id: first.confirmation_id })
  assert.equal(order.status, 'PLACED')
  const me = await api('me')
  assert.equal(me.usual.items.length, 2)
  const repeat = await say('my usual')
  assert.equal(repeat.kind, 'preview')
  assert.deepEqual(repeat.cart.items.map((d) => [d.id, d.quantity]), first.items.map((d) => [d.id, d.quantity]))
  await api('cart/clear', { expected_revision: repeat.cart.revision })
  await api('profile', { ...me.profile, allergens: [allergen] })
  assert.equal((await api('me')).usual, null)
  const blocked = await say('my usual')
  assert.equal(blocked.kind, 'unavailable')
  assert.deepEqual(blocked.cart.items, [])
  assert.equal(blocked.orders.length, 1)
})

test('second checkout preserves the quote deadline and status exposes simulator timing', async (t) => {
  const { api, say, advance } = await setup(t, { budget: 6000 }, { stepMs: 15000 })
  const preview = await say('order 20 spicy paneer')
  assert.equal(preview.kind, 'preview')
  assert.equal(preview.requires_double_confirmation, true)
  assert.ok(Date.parse(preview.expires_at))
  const second = await say('yes')
  assert.equal(second.kind, 'second')
  assert.equal(second.expires_at, preview.expires_at)
  assert.equal(second.requires_double_confirmation, true)
  assert.equal(second.orders.length, 0)
  const { order } = await say('yes')
  assert.equal(order.simulator_step_ms, 15000)
  assert.equal(Date.parse(order.cancel_until) - Date.parse(order.created_at), 30000)
  advance(30001)
  const current = await api('track_order', { order_id: order.order_id })
  assert.equal(current.status, 'PREPARING')
  assert.equal((await api('cancel_order', { order_id: order.order_id })).code, 'TOO_LATE')
})

test('actual recommendation metadata and cart details are delivered', async (t) => {
  const { say } = await setup(t)
  const options = await say('show dosa')
  assert.equal(options.kind, 'options')
  for (const d of options.options) {
    assert.equal(typeof d.distance_km, 'number')
    assert.equal(typeof d.restaurant_rating, 'number')
    assert.equal(typeof d.open_hours, 'string')
    assert.equal(typeof d.prep_minutes, 'number')
    assert.ok(d.match_count >= 1)
    assert.ok(d.min_price <= d.price)
  }
  const preview = await say('choose ' + options.options[0].id)
  assert.equal(preview.cart.restaurant_details.distance_km, options.options[0].distance_km)
  assert.equal(preview.cart.restaurant_details.rating, options.options[0].restaurant_rating)
})
