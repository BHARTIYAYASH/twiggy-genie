import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { app } from '../src/server.js'
import { fresh } from './client.js'
import { chat } from '../eval/run.js'

async function customer(t, profile = {}) {
  const server = app({ path: ':memory:', interpret: null }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  const base = 'http://127.0.0.1:' + server.address().port
  const token = await fresh(base, profile)
  return async (message, voice = true) => {
    const turn = { message, tools: [], voice }
    await chat(base, token, turn)
    return turn
  }
}

test('read back and compare alternatives without losing the two-person request', async (t) => {
  const say = await customer(t, { city: 'Delhi', diet: 'nonveg' })
  const first = await say('chicken biryani for two', false)
  const options = first.reply.options
  for (const message of ['what are my options?', 'which is cheapest?', 'which is fastest?', 'yes']) {
    const turn = await say(message, false)
    assert.equal(turn.reply.kind, 'options')
    assert.deepEqual(turn.reply.options, options)
    assert.equal(turn.cart.revision, 0)
    assert.deepEqual(turn.orders, [])
  }
  const selected = await say('go with option one.', false)
  assert.equal(selected.reply.kind, 'preview')
  assert.equal(selected.cart.items[0].quantity, 2)
  assert.equal(selected.cart.items[0].id, options[0].id)
})
test('voice approvals require exact amount, a distinct second phrase and a current quote', async (t) => {
  const say = await customer(t, { city: 'Hyderabad', budget: 4100 })
  const preview = await say('order 10 paneer biryanis for the office')
  const amount = preview.cart.total
  assert.ok(amount > 2000)
  for (const phrase of ['yes', 'confirm', 'yes place order for 1', 'yes confirm again for ' + amount]) {
    const retry = await say(phrase)
    assert.equal(retry.reply.kind, 'preview')
    assert.equal(retry.orders.length, 0)
    assert.equal(
      retry.tools.some((x) => x.name === 'place_order'),
      false,
    )
  }
  const first = 'Yes, place order for ₹' + amount.toLocaleString('en-IN') + '.'
  assert.equal((await say(first)).reply.kind, 'second')
  const replay = await say(first)
  assert.equal(replay.reply.kind, 'second')
  assert.equal(replay.orders.length, 0)
  const second = 'Yes confirm again for ' + amount + ' rupees'
  const placed = await say(second)
  assert.equal(placed.orders.length, 1)
  assert.equal(placed.orders[0].total, amount)
  assert.equal((await say(second)).orders.length, 1)
})
test('voice cannot reuse a previous total after an edit or cancel a placed order in passing', async (t) => {
  const say = await customer(t, { budget: 1500 })
  const one = await say('order a dosa')
  const two = await say('make it two')
  assert.equal(two.cart.total, one.cart.total * 2)
  const stale = await say('yes place order for ' + one.cart.total)
  assert.equal(stale.orders.length, 0)
  const placed = await say('yes place order for ' + two.cart.total)
  assert.equal(placed.orders.length, 1)
  assert.equal((await say('track my order')).reply.kind, 'tracking')
  assert.notEqual((await say('cancel my order')).orders[0].status, 'CANCELLED')
})
test('questions about price and timing preserve a quote without renewing or placing it', async (t) => {
  const say = await customer(t, { budget: 800 })
  const original = await say('order a dosa under 500')
  const { cart, reply } = original
  assert.equal(reply.kind, 'preview')
  for (const [question, answer] of [
    ['How much is left?', '₹' + (cart.budget - cart.total)],
    ['How long will it take?', cart.eta_minutes + ' min'],
    ['What is in my cart?', cart.items[0].name],
  ]) {
    const result = await say(question)
    assert.equal(result.reply.kind, 'preview')
    assert.ok(result.reply.text.includes(answer), result.reply.text)
    assert.equal(result.reply.expires_at, reply.expires_at)
    assert.deepEqual(
      result.tools.map((x) => x.name),
      ['view_cart'],
    )
    assert.equal(result.orders.length, 0)
  }
  assert.equal((await say('yes place order for ' + cart.total)).orders.length, 1)
})

test('mixed-script restrictions never disappear behind a recognizable dish name', async (t) => {
  const say = await customer(t)
  const turn = await say('order dosa मूंगफली नहीं')
  assert.equal(turn.reply.kind, 'clarify')
  assert.equal(turn.cart.revision, 0)
})
