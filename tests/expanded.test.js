import test from 'node:test'
import assert from 'node:assert/strict'
import { database, profileSchema, cities } from '../src/db.js'
import { commerce } from '../src/commerce.js'
import { tools } from '../src/protocol.js'
import { respond } from '../src/genie.js'
import { listings } from '../src/catalogue.js'
function setup(t, extra = {}) {
  const db = database(':memory:')
  t.after(() => db.close())
  const p = profileSchema.parse({
    city: 'Pune',
    diet: 'veg',
    budget: 500,
    allergens: ['peanut'],
    ...extra,
  })
  const service = commerce(db),
    owner = db.owner(db.create(p)),
    state = {}
  const call = async (name, args = {}) =>
    service.invoke(owner, name, tools[name].inputSchema.parse(args))
  return {
    call,
    say: (message) => respond(message, state, p, call),
    cart: () => service.cart(owner),
  }
}
test('official accounts cannot see or add demo food even with known IDs', async (t) => {
  const a = setup(t)
  assert.equal((await a.call('search_restaurants', { query: 'pizza' })).restaurants.length, 0)
  await assert.rejects(a.call('get_menu', { restaurant_id: 'R901' }))
  await assert.rejects(a.call('add_to_cart', { dish_id: 'D9001' }))
  for (const city of Object.keys(cities)) {
    const p = profileSchema.parse({ city, diet: 'veg', demo: true })
    for (const query of ['burger', 'pizza', 'sandwich', 'coffee', 'pasta', 'wrap'])
      assert.ok(listings(p, { query }).restaurants.length)
  }
})
test('a group invite cannot opt a guest into the demo catalogue', (t) => {
  const db = database(':memory:')
  t.after(() => db.close())
  const service = commerce(db)
  const account = (demo) =>
    db.owner(db.create(profileSchema.parse({ city: 'Pune', diet: 'veg', demo })))
  const host = account(true)
  const guest = account(false)
  const dish_id = 'D9501'
  service.invoke(host, 'add_to_cart', tools.add_to_cart.inputSchema.parse({ dish_id }))
  const { invite } = service.group(host, 'create', {})
  const before = service.cart(host)
  for (const action of ['menu', 'add']) {
    assert.throws(() => service.group(guest, action, { invite, dish_id }), { code: 'RESTAURANT' })
  }
  assert.deepEqual(service.cart(host), before)
  const participant = account(true)
  assert.ok(service.group(participant, 'menu', { invite }).dishes.some((d) => d.id === dish_id))
  service.group(participant, 'add', { invite, dish_id })
  assert.equal(service.cart(host).total, 238)
})
test('mixed quantities stage once before approval', async (t) => {
  const a = setup(t, { demo: true })
  const result = await a.say('order two burger and one pizza')
  assert.equal(result.kind, 'preview', result.text)
  assert.deepEqual(
    a.cart().items.map((d) => d.quantity),
    [2, 1],
  )
  assert.equal(a.cart().revision, 1)
  assert.equal((await a.say('yes')).kind, 'ordered')
})
test('a partial or unaffordable combo never silently edits the cart', async (t) => {
  for (const extra of [{ budget: 180 }, { allergens: ['gluten'] }, { allergens: ['dairy'] }]) {
    const a = setup(t, { demo: true, ...extra })
    await a.say('order burger and pizza')
    assert.equal(a.cart().items.length, 0)
  }
})

import { understand } from '../src/indic.js'
test('Marathi, Hindi, Hinglish and English can propose a meal without checkout', async (t) => {
  for (const message of [
    'मला एक बर्गर आणि एक पिझ्झा हवा आहे',
    'मुझे एक बर्गर और एक पिज्जा चाहिए',
    'mujhe ek burger aur ek pizza chahiye',
    'I want a pizza and burger',
  ]) {
    const a = setup(t, { demo: true })
    const input = understand(message)
    assert.ok(input.message, message)
    const offer = await a.say(input.message)
    assert.equal(offer.suggestions?.[0]?.message, 'add meal', message)
    assert.equal(a.cart().total, 0)
    assert.equal((await a.say('add meal')).kind, 'preview')
    assert.equal(a.cart().total, 338)
  }
})
test('no ambiguous choice or strict total can trigger a multi-item edit', async (t) => {
  const a = setup(t, { demo: true })
  for (const text of [
    'order burger or pizza',
    'order burger and pizza under 338',
    'order burger and pizza without dairy',
  ]) {
    await a.say(understand(text).message)
    assert.equal(a.cart().total, 0)
  }
})

test('yes to adding a suggested meal only opens review', async (t) => {
  const a = setup(t, { demo: true })
  await a.say('show burger and pizza')
  assert.equal((await a.say('yes')).kind, 'preview')
  assert.equal((await a.say('no')).kind, 'paused')
})
