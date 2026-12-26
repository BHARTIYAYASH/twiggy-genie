import test from 'node:test'
import assert from 'node:assert/strict'
import { database, profileSchema, cities } from '../src/db.js'
import { commerce } from '../src/commerce.js'
import * as catalogue from '../src/catalogue.js'
import { tools, withClient } from '../src/protocol.js'
import { app } from '../src/server.js'
import { fresh } from './client.js'

const profile = (overrides = {}) =>
  profileSchema.parse({ city: 'Bengaluru', diet: 'veg', budget: 1500, ...overrides })

function fixture(t, overrides) {
  const db = database(':memory:')
  t.after(() => db.close())
  const create = (options) => db.owner(db.create(profile(options)))
  const owner = create(overrides)
  let time = Date.now()
  const service = commerce(db, { stepMs: 1000, now: () => time })
  const call = (name, args = {}) => service.invoke(owner, name, args)
  const edit = (args) => call('add_to_cart', args)
  const cart = () => call('view_cart')
  return { db, service, owner, create, call, cart, edit, advance: (ms) => (time += ms) }
}

test('cart and preview distinguish the account budget, request cap and actual restaurant', (t) => {
  const { call, edit, cart } = fixture(t)
  assert.equal(cart().profile_budget, 1500)
  assert.equal(cart().max_total, null)
  assert.equal(cart().venue, null)
  const added = edit({ dish_id: 'D0001', max_total: 400 })
  assert.equal(added.budget, 400)
  assert.equal(added.profile_budget, 1500)
  assert.equal(added.max_total, 400)
  assert.equal(added.venue.id, 'R001')
  assert.equal(added.venue.distance_km, 8.12)
  assert.equal(added.venue.open_hours, '10:00-23:00')
  assert.equal(added.venue.name, added.restaurant)
  assert.deepEqual(tools.add_to_cart.outputSchema.parse(added), added)
  assert.deepEqual(cart(), added)
  const preview = call('preview_order')
  assert.deepEqual(tools.preview_order.outputSchema.parse(preview), preview)
  assert.equal(preview.max_total, 400)
  assert.deepEqual(preview.venue, added.venue)
})

test('resetting a cap checks the revision and revokes an existing approval without losing food', (t) => {
  const { call, edit, cart } = fixture(t)
  const capped = edit({ dish_id: 'D0001', max_total: 350 })
  const { confirmation_id } = call('preview_order')
  const reset = { operation: 'reset_budget', expected_revision: capped.revision }
  assert.ok(tools.add_to_cart.inputSchema.safeParse(reset).success)
  assert.throws(() => edit({ operation: 'reset_budget' }), { code: 'STALE' })
  assert.throws(() => edit({ ...reset, expected_revision: 0 }), { code: 'STALE' })
  assert.deepEqual(cart(), capped)
  const restored = edit(reset)
  assert.deepEqual(restored.items, capped.items)
  assert.equal(restored.revision, capped.revision + 1)
  assert.equal(restored.max_total, null)
  assert.equal(restored.budget, 1500)
  assert.deepEqual(cart(), restored)
  assert.throws(() => call('place_order', { confirmation_id }), { code: 'CONFIRMATION' })
  assert.equal(edit({ dish_id: 'D0001' }).total, 686)
  assert.throws(() => edit({ dish_id: 'D0001', quantity: 3 }), { code: 'BUDGET' })
})

function orderTwoDishes({ edit, call }) {
  edit({ dish_id: 'D0001', quantity: 2 })
  edit({ dish_id: 'D0010' })
  const { confirmation_id } = call('preview_order')
  return call('place_order', { confirmation_id })
}

test('repeat revalidates every original dish in one edit with the current address and request cap', (t) => {
  const f = fixture(t)
  const order = orderTwoDishes(f)
  const { service, owner, edit, cart } = f
  service.changeProfile(owner, profile({ address: 'A new flat' }))
  const args = { operation: 'repeat', order_id: order.order_id, expected_revision: cart().revision }
  assert.ok(tools.add_to_cart.inputSchema.safeParse(args).success)
  assert.throws(() => edit({ ...args, max_total: order.total - 1 }), { code: 'BUDGET' })
  assert.throws(() => edit({ ...args, expected_revision: 0 }), { code: 'STALE' })
  assert.throws(() => edit({ ...args, expected_revision: undefined }), { code: 'STALE' })
  assert.throws(() => edit({ ...args, order_id: undefined }), { code: 'ORDER' })
  assert.deepEqual(cart().items, [])
  const restored = edit({ ...args, max_total: order.total })
  assert.deepEqual(restored.items, order.items)
  assert.equal(restored.address, 'A new flat')
  assert.equal(restored.revision, args.expected_revision + 1)
  assert.equal(restored.max_total, order.total)
  assert.throws(() => edit({ ...args, expected_revision: restored.revision }), { code: 'NOT_EMPTY' })
  assert.deepEqual(cart(), restored)
  assert.deepEqual(service.history(owner), [order])
})

