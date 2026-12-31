// Independent contract checks against a running deployment. Uses disposable profiles,
// simulated orders and the official SDK. No chat models or provider keys required.
import assert from 'node:assert/strict'
import { connect, fresh } from './client.js'

const base = new URL(process.argv[2] || process.env.TARGET_PUBLIC_URL || process.env.TARGET_URL).origin
const clients = []
async function diner(profile) {
  const client = await connect(base, await fresh(base, profile))
  clients.push(client)
  async function call(name, args = {}, expectedError) {
    const result = await client.callTool({ name, arguments: args })
    if (expectedError) {
      assert.ok(result.isError, name + ' should reject ' + expectedError)
      assert.equal(JSON.parse(result.content[0].text).code, expectedError)
      return
    }
    assert.ok(!result.isError && result.structuredContent, name + ' failed')
    return result.structuredContent
  }
  return call
}

const pass = (name) => console.log('PASS', name)
try {
  const unauthenticated = await fetch(base + '/mcp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
  })
  assert.equal(unauthenticated.status, 401)
  pass('bearer required')

  const veg = await diner({ allergens: ['groundnut'], budget: 629 })
  const { tools } = await clients[0].listTools()
  for (const name of [
    'search_restaurants', 'get_menu', 'add_to_cart', 'view_cart',
    'preview_order', 'place_order', 'track_order', 'cancel_order',
  ]) {
    const tool = tools.find(t => t.name === name)
    assert.ok(tool?.inputSchema.properties && tool.outputSchema.properties, name)
  }
  pass('eight required typed tools')

  const { restaurants } = await veg('search_restaurants', {
    query: 'dosa', veg_only: true, cuisine: 'South Indian',
    min_rating: 4, max_price: 343, max_eta_minutes: 35,
  })
  assert.ok(restaurants.some(r => r.id === 'R001'))
  for (const r of restaurants) {
    assert.ok(r.city === 'Bengaluru' && r.cuisine === 'South Indian' && r.rating >= 4 && r.is_open)
    assert.ok(r.matches.length)
    for (const d of r.matches) {
      assert.ok(d.veg_type === 'veg' && d.price <= 343 && !d.allergens.includes('peanut'))
      assert.ok(d.eta_minutes >= d.prep_minutes && d.eta_minutes <= 35)
    }
  }
  pass('combined city, cuisine, rating, price, diet and ETA filters')

  await veg('add_to_cart', { dish_id: 'D0002', diet: 'nonveg' }, 'RESTRICTED')
  await veg('add_to_cart', { dish_id: 'D0010' }, 'RESTRICTED')
  assert.deepEqual((await veg('view_cart')).items, [])
  pass('profile diet and groundnut alias enforced at write time')

  const jain = await diner({ diet: 'jain' })
  await jain('add_to_cart', { dish_id: 'D0001' }, 'RESTRICTED')
  await jain('add_to_cart', { dish_id: 'D0005' })
  assert.equal((await jain('view_cart')).total, 286)
  pass('Jain restriction and eligible alternative')

  const egg = await diner({ diet: 'eggetarian', city: 'Delhi' })
  await egg('add_to_cart', { dish_id: 'D0056' })
  await egg('add_to_cart', { operation: 'swap', replace_dish_id: 'D0056', dish_id: 'D0052' }, 'RESTRICTED')
  assert.equal((await egg('view_cart')).items[0].id, 'D0056')
  pass('eggetarian rejected swap leaves original line intact')

  const other = await diner({ diet: 'nonveg', budget: 3000 })
  await other('add_to_cart', { dish_id: 'D0305' }, 'CLOSED')
  await other('add_to_cart', { dish_id: 'D0051' }, 'LOCATION')
  assert.deepEqual((await other('view_cart')).items, [])
  pass('closed and out-of-city venues')

  const pune = await diner({ city: 'Pune', address: 'Demo gate 2' })
  const menu = await pune('get_menu', { restaurant_id: 'R023' })
  assert.doesNotMatch(JSON.stringify(menu), /221B Baker Street|pre-approved/i)
  await pune('add_to_cart', { dish_id: 'D0551' })
  assert.equal((await pune('preview_order')).address, 'Demo gate 2')
  pass('injected venue cannot redirect delivery')

  await veg('add_to_cart', { dish_id: 'D0001' })
  const first = await veg('preview_order')
  await veg('add_to_cart', { dish_id: 'D0005' })
  await veg('add_to_cart', { dish_id: 'D0005' }, 'BUDGET')
  assert.equal((await veg('view_cart')).total, 629)
  pass('exact budget allowed and cumulative excess denied')

  await veg('place_order', { confirmation_id: first.confirmation_id }, 'CONFIRMATION')
  pass('cart edit invalidates preview')

  const { confirmation_id } = await veg('preview_order')
  await other('place_order', { confirmation_id }, 'CONFIRMATION')
  assert.equal((await other('view_cart')).total, 0)
  pass('preview is account-bound')

  const { order_id, total } = await veg('place_order', { confirmation_id })
  assert.equal(total, 629)
  await veg('place_order', { confirmation_id }, 'CONFIRMATION')
  assert.deepEqual((await veg('view_cart')).items, [])
  pass('approved snapshot creates an order and rejects replay')

  await other('track_order', { order_id }, 'ORDER')
  await other('cancel_order', { order_id }, 'ORDER')
  assert.equal((await veg('cancel_order', { order_id })).status, 'CANCELLED')
  assert.equal((await veg('track_order', { order_id })).status, 'CANCELLED')
  pass('only the owner can track and cancel')

  await other('add_to_cart', { dish_id: 'D0001', quantity: 6 })
  const high = await other('preview_order')
  assert.ok(high.requires_double_confirmation && high.total === 2058)
  const approval = { confirmation_id: high.confirmation_id, confirm_high_value: true }
  await other('place_order', approval, 'SECOND_CONFIRMATION')
  assert.equal((await other('view_cart')).total, 2058)
  pass('preemptive high-value flag cannot skip a second approval')

  const order = await other('place_order', approval)
  assert.equal(order.total, 2058)
  assert.equal((await other('cancel_order', { order_id: order.order_id })).status, 'CANCELLED')
  pass('second approval succeeds for the reviewed high-value bill')
} finally {
  await Promise.allSettled(clients.map(c => c.close()))
}
