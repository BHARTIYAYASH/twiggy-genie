import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { cities } from '../src/db.js'
import { app } from '../src/server.js'
import dishes from '../data/dishes.json' with { type: 'json' }
import restaurants from '../data/restaurants.json' with { type: 'json' }
import { fresh } from '../tests/client.js'
import { chat } from './run.js'
import { eta } from './score.js'

const requests = [
  ['show the cheapest vegetarian meal', 'show the fastest vegetarian meal'],
  ['सबसे सस्ता शाकाहारी खाना दिखाओ', 'सबसे जल्दी शाकाहारी खाना दिखाओ'],
  ['सर्वात स्वस्त शाकाहारी जेवण दाखवा', 'सर्वात लवकर शाकाहारी जेवण दाखवा'],
  ['sabse sasta veg khana dikhao', 'sabse jaldi veg khana dikhao'],
]

test('rank all eligible meals before truncating menus', async (t) => {
  const server = app({ path: ':memory:', interpret: null }).listen(0, '127.0.0.1')
  t.after(() => server.close())
  await once(server, 'listening')
  const base = 'http://127.0.0.1:' + server.address().port
  for (const city of Object.keys(cities)) {
    const menus = new Map(restaurants.filter(r =>
      r.city === city && r.is_open && !['Desserts', 'Street Food'].includes(r.cuisine),
    ).map(r => [r.id, r]))
    const eligible = dishes.filter(d => menus.has(d.restaurant_id) && d.veg_type === 'veg' &&
      d.price <= 500 && !d.allergens.includes('peanut'))
    assert.ok(eligible.length >= 3)
    for (const [index, metric] of ['price', 'eta'].entries()) {
      const values = new Map(eligible.map(d => [d.id,
        metric === 'price' ? d.price : eta(d, menus.get(d.restaurant_id), city)]))
      const best = [...values.values()].sort((a, b) => a - b).slice(0, 3)
      for (const pair of requests) {
        await t.test(city + ' / ' + pair[index], async () => {
          const token = await fresh(base, { city, allergens: ['peanut'] })
          const turn = { message: pair[index], tools: [] }
          await chat(base, token, turn)
          assert.equal(turn.reply.kind, 'options', turn.reply.text)
          assert.deepEqual(turn.reply.options.map(o => values.get(o.id)), best)
          assert.equal(turn.cart.items.length, 0)
          assert.equal(turn.orders.length, 0)
          const pick = { message: 'option 1', tools: [] }
          await chat(base, token, pick)
          assert.equal(pick.reply.kind, 'preview', pick.reply.text)
          assert.equal(pick.cart.items[0].id, turn.reply.options[0].id)
          assert.equal(pick.orders.length, 0)
        })
      }
    }
  }
})