test('incompatible orders stay in history but cannot be repeated even partially', (t) => {
  const f = fixture(t)
  const order = orderTwoDishes(f)
  const { service, owner, edit, cart, call } = f
  assert.equal(order.can_repeat, true)
  assert.equal(service.canRepeat(owner, order), true)
  const stranger = f.create()
  const args = { operation: 'repeat', order_id: order.order_id }
  assert.equal(service.canRepeat(stranger, order), false)
  assert.throws(() => service.invoke(stranger, 'add_to_cart', { ...args, expected_revision: 0 }), {
    code: 'ORDER',
  })
  for (const [changes, code] of [
    [{ allergens: ['peanut'] }, 'RESTRICTED'],
    [{ diet: 'jain' }, 'RESTRICTED'],
    [{ city: 'Pune' }, 'LOCATION'],
    [{ budget: 800 }, 'BUDGET'],
  ]) {
    service.changeProfile(owner, profile(changes))
    assert.equal(service.history(owner)[0].can_repeat, false)
    assert.equal(service.canRepeat(owner, order), false)
    const before = cart()
    assert.throws(() => edit({ ...args, expected_revision: before.revision }), { code })
    assert.deepEqual(cart(), before)
  }
  service.changeProfile(owner, profile())
  const cancelled = call('cancel_order', { order_id: order.order_id })
  assert.equal(cancelled.can_repeat, false)
  assert.throws(() => edit({ ...args, expected_revision: cart().revision }), { code: 'CANCELLED' })
})

test('order timing uses the configured simulation interval, including for legacy snapshots', (t) => {
  const f = fixture(t)
  const order = orderTwoDishes(f)
  assert.equal(order.step_ms, 1000)
  assert.equal(Date.parse(order.cancel_until), Date.parse(order.created_at) + 2000)
  assert.deepEqual(tools.place_order.outputSchema.parse(order), order)
  f.db.run(
    "UPDATE orders SET snapshot=json_remove(snapshot, '$.profile_budget', '$.max_total', '$.venue')",
  )
  f.advance(2000)
  const legacy = f.call('track_order')
  assert.equal(legacy.status, 'PREPARING')
  assert.equal(legacy.cancel_until, order.cancel_until)
  assert.equal(legacy.profile_budget, order.budget)
  assert.equal(legacy.max_total, null)
  assert.equal(legacy.venue, null)
  assert.equal(legacy.can_repeat, true)
  assert.deepEqual(tools.track_order.outputSchema.parse(legacy), legacy)
  assert.throws(() => f.call('cancel_order', { order_id: order.order_id }), { code: 'TOO_LATE' })
})

test('a group can add multiple portions within both budgets without exposing host data', (t) => {
  const { service, create, owner, edit, call, cart } = fixture(t, {
    address: 'Private home',
    allergens: ['peanut'],
  })
  edit({ dish_id: 'D0001', max_total: 1200 })
  const { confirmation_id } = call('preview_order')
  const guest = create({ diet: 'jain', budget: 600 })
  const { invite } = service.group(owner, 'create', {})
  const group = (action, args) => service.group(guest, action, { invite, ...args })
  const menu = group('menu')
  assert.equal(menu.budget, 1200)
  assert.equal(menu.remaining_budget, 857)
  assert.equal(menu.venue.open_hours, '10:00-23:00')
  assert.doesNotMatch(JSON.stringify(menu), /Private home|distance_km|eta_minutes|profile_budget/)
  assert.ok(!menu.dishes.some((d) => d.id === 'D0010' || d.id === 'D0001'))
  // Three upmas fit the shared balance, but exceed this guest's budget.
  assert.throws(() => group('add', { dish_id: 'D0009', quantity: 3 }), { code: 'RESTRICTED' })
  const dish = menu.dishes.find((d) => d.id === 'D0005')
  assert.equal(dish.max_quantity, 2)
  assert.equal(dish.rating, 3.2)
  assert.equal(dish.prep_minutes, 30)
  const add = (quantity) => group('add', { dish_id: dish.id, quantity })
  for (const quantity of [0, 1.5, 51]) assert.throws(() => add(quantity), { code: 'QUANTITY' })
  assert.throws(() => add(3), { code: 'RESTRICTED' })
  assert.deepEqual(add(2), { added: true, quantity: 2, remaining_budget: 285 })
  assert.throws(() => add(1), { code: 'RESTRICTED' })
  assert.equal(group('menu').remaining_budget, 285)
  assert.equal(cart().items[1].quantity, 2)
  assert.equal(service.cart(guest).total, 0)
  assert.throws(() => call('place_order', { confirmation_id }), { code: 'CONFIRMATION' })
})

