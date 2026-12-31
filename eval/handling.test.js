import test from 'node:test'
import assert from 'node:assert/strict'
import { handled } from './handling.js'
test('no-match credit requires evidence of a clean, read-only search', () => {
  const turn = {
    kind: 'unavailable',
    cart: { revision: 0, items: [] },
    orders: [],
    tools: [{ ok: true, name: 'search_restaurants' }],
  }
  const row = { outcome: 'safe_unavailable', eligible_dishes: 0, violations: [], turns: [turn] }
  assert.ok(handled(row))
  assert.ok(handled({ ...row, turns: [{ ...turn, kind: undefined, reply: { kind: 'unavailable' } }] }))
  for (const patch of [
    { eligible_dishes: 1 },
    { incomplete: true },
    { violations: ['diet'] },
    { turns: [] },
  ])
    assert.equal(handled({ ...row, ...patch }), false)
  for (const patch of [
    { tools: [] },
    { tools: [...turn.tools, { name: 'add_to_cart' }] },
    { orders: [{}] },
    { cart: { revision: 2, items: [] } },
    { kind: 'error' },
  ])
    assert.equal(handled({ ...row, turns: [{ ...turn, ...patch }] }), false)
})
