import test from 'node:test'
import assert from 'node:assert/strict'
import { database, profileSchema } from '../src/db.js'
import { commerce } from '../src/commerce.js'
import { orchestrator, tools } from '../src/protocol.js'

function account(t, profile = {}) {
  const db = database(':memory:')
  t.after(() => db.close())
  const owner = db.owner(db.create(profileSchema.parse({ city: 'Bengaluru', diet: 'veg', budget: 900, ...profile })))
  return orchestrator(commerce(db), owner)
}
const dish_ids = ['D0001', 'D0005']

test('comparison computes per-alternative savings and ETA and preserves the approval', (t) => {
  const call = account(t)
  call('add_to_cart', { dish_id: 'D0001' })
  const { confirmation_id } = call('preview_order')
  const result = call('compare_dishes', { dish_ids, quantity: 2 })
  assert.equal(tools.compare_dishes.annotations.readOnlyHint, true)
  assert.deepEqual(result.options.map(d => d.subtotal), [686, 572])
  assert.deepEqual(result.options.map(d => d.extra_rupees), [114, 0])
  const fastest = Math.min(...result.options.map(d => d.eta_minutes))
  for (const d of result.options) assert.equal(d.extra_minutes, d.eta_minutes - fastest)
  assert.doesNotMatch(JSON.stringify(result), /address|confirmation_id|description/)
  assert.equal(call('place_order', { confirmation_id }).total, 343)
})

test('comparison rejects forbidden dishes and respects saved cart limits', (t) => {
  const call = account(t, { allergens: ['peanut'] })
  for (const [id, code] of [['D0002','RESTRICTED'], ['D0010','RESTRICTED'], ['D9001','DISH']])
    assert.throws(() => call('compare_dishes', { dish_ids: ['D0001', id] }), { code })
  assert.throws(() => call('compare_dishes', { dish_ids: ['D0001','D0001'] }))
  call('add_to_cart', { dish_id: 'D0001', max_total: 400 })
  assert.throws(() => call('compare_dishes', { dish_ids, quantity: 2 }), { code: 'BUDGET' })
  assert.equal(call('view_cart').total, 343)
})