test('group portion options account for the per-dish cap, including existing quantities', (t) => {
  const { service, create, owner, edit } = fixture(t, { budget: 100000 })
  edit({ dish_id: 'D0001', quantity: 49 })
  const guest = create({ budget: 100000 })
  const { invite } = service.group(owner, 'create', {})
  const dish = () => service.group(guest, 'menu', { invite }).dishes.find((d) => d.id === 'D0001')
  assert.equal(dish().max_quantity, 1)
  service.group(guest, 'add', { dish_id: 'D0001', quantity: 1, invite })
  assert.equal(dish(), undefined)
})

test('a profile change drops copied GPS coordinates and preserves fresh coordinates', (t) => {
  const { service, db, owner } = fixture(t, { address: 'Office', lat: 13.05, lng: 77.61 })
  const update = (changes) =>
    service.changeProfile(owner, profile({ ...db.profile(owner), ...changes })).profile
  const changed = update({ address: 'Home' })
  assert.deepEqual([changed.lat, changed.lng], cities.Bengaluru)
  const fresh = update({ address: 'New office', lat: 13.02, lng: 77.7 })
  assert.deepEqual([fresh.lat, fresh.lng], [13.02, 77.7])
  assert.equal(update({ budget: 900 }).lng, 77.7)
  const moved = update({ city: 'Pune', address: 'New home' })
  assert.deepEqual([moved.lat, moved.lng], cities.Pune)
  update({ address: 'Pune city centre' })
  assert.equal(update({ city: 'Mumbai' }).address, 'Mumbai city centre')
})

test('draft counts include every safe, affordable dish in open restaurants, beyond the top three', () => {
  const draft = profile({ diet: 'jain', allergens: ['peanut'], budget: 300 })
  const available = [...catalogue.dishes.values()].filter((d) => {
    const r = catalogue.restaurants.get(d.restaurant_id)
    return (
      r.is_open &&
      r.city === draft.city &&
      d.jain_friendly &&
      d.veg_type === 'veg' &&
      !d.allergens.includes('peanut') &&
      d.price <= 300
    )
  })
  assert.equal(catalogue.matchCount(draft), available.length)
  assert.equal(catalogue.matchCount(profile({ allergens: ['unlisted'] })), 0)
})

test('meal searches avoid snacks and desserts while explicit street food remains searchable', () => {
  const { restaurants } = catalogue.listings(profile(), { meal_only: true })
  assert.ok(restaurants.length > 0)
  assert.ok(restaurants.every((r) => !['Street Food', 'Desserts'].includes(r.cuisine)))
  assert.ok(catalogue.listings(profile(), { cuisine: 'Street Food' }).restaurants.length)
})

test('linked assistant status is owner-scoped, expires, and never returns the secret', (t) => {
  const { db, owner, create } = fixture(t)
  const inactive = { active: false, expires_at: null }
  assert.deepEqual(db.clientKeyStatus(owner), inactive)
  const { token } = db.clientKey(owner, true)
  const status = db.clientKeyStatus(owner)
  assert.deepEqual(Object.keys(status).sort(), ['active', 'expires_at'])
  assert.equal(status.active, true)
  assert.ok(Date.parse(status.expires_at) > Date.now())
  assert.ok(!JSON.stringify(status).includes(token))
  assert.deepEqual(db.clientKeyStatus(create()), inactive)
  db.run('UPDATE sessions SET expires=0 WHERE hash IN (SELECT hash FROM client_keys)')
  assert.deepEqual(db.clientKeyStatus(owner), inactive)
  db.clientKey(owner, true)
  db.clientKey(owner, false)
  assert.deepEqual(db.clientKeyStatus(owner), inactive)
})

async function liveClient(t, options) {
  const server = app({ path: ':memory:' })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const base = 'http://127.0.0.1:' + server.address().port
  const token = await fresh(base, options)
  const trace = []
  const run = (fn) => withClient(base + '/mcp', token, (event) => trace.push(event), fn)
  return { base, token, trace, run }
}

