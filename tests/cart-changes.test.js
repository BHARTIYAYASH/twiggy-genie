import test from 'node:test'
import assert from 'node:assert/strict'
import { database, profileSchema } from '../src/db.js'
import { commerce } from '../src/commerce.js'
import { respond } from '../src/genie.js'
import { tools } from '../src/protocol.js'

async function setup(t) {
  const db = database(':memory:')
  t.after(() => db.close())
  const profile = profileSchema.parse({ city: 'Pune', diet: 'veg', budget: 700 })
  const owner = db.owner(db.create(profile))
  const service = commerce(db)
  const call = (name, args = {}) => tools[name].outputSchema.parse(
    service.invoke(owner, name, tools[name].inputSchema.parse(args)))
  const state = {}
  const say = message => respond(message, state, profile, call)
  await say('order spicy paneer under ₹300')
  return { say, call, service, owner, db }
}

test('a second client cannot review a blocked meal or reuse an earlier quote', async t => {
  const { say, call, owner, db } = await setup(t)
  const quote = call('preview_order')
  await say('I have a dairy allergy')
  const other = commerce(db)
  assert.throws(() => other.invoke(owner, 'preview_order', {}), { code: 'RESTRICTED' })
  assert.throws(() => call('place_order', { confirmation_id: quote.confirmation_id }), { code: 'CONFIRMATION' })
  const cart = other.cart(owner)
  assert.match(cart.checkout_blocked, /dairy/)
  assert.equal(cart.revision, quote.revision + 1)
  assert.deepEqual(db.profile(owner).allergens, [])
  assert.throws(() => call('add_to_cart', { operation: 'restrict', expected_revision: quote.revision,
    exclude_allergens: ['soy'] }), { code: 'STALE' })
  assert.deepEqual(other.cart(owner), cart)
  assert.equal(other.history(owner).length, 0)
})

test('replacement needs a selection and fresh approval under the same cap', async t => {
  const { say, call } = await setup(t)
  const result = await say('I am allergic to dairy and peanuts')
  assert.ok(result.options.length)
  for (const { dish } of result.options) {
    assert.ok(!dish.allergens.some(k => ['dairy','peanut'].includes(k)))
    assert.ok(dish.price <= 299)
  }
  assert.equal((await say('yes')).kind, 'options')
  assert.ok(call('view_cart').checkout_blocked)
  await say('review cart')
  assert.equal((await say('choose ' + result.options[0].id)).kind, 'preview')
  const cart = call('view_cart')
  assert.deepEqual(cart.request_allergens, ['dairy','peanut'])
  assert.equal(cart.budget, 299)
  assert.equal(cart.checkout_blocked, undefined)
  await say('clear cart')
  assert.deepEqual(call('view_cart').request_allergens, [])
})

test('over-budget quantity offers affordable portions without staging a swap', async t => {
  const { say, call } = await setup(t)
  const cart = call('view_cart')
  const answer = await say('Make it two but do not order')
  assert.deepEqual(call('view_cart'), cart)
  assert.ok(answer.options?.length)
  for (const choice of answer.options) {
    assert.equal(choice.quantity, 2)
    assert.ok(choice.dish.price * 2 <= cart.budget)
  }
  assert.equal((await say('choose ' + answer.options[0].id)).kind, 'preview')
  assert.equal(call('view_cart').items[0].quantity, 2)
})
