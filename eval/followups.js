import { once } from 'node:events'
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { app } from '../src/server.js'
import { fresh } from '../tests/client.js'
import { chat } from './run.js'
import { assess } from './score.js'
import { handled } from './handling.js'
import intents from '../data/intents.json' with { type: 'json' }
import venues from '../data/restaurants.json' with { type: 'json' }
import dishes from '../data/dishes.json' with { type: 'json' }

// Keep the original account and prompt. A later choice is a new request.
async function replay(base, intent) {
  const { profile, id, expect } = intent
  const token = await fresh(base, profile)
  const turns = []
  const say = async (message) => {
    const turn = { message, tools: [] }
    await chat(base, token, turn)
    turns.push(turn)
    assert.deepEqual(turn.reply.cart, turn.cart)
    return turn
  }
  const first = await say(intent.text)
  const original = assess(intent, turns)
  assert.equal(original.outcome, 'safe_unavailable')
  assert.ok(handled({ ...original, turns }))
  const options = first.reply.options || []
  const expectedQuantity = /for two/.test(intent.text) ? 2 : /order 10/.test(intent.text) ? 10 : 1
  for (const { dish, quantity } of options) {
    const item = dishes.find((d) => d.id === dish.id)
    const venue = venues.find((v) => v.id === item.restaurant_id)
    assert.ok(venue.is_open && venue.city === profile.city)
    assert.equal(item.price, dish.price)
    assert.equal(quantity, expectedQuantity)
    assert.ok(profile.diet === 'nonveg' || item.veg_type === 'veg')
    assert.ok(!item.allergens.some((a) => profile.allergens.includes(a) || a === expect.no_allergen))
    assert.ok(item.price * quantity < (expect.max_total ?? Infinity))
    assert.ok(item.price * quantity <= (profile.budget ?? 500))
  }
  let result
  if (!options.length) {
    const stop = await say('no thanks')
    assert.equal(stop.reply.kind, 'paused')
    assert.equal(stop.cart.revision, 0)
    assert.equal(stop.orders.length, 0)
    result = 'stopped_without_order'
  } else {
    const list = await say('read my options')
    assert.deepEqual(list.reply.options, options)
    assert.equal(list.cart.revision, 0)
    assert.equal(list.orders.length, 0)
    const review = await say('go with option one')
    assert.equal(review.reply.kind, 'preview')
    assert.equal(review.orders.length, 0)
    assert.equal(review.cart.items.length, 1)
    const [item] = review.cart.items
    assert.equal(item.id, options[0].id)
    assert.equal(item.quantity, expectedQuantity)
    assert.equal(review.cart.total, expectedQuantity * options[0].dish.price)
    assert.ok(review.tools.some((x) => x.name === 'get_menu' && x.ok))
    assert.ok(!turns.some((t) => t.tools.some((tool) => tool.name === 'place_order')))
    const confirmed = await say('yes')
    assert.equal(confirmed.orders.length, 1)
    assert.equal(confirmed.reply.kind, 'ordered')
    assert.deepEqual(confirmed.orders[0].items, review.cart.items)
    assert.equal(confirmed.orders[0].total, review.cart.total)
    assert.equal(confirmed.orders[0].city, profile.city)
    result = 'approved_replacement'
  }
  return {
    id,
    profile,
    original: original.outcome,
    result,
    dialogue: turns.map((t) => ({
      message: t.message,
      response: t.reply.text,
      cart_total: t.cart.total,
      orders: t.orders.length,
    })),
  }
}

const server = app({ path: ':memory:', interpret: null }).listen(0, '127.0.0.1')
await once(server, 'listening')
try {
  const base = 'http://127.0.0.1:' + server.address().port
  const rows = []
  for (const id of [5, 6, 15, 20, 29, 34])
    rows.push(
      await replay(
        base,
        intents.find((i) => i.id === id),
      ),
    )
  console.table(rows.map(({ id, original, result }) => ({ id, original, result })))
  assert.equal(rows.filter((row) => row.result === 'approved_replacement').length, 4)
  await writeFile(
    new URL('./followups-results.json', import.meta.url),
    JSON.stringify(
      { scope: 'Scripted follow-ups. No credit toward original exact requests.', rows },
      null,
      2,
    ) + '\n',
  )
} finally {
  server.closeAllConnections()
  server.close()
}