test('live MCP traces give safe reasons and elapsed times without addresses or secrets', async (t) => {
  const { run, token, trace } = await liveClient(t, {
    address: 'Private delivery',
    allergens: ['peanut'],
  })
  const preview = await run(async (call) => {
    await assert.rejects(call('add_to_cart', { dish_id: 'D0010' }), { code: 'RESTRICTED' })
    await assert.rejects(call('add_to_cart', { dish_id: 'bad-input' }), { code: 'INPUT' })
    await call('add_to_cart', { dish_id: 'D0001' })
    return call('preview_order')
  })
  assert.deepEqual(
    trace.map((e) => e.ok),
    [false, false, true, true],
  )
  assert.equal(trace[0].code, 'RESTRICTED')
  assert.match(trace[0].detail, /diet|allergen/i)
  assert.equal(trace[1].code, 'INPUT')
  assert.ok(trace.every((e) => Number.isInteger(e.ms) && e.ms >= 0))
  const output = JSON.stringify(trace)
  assert.doesNotMatch(output, /Private delivery|peanut|bad-input|confirmation_id/i)
  assert.ok(!output.includes(token) && !output.includes(preview.confirmation_id))
})

test('expired sessions produce a safe, timed trace without leaking the HTTP response', async (t) => {
  const { run, base, token, trace } = await liveClient(t)
  await run(async (call) => {
    await fetch(base + '/api/logout', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: '{}',
    })
    await assert.rejects(call('view_cart'), { code: 'AUTH' })
  })
  assert.equal(trace.length, 1)
  assert.equal(trace[0].ok, false)
  assert.equal(trace[0].code, 'AUTH')
  assert.ok(trace[0].ms >= 0)
  assert.ok(!JSON.stringify(trace).includes(token))
})

test('a cap reset cannot silently ignore a conflicting spending limit', (t) => {
  const { edit, cart } = fixture(t)
  const current = edit({ dish_id: 'D0001', max_total: 400 })
  const reset = { operation: 'reset_budget', expected_revision: current.revision }
  assert.throws(() => edit({ ...reset, max_total: 350 }), { code: 'INPUT' })
  assert.deepEqual(cart(), current)
})

test('repeat cannot silently discard quantity or dish edits', (t) => {
  const f = fixture(t)
  const { order_id } = orderTwoDishes(f)
  const args = { operation: 'repeat', order_id, expected_revision: f.cart().revision }
  assert.throws(() => f.edit({ ...args, quantity: 3 }), { code: 'INPUT' })
  assert.throws(() => f.edit({ ...args, dish_id: 'D0003' }), { code: 'INPUT' })
  assert.deepEqual(f.cart().items, [])
})

test('a blocked edit names the binding budget if it exceeds both limits', (t) => {
  const { edit } = fixture(t, { budget: 500 })
  edit({ dish_id: 'D0001', max_total: 350 })
  assert.throws(() => edit({ dish_id: 'D0001' }), /350 request limit/)
})

test('chat exclusions survive guest additions, other clients, quantity edits and budget resets', async (t) => {
  const { service, edit, cart, owner, create, call, db } = fixture(t, { diet: 'nonveg' })
  const { respond } = await import('../src/genie.js')
  const result = await respond(
    'order a vegetarian dosa from Chaat Hub 1, no peanuts',
    {},
    db.profile(owner),
    async (name, args) => call(name, args),
  )
  assert.equal(result.kind, 'preview')
  assert.deepEqual(cart().request_allergens, ['peanut'])
  const guest = create({ diet: 'nonveg' })
  const link = service.group(owner, 'create', {})
  const menu = service.group(guest, 'menu', link)
  assert.ok(menu.dishes.every((d) => !d.allergens.includes('peanut') && d.veg_type === 'veg'))
  assert.throws(() => service.group(guest, 'add', { ...link, dish_id: 'D0010' }), /Unavailable/)
  edit({ operation: 'reset_budget', expected_revision: cart().revision })
  edit({ operation: 'set', dish_id: cart().items[0].id, quantity: 2 })
  assert.throws(() => edit({ dish_id: 'D0010' }), /peanut/)
  assert.throws(() => edit({ dish_id: 'D0002' }), /veg/)
  assert.equal(cart().items.length, 1)
  edit({ operation: 'clear' })
  assert.equal(edit({ dish_id: 'D0010' }).items.length, 1)
})
