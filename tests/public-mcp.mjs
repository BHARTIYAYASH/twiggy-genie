import assert from 'node:assert/strict'
const base = process.env.TARGET_PUBLIC_URL || process.env.TARGET_URL
const service = new URL('/mcp', base)
const tokenResponse = await fetch(new URL('/api/eval/token', base), {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500 }),
})
assert.equal(tokenResponse.status, 200)
const { token } = await tokenResponse.json()
assert.ok(token)
let id = 0
async function rpc(method, params) {
  const notice = method.startsWith('notifications/')
  const response = await fetch(service, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + token,
      Accept: 'application/json, text/event-stream',
      'Content-Type': 'application/json',
      'MCP-Protocol-Version': '2025-11-25',
    },
    body: JSON.stringify({ jsonrpc: '2.0', method, params, ...(notice ? {} : { id: ++id }) }),
  })
  assert.equal(response.status, notice ? 202 : 200)
  if (notice) return
  const envelope = await response.json()
  assert.equal(envelope.id, id)
  assert.ok(!envelope.error)
  return envelope.result
}
try {
  const hello = await rpc('initialize', {
    clientInfo: { name: 'genie-release-check', version: '1' },
    protocolVersion: '2025-11-25',
    capabilities: {},
  })
  assert.ok(hello.capabilities.tools)
  await rpc('notifications/initialized', {})
  const { tools } = await rpc('tools/list', {})
  assert.equal(tools.length, 9)
  for (const t of tools) assert.ok(t.inputSchema.properties && t.outputSchema.properties)
  const call = async (name, args = {}, deny = false) => {
    const r = await rpc('tools/call', { name, arguments: args })
    assert.equal(!!r.isError, deny, name)
    return r.structuredContent
  }
  for (const [sort_by, field] of [['price', 'min_price'], ['eta', 'eta_minutes']]) {
    const { restaurants } = await call('search_restaurants', { meal_only: true, sort_by })
    const values = restaurants.map(r => r[field])
    assert.ok(values.length > 1)
    assert.deepEqual(values, [...values].sort((a, b) => a - b))
  }
  const list = await call('search_restaurants', { query: 'dosa' })
  assert.ok(list.restaurants.some((r) => r.id === 'R001'))
  const menu = await call('get_menu', { restaurant_id: 'R001' })
  assert.ok(menu.dishes.some((d) => d.id === 'D0001'))
  await call('add_to_cart', { dish_id: 'D0002' }, true)
  const comparison = await call('compare_dishes', { dish_ids: ['D0001', 'D0005'] })
  assert.deepEqual(comparison.options.map((item) => item.extra_rupees), [57, 0])
  await call('add_to_cart', { dish_id: 'D0001' })
  assert.equal((await call('view_cart')).total, 343)
  await call('place_order', { confirmation_id: 'absent' }, true)
  const uri = 'twiggy://cart/summary'
  const { contents } = await rpc('resources/read', { uri })
  assert.equal(JSON.parse(contents[0].text).total, 343)
  assert.doesNotMatch(contents[0].text, /address|confirmation_id/)
  const { revision } = await call('view_cart')
  const { confirmation_id } = await call('preview_order', { expected_revision: revision })
  await call('preview_order', { expected_revision: revision - 1 }, true)
  console.log('PASS price and ETA ranking and stale preview rejection')
  const { order_id } = await call('place_order', { confirmation_id })
  assert.equal((await call('track_order', { order_id })).status, 'PLACED')
  assert.equal((await call('cancel_order', { order_id })).status, 'CANCELLED')
  await call('place_order', { confirmation_id }, true)
  console.log(
    'Nine public MCP tools passed. Veg user could not add chicken. ₹343 checked, approved, tracked and cancelled. Missing and reused approvals blocked.',
  )

  const chat = await fetch(new URL('/api/chat', base), {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: 'order from Spice House 7, whatever they recommend' }),
  })
  assert.equal(chat.status, 200)
  const frames = (await chat.text()).split(/\r?\n\r?\n/)
  const done = frames.find((frame) => frame.startsWith('event: done'))
  assert.ok(done)
  const reply = JSON.parse(done.split('data: ')[1])
  assert.equal(reply.kind, 'unavailable')
  assert.equal(reply.cart.items.length, 0)
  assert.ok(reply.text.includes(reply.options[0].dish.name))
  assert.ok(frames.some((frame) => frame.startsWith('event: tool') && frame.includes('get_menu')))
  console.log('Missing restaurant produced a menu-verified alternative without a cart edit.')
} finally {
  const logout = await fetch(new URL('/api/logout', base), {
    method: 'POST', headers: { Authorization: 'Bearer ' + token },
  })
  assert.equal(logout.status, 200)
  const revoked = await fetch(new URL('/api/me', base), { headers: { Authorization: 'Bearer ' + token } })
  assert.equal(revoked.status, 401)
}
