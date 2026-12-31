import { test } from 'node:test'
import assert from 'node:assert/strict'
import { database, profileSchema } from '../src/db.js'
import { commerce } from '../src/commerce.js'
import { respond } from '../src/genie.js'
import { parse } from '../src/food-request.js'

test('a concurrent edit before preview cannot replace the other device’s quote', async (t) => {
  const db = database(':memory:')
  t.after(() => db.close())
  const profile = profileSchema.parse({ city: 'Bengaluru', diet: 'veg', budget: 1500 })
  const owner = db.owner(db.create(profile))
  const service = commerce(db)
  const call = (name, args = {}) => service.invoke(owner, name, args)
  const state = {}
  let other
  const result = await respond('order a dosa', state, profile, async (name, args) => {
    if (name === 'preview_order') {
      const cart = call('view_cart')
      call('add_to_cart', { dish_id: cart.items[0].id, expected_revision: cart.revision })
      other = call('preview_order')
    }
    return call(name, args)
  })
  assert.ok(other)
  assert.match(result.text, /cart changed/)
  assert.equal(state.preview, undefined)
  assert.equal(call('place_order', { confirmation_id: other.confirmation_id }).status, 'PLACED')
})

test('a two-dish meal fits even when the highly rated options exceed the budget', async (t) => {
  const db = database(':memory:')
  t.after(() => db.close())
  const profile = profileSchema.parse({ city: 'Pune', diet: 'veg', budget: 400 })
  const owner = db.owner(db.create(profile))
  const service = commerce(db)
  const call = async (name, args = {}) => service.invoke(owner, name, args)
  const result = await respond('order noodles and rice under ₹400', {}, profile, call)
  assert.equal(result.kind, 'preview', result.text)
  const cart = service.cart(owner)
  assert.equal(cart.total, 368)
  assert.equal(cart.items.length, 2)
  assert.equal(service.history(owner).length, 0)
})

test('under a delivery deadline is stricter than within', () => {
  assert.equal(parse('dosa under 30 minutes').filters.max_eta_minutes, 29)
  assert.equal(parse('dosa within 30 minutes').filters.max_eta_minutes, 30)
  assert.equal(parse('dosa under 30 minutes').cap, undefined)
})
