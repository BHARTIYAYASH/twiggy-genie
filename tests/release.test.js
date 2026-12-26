import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { app } from '../src/server.js'
import { connect, fresh } from './client.js'

async function fixture(t, options = {}) {
  const server = app({ path: ':memory:', ...options }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const base = 'http://127.0.0.1:' + server.address().port
  const token = await fresh(base, { budget: 1400, allergens: ['peanut'] })
  const http = (path, body, key = token) =>
    fetch(base + path, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  return { base, token, http }
}
const bundle = {
  operation: 'bundle',
  expected_revision: 0,
  lines: [
    { dish_id: 'D0001', quantity: 1 },
    { dish_id: 'D0003', quantity: 1 },
  ],
}
test('atomic MCP bundles validate all dishes and spend before committing a single revision', async (t) => {
  const { base, token } = await fixture(t)
  const c = await connect(base, token)
  t.after(() => c.close())
  const call = (name, args = {}) => c.callTool({ name, arguments: args })
  const bad = [
    { ...bundle, max_total: 685 },
    { ...bundle, exclude_allergens: ['tree nut'] },
    { ...bundle, lines: [...bundle.lines, { dish_id: 'D0002', quantity: 1 }] },
    { ...bundle, lines: [...bundle.lines, { dish_id: 'D0010', quantity: 1 }] },
    { ...bundle, lines: [...bundle.lines, { dish_id: 'D0027', quantity: 1 }] },
    { ...bundle, lines: [bundle.lines[0], bundle.lines[0]] },
    { ...bundle, lines: [] },
    { ...bundle, expected_revision: undefined },
  ]
  for (const args of bad) assert.equal((await call('add_to_cart', args)).isError, true)
  assert.equal((await call('view_cart')).structuredContent.revision, 0)
  const first = await call('add_to_cart', { ...bundle, max_total: 686 })
  assert.equal(first.structuredContent?.total, 686)
  assert.equal(first.structuredContent?.revision, 1)
  assert.equal((await call('add_to_cart', bundle)).isError, true)
  assert.equal((await call('view_cart')).structuredContent.items.length, 2)
})
test('discovery returns open, eligible restaurants without raw descriptions and honors chat exclusions', async (t) => {
  const { http } = await fixture(t)
  await http('/api/add_to_cart', { dish_id: 'D0001', exclude_allergens: ['dairy'] })
  const r = await http('/api/discover')
  assert.equal(r.status, 200)
  const { restaurants } = await r.json()
  assert.ok(restaurants.length)
  for (const venue of restaurants) {
    assert.equal(venue.city, 'Bengaluru')
    assert.ok(venue.is_open && !('description' in venue))
    assert.ok(
      venue.dishes.length &&
        venue.dishes.every(
          (d) =>
            d.veg_type === 'veg' && !d.allergens.includes('peanut') && !d.allergens.includes('dairy'),
        ),
    )
  }
})
test('only the operations secret can read aggregate metrics and logs never retain user inputs', async (t) => {
  const ops = 'ops-'.padEnd(48, 'z')
  const { http, token } = await fixture(t, { opsToken: ops })
  const view = await http('/api/view_cart', {})
  assert.match(view.headers.get('x-request-id') || '', /^[a-f0-9-]{36}$/)
  const blocked = await http('/api/add_to_cart', { dish_id: 'D0002' })
  assert.equal(blocked.status, 400)
  assert.equal((await http('/api/ops')).status, 403)
  const metrics = await (await http('/api/ops', undefined, ops)).json()
  assert.equal(metrics.tools.view_cart.ok, 1)
  assert.equal(metrics.tools.add_to_cart.blocked, 1)
  for (const privateText of [ops, token, 'peanut', 'Bengaluru', 'D0002', 'address'])
    assert.ok(!JSON.stringify(metrics).includes(privateText))
})
test('SSE fanout limits are enforced per user and a closed connection frees capacity', async (t) => {
  const { http } = await fixture(t, { maxStreams: 1 })
  const stream = await http('/api/events')
  try {
    assert.equal((await http('/api/events')).status, 429)
  } finally {
    await stream.body.cancel()
  }
  await new Promise((r) => setTimeout(r, 80))
  const next = await http('/api/events')
  assert.equal(next.status, 200)
  await next.body.cancel()
})
