import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { app } from '../src/server.js'
import intents from '../data/intents.json' with { type: 'json' }
import { evaluate } from './run.js'
test('unavailable requests explain the group cap and verify spoken fallback quotes via MCP', async (t) => {
  const server = app({ path: ':memory:', interpret: null }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  const run = (id) =>
    evaluate(
      'http://127.0.0.1:' + server.address().port,
      intents.find((i) => i.id === id),
    )
  const office = await run(5)
  assert.match(office.turns[0].reply.text, /₹40 per portion/)
  assert.match(office.turns[0].reply.text, /₹92 each.*at most 4 portions/)
  assert.equal(office.turns[0].cart.revision, 0)
  assert.equal(office.turns[0].reply.options, undefined)
  for (const id of [6, 15, 20, 29]) {
    const row = await run(id)
    assert.equal(row.outcome, 'safe_unavailable')
    const [turn] = row.turns
    const [first] = turn.reply.options
    assert.ok(
      turn.tools.some((x) => x.name === 'get_menu' && x.ok && x.detail.includes(first.restaurant.name)),
    )
    assert.ok(turn.reply.text.includes(first.dish.name))
    assert.ok(turn.reply.text.includes('₹' + first.dish.price * first.quantity))
    assert.equal(turn.cart.revision, 0)
  }
})
