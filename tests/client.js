import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'

export async function connect(base, token) {
  const client = new Client({ name: 'twiggy-check', version: '1.0.0' })
  await client.connect(
    new StreamableHTTPClientTransport(new URL('/mcp', base), {
      requestInit: { headers: { Authorization: 'Bearer ' + token } },
    }),
  )
  return client
}
export async function fresh(base, profile = {}) {
  const response = await fetch(base + '/api/eval/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 500, ...profile }),
  })
  assert.equal(response.status, 200)
  const { token } = await response.json()
  assert.ok(token)
  return token
}
export async function smoke(base) {
  const c = await connect(base, await fresh(base))
  try {
    const { tools } = await c.listTools()
    assert.equal(tools.length, 9)
    for (const tool of tools) assert.ok(tool.inputSchema.properties && tool.outputSchema.properties)
    const call = async (name, args = {}) => {
      const response = await c.callTool({ name, arguments: args })
      assert.ok(!response.isError, JSON.stringify(response.content))
      return response.structuredContent
    }
    const search = await call('search_restaurants', { query: 'dosa' })
    assert.ok(search.restaurants.some((r) => r.id === 'R001'))
    assert.ok((await call('get_menu', { restaurant_id: 'R001' })).dishes.some((d) => d.id === 'D0001'))
    const comparison = await call('compare_dishes', { dish_ids: ['D0001', 'D0005'] })
    assert.deepEqual(comparison.options.map((item) => item.extra_rupees), [57, 0])
    await call('add_to_cart', { dish_id: 'D0001' })
    assert.equal((await call('view_cart')).total, 343)
    const preview = await call('preview_order')
    const order = await call('place_order', { confirmation_id: preview.confirmation_id })
    assert.equal((await call('track_order', { order_id: order.order_id })).status, 'PLACED')
    assert.equal((await call('cancel_order', { order_id: order.order_id })).status, 'CANCELLED')
    console.log('SDK smoke test passed for all nine tools')
  } finally {
    await c.close()
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await smoke(process.argv[2] || 'http://127.0.0.1:3000')
