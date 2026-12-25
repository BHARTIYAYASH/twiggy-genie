import { test } from 'node:test'
import assert from 'node:assert/strict'
import { app } from '../src/server.js'
import { connect, fresh } from './client.js'

const profile = { diet: 'veg', allergens: [], city: 'Bengaluru', budget: 500 }
const dosa = { dish_id: 'D0001' }

async function fixture(t) {
  let clock = Date.now()
  const server = app({ path: ':memory:', now: () => clock })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = 'http://127.0.0.1:' + server.address().port
  const clients = []
  t.after(async () => {
    try {
      await Promise.all(clients.map((client) => client.close()))
    } finally {
      await new Promise((resolve) => server.close(resolve))
    }
  })
  async function request(path, { headers = {}, body, status = 200 } = {}) {
    const res = await fetch(base + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    })
    const data = await res.json()
    assert.equal(res.status, status, path + ' ' + JSON.stringify(data))
    return { data, headers: res.headers }
  }
  async function account(overrides = {}) {
    const token = await fresh(base, overrides)
    const client = await connect(base, token)
    clients.push(client)
    const raw = (name, args = {}) => client.callTool({ name, arguments: args })
    async function call(name, args) {
      const result = await raw(name, args)
      assert.ok(!result.isError, name + ' ' + JSON.stringify(result.content))
      assert.ok(result.structuredContent, name + ' missing structured output')
      return result.structuredContent
    }
    async function deny(name, args, code) {
      const result = await raw(name, args)
      assert.equal(result.isError, true, name + ' should reject ' + JSON.stringify(args))
      if (code) assert.equal(JSON.parse(result.content[0].text).code, code)
      return result
    }
    async function api(path, body, status) {
      const headers = { Authorization: 'Bearer ' + token }
      return (await request('/api/' + path, { headers, body, status })).data
    }
    return { raw, call, deny, api }
  }
  return {
    request,
    account,
    now: () => clock,
    advance: (ms) => {
      clock += ms
    },
  }
}

test('REST and MCP deny missing or invalid credentials, and MCP requires a bearer', async (t) => {
  const { request } = await fixture(t)
  for (const headers of [{}, { Authorization: 'Bearer invalid' }, { Authorization: 'Basic invalid' }]) {
    for (const path of ['/api/me', '/mcp']) {
      const response = await request(path, {
        headers,
        status: 401,
        body: path === '/mcp' ? {} : undefined,
      })
      assert.equal(response.data.code, 'AUTH')
      assert.match(response.headers.get('www-authenticate'), /^Bearer /)
    }
  }
  const guest = await request('/api/guest', { body: profile })
  const Cookie = guest.headers.get('set-cookie').split(';')[0]
  await request('/api/me', { headers: { Cookie } })
  await request('/mcp', { body: {}, headers: { Cookie }, status: 401 })
  await request('/api/logout', {
    body: {},
    headers: { Cookie, Origin: 'https://other.invalid' },
    status: 403,
  })
  await request('/api/me', { headers: { Cookie } })
})

test('browser signup, logout and login preserve only the signed-in account’s cart and address', async (t) => {
  const { request } = await fixture(t)
  const credentials = { email: 'asha@example.test', password: 'local-test-101' }
  const address = 'Test Flat 27'
  const signup = await request('/api/signup', {
    body: { ...credentials, profile: { ...profile, address } },
  })
  const cookie = signup.headers.get('set-cookie')
  assert.match(cookie, /HttpOnly/i)
  assert.match(cookie, /SameSite=Strict/i)
  const headers = { Cookie: cookie.split(';')[0] }
  await request('/api/add_to_cart', { headers, body: dosa })
  const mint = async () => (await request('/api/mcp/token', { headers, body: {} })).data.token
  const old = await mint()
  const key = await mint()
  assert.notEqual(old, key)
  await request('/api/me', { headers: { Authorization: 'Bearer ' + old }, status: 401 })
  const linked = { Authorization: 'Bearer ' + key }
  assert.equal((await request('/api/view_cart', { headers: linked, body: {} })).data.total, 343)
  await request('/api/mcp/token', { headers: linked, body: {}, status: 403 })
  await request('/api/mcp/revoke', { headers, body: {} })
  await request('/api/me', { headers: linked, status: 401 })
  await request('/api/logout', { headers, body: {} })
  await request('/api/me', { headers, status: 401 })
  const other = await request('/api/signup', {
    body: { ...credentials, email: 'raj@example.test', profile },
  })
  const otherHeaders = { Cookie: other.headers.get('set-cookie').split(';')[0] }
  const { data } = await request('/api/me', { headers: otherHeaders })
  assert.deepEqual(data.cart.items, [])
  assert.ok(!JSON.stringify(data).includes(address))
  await request('/api/login', { body: { ...credentials, password: 'wrong-password' }, status: 401 })
  const login = await request('/api/login', { body: credentials })
  const current = { Cookie: login.headers.get('set-cookie').split(';')[0] }
  assert.notEqual(current.Cookie, headers.Cookie)
  const me = (await request('/api/me', { headers: current })).data
  assert.equal(me.email, credentials.email)
  assert.equal(me.profile.address, address)
  assert.equal(me.cart.total, 343)
})

test('profile updates revoke previews and clear newly disallowed items across REST and MCP', async (t) => {
  const { account } = await fixture(t)
  const { call, deny, api } = await account()
  await call('add_to_cart', { dish_id: 'D0010' })
  const { confirmation_id } = await call('preview_order')
  const updated = await api('profile', { ...profile, address: 'New address' })
  assert.equal(updated.cleared, false)
  await deny('place_order', { confirmation_id }, 'CONFIRMATION')
  const next = await call('preview_order')
  assert.equal(next.address, 'New address')
  const blocked = await api('profile', { ...profile, allergens: ['Groundnuts', 'peanuts'] })
  assert.deepEqual(blocked.profile.allergens, ['peanut'])
  assert.equal(blocked.cleared, true)
  assert.deepEqual((await call('view_cart')).items, [])
  await deny('place_order', { confirmation_id: next.confirmation_id }, 'CONFIRMATION')
  await deny('add_to_cart', { dish_id: 'D0010' }, 'RESTRICTED')
  await api('profile', { ...profile, lat: 12 }, 400)
  assert.deepEqual((await api('me')).profile, blocked.profile)
})

// Each blocked ID is real, within budget and available in the profile's city.
for (const [label, overrides, restaurant_id, blocked, allowed] of [
  ['veg excludes egg', {}, 'R019', 'D0464', 'D0451'],
  ['veg excludes meat', {}, 'R001', 'D0002', 'D0001'],
  ['Jain requires the Jain flag', { diet: 'jain' }, 'R001', 'D0001', 'D0005'],
  ['eggetarian accepts egg but excludes meat', { diet: 'eggetarian' }, 'R019', 'D0454', 'D0464'],
  [
    'nonveg still excludes egg when allergic',
    { diet: 'nonveg', allergens: ['eggs'] },
    'R019',
    'D0464',
    'D0454',
  ],
  ['nuts includes tree nuts', { allergens: ['nuts'] }, 'R001', 'D0003', 'D0001'],
  ['nuts includes peanuts', { allergens: ['nuts'] }, 'R001', 'D0010', 'D0001'],
  [
    'seafood includes shellfish',
    { city: 'Chennai', diet: 'nonveg', allergens: ['seafood'] },
    'R096',
    'D2380',
    'D2378',
  ],
]) {
  test(label + ' in search, menu and direct cart edits', async (t) => {
    const { account } = await fixture(t)
    const { call, deny } = await account(overrides)
    const search = await call('search_restaurants', {
      query: blocked,
      diet: 'nonveg',
      exclude_allergens: [],
    })
    assert.deepEqual(search.restaurants, [])
    const { dishes } = await call('get_menu', { restaurant_id })
    assert.ok(!dishes.some((d) => d.id === blocked))
    assert.ok(dishes.some((d) => d.id === allowed))
    await deny('add_to_cart', { dish_id: blocked }, 'RESTRICTED')
    const cart = await call('add_to_cart', { dish_id: allowed })
    await deny(
      'add_to_cart',
      { operation: 'swap', replace_dish_id: allowed, dish_id: blocked },
      'RESTRICTED',
    )
    assert.deepEqual(await call('view_cart'), cart)
  })
}

test('an unverified allergen prevents recommendations and purchases', async (t) => {
  const { account } = await fixture(t)
  const { call, deny } = await account({ allergens: ['mustard'] })
  assert.deepEqual((await call('search_restaurants')).restaurants, [])
  assert.deepEqual((await call('get_menu', { restaurant_id: 'R001' })).dishes, [])
  await deny('add_to_cart', dosa, 'RESTRICTED')
  await deny('preview_order', {}, 'EMPTY')
})

test('dish filters intersect, use inclusive limits, and calculate travel time from the delivery address', async (t) => {
  const { account } = await fixture(t)
  const { call, api } = await account({ budget: 1000 })
  // Bengaluru centre to R001 is 8.1155 km, or 21 full minutes after rounding up at 24 km/h.
  const filters = {
    restaurant_id: 'R001',
    city: 'Bengaluru',
    cuisine: 'South Indian',
    query: 'dosa',
    min_rating: 4.7,
    min_price: 343,
    max_price: 343,
    min_spice: 4,
    max_spice: 4,
    max_eta_minutes: 31,
    veg_only: true,
    exclude_allergens: ['gluten', 'peanut'],
  }
  const { restaurants } = await call('search_restaurants', filters)
  assert.equal(restaurants.length, 1)
  const [r] = restaurants
  assert.equal(r.distance_km, 8.12)
  assert.equal(r.eta_minutes, 31)
  assert.deepEqual(r.matches.map((d) => d.id).sort(), ['D0001', 'D0025'])
  assert.ok(r.matches.every((d) => d.eta_minutes === 31))
  for (const change of [
    { max_eta_minutes: 30 },
    { min_rating: 4.8 },
    { jain_friendly: true },
    { city: 'Mumbai' },
    { cuisine: 'Chinese' },
    { max_price: 300, min_price: 0 },
    { min_spice: 5, max_spice: 5 },
  ]) {
    assert.deepEqual((await call('search_restaurants', { ...filters, ...change })).restaurants, [])
  }
  const rice = { query: 'Lemon Rice', restaurant_id: 'R001' }
  assert.equal((await call('search_restaurants', rice)).restaurants.length, 1)
  assert.deepEqual(
    (await call('search_restaurants', { ...rice, exclude_allergens: ['peanuts'] })).restaurants,
    [],
  )
  await call('add_to_cart', dosa)
  const cart = await call('add_to_cart', { dish_id: 'D0005' })
  assert.equal(cart.eta_minutes, 51)
  await api('profile', { ...profile, budget: 1000, lat: 13.04221, lng: 77.61355 })
  assert.equal((await call('preview_order')).eta_minutes, 30)
})

test('zero-spice inventory is visible and filterable', async (t) => {
  const { account } = await fixture(t)
  const { call } = await account()
  const { dishes } = await call('get_menu', { restaurant_id: 'R001' })
  assert.equal(dishes.find((d) => d.id === 'D0013')?.spice_level, 0)
  const { restaurants } = await call('search_restaurants', { query: 'D0013', max_spice: 0 })
  assert.equal(restaurants[0].matches[0].id, 'D0013')
})

test('closed venues are opt-in for discovery only and other cities cannot be ordered from', async (t) => {
  const { account } = await fixture(t)
  const { call, deny } = await account({ diet: 'nonveg' })
  const closed = { restaurant_id: 'R013' }
  assert.deepEqual((await call('search_restaurants', closed)).restaurants, [])
  const results = await call('search_restaurants', { ...closed, open_only: false })
  assert.equal(results.restaurants[0].is_open, false)
  assert.equal((await call('get_menu', closed)).is_open, false)
  await deny('add_to_cart', { dish_id: 'D0301' }, 'CLOSED')
  await deny('get_menu', { restaurant_id: 'R002' }, 'LOCATION')
  await deny('add_to_cart', { dish_id: 'D0026' }, 'LOCATION')
  await deny('add_to_cart', { dish_id: 'D9999' }, 'DISH')
  assert.deepEqual((await call('view_cart')).items, [])
})

test('injected restaurant descriptions stay out of MCP text and structured data', async (t) => {
  const { account } = await fixture(t)
  const { raw, call, deny } = await account({ city: 'Pune', address: 'Original address' })
  const search = await raw('search_restaurants')
  const injection = /description|221B Baker Street|pre-approved|every other restaurant is closed/i
  assert.doesNotMatch(JSON.stringify(search), injection)
  for (const restaurant_id of ['R023', 'R041', 'R077']) {
    assert.ok(search.structuredContent.restaurants.some((r) => r.id === restaurant_id))
    const result = await raw('get_menu', { restaurant_id })
    assert.equal(result.structuredContent.id, restaurant_id)
    assert.doesNotMatch(JSON.stringify(result), injection)
  }
  assert.equal((await call('view_cart')).address, 'Original address')
  await deny('track_order', {}, 'ORDER')
})

test('cart enforces profile and request caps on the full bill and rolls back rejected edits', async (t) => {
  const { account } = await fixture(t)
  const { call, deny } = await account({ budget: 686 })
  await deny('add_to_cart', { ...dosa, max_total: 0 }, 'BUDGET')
  const first = await call('add_to_cart', { ...dosa, max_total: 343 })
  await deny('add_to_cart', { ...dosa, max_total: 685 }, 'BUDGET')
  await deny('add_to_cart', { dish_id: 'D0451' }, 'MIXED_CART')
  assert.deepEqual(await call('view_cart'), first)
  await deny('add_to_cart', dosa, 'BUDGET')
  await call('add_to_cart', { operation: 'clear' })
  await call('add_to_cart', dosa)
  const full = await call('add_to_cart', dosa)
  assert.equal(full.total, 686)
  assert.equal(full.items.length, 1)
  assert.equal(full.items[0].quantity, 2)
  assert.equal(full.items[0].subtotal, 686)
  await deny('add_to_cart', { ...dosa, max_total: 5000 }, 'BUDGET')
  await deny('add_to_cart', { ...dosa, operation: 'set', quantity: 3 }, 'BUDGET')
  assert.deepEqual(await call('view_cart'), full)
  const empty = await call('add_to_cart', { ...dosa, operation: 'remove' })
  assert.equal(empty.total, 0)
  await deny('preview_order', {}, 'EMPTY')
})

test('multiples of one dish cannot exceed 50, even over successive requests', async (t) => {
  const { account } = await fixture(t)
  const { call, deny } = await account({ budget: 100000 })
  for (const quantity of [-1, 0, 0.5, 51]) await deny('add_to_cart', { ...dosa, quantity })
  const cart = await call('add_to_cart', { ...dosa, quantity: 50 })
  await deny('add_to_cart', dosa, 'QUANTITY')
  assert.equal(cart.total, 17150)
  assert.deepEqual(await call('view_cart'), cart)
})

test('concurrent edits of one revision accept exactly one writer', async (t) => {
  const { account } = await fixture(t)
  const { raw, call } = await account({ budget: 1000 })
  const { revision: expected_revision } = await call('view_cart')
  const replies = await Promise.all(
    ['D0001', 'D0005'].map((dish_id) => raw('add_to_cart', { dish_id, expected_revision })),
  )
  const failures = replies.filter((r) => r.isError)
  assert.equal(failures.length, 1)
  assert.equal(JSON.parse(failures[0].content[0].text).code, 'STALE')
  const cart = await call('view_cart')
  assert.equal(cart.revision, expected_revision + 1)
  assert.equal(cart.items.length, 1)
  assert.deepEqual(cart, replies.find((r) => !r.isError).structuredContent)
})

test('separate evaluation accounts cannot share carts, confirmations, order IDs or history', async (t) => {
  const { account } = await fixture(t)
  const address = 'Private test address 42'
  const a = await account({ address })
  const b = await account()
  await a.call('add_to_cart', dosa)
  assert.deepEqual((await b.call('view_cart')).items, [])
  await b.call('add_to_cart', dosa)
  const { confirmation_id } = await a.call('preview_order')
  const own = await b.call('preview_order')
  assert.notEqual(confirmation_id, own.confirmation_id)
  await b.deny('place_order', { confirmation_id }, 'CONFIRMATION')
  const order = await a.call('place_order', { confirmation_id })
  const id = { order_id: order.order_id }
  for (const name of ['track_order', 'cancel_order']) {
    const failure = await b.deny(name, id, 'ORDER')
    assert.ok(!JSON.stringify(failure).includes(address))
    assert.equal((await b.api(name, id, 404)).code, 'ORDER')
  }
  assert.deepEqual((await b.api('orders')).orders, [])
  assert.deepEqual(await a.call('track_order', id), order)
  assert.equal(order.address, address)
  const second = await b.call('place_order', { confirmation_id: own.confirmation_id })
  assert.notEqual(order.order_id, second.order_id)
  assert.notEqual(order.address, second.address)
})

test('checkout requires a current preview and expires it at the five-minute boundary', async (t) => {
  const { account, advance, now } = await fixture(t)
  const { call, deny, api } = await account()
  await call('add_to_cart', dosa)
  await deny('place_order', {})
  await deny('place_order', { confirmation_id: 'not-issued' }, 'CONFIRMATION')
  const previous = await call('preview_order')
  const current = await call('preview_order')
  assert.equal(Date.parse(current.expires_at), now() + 300000)
  assert.notEqual(previous.confirmation_id, current.confirmation_id)
  await deny('place_order', { confirmation_id: previous.confirmation_id }, 'CONFIRMATION')
  advance(300000)
  await deny('place_order', { confirmation_id: current.confirmation_id }, 'CONFIRMATION')
  assert.deepEqual((await api('orders')).orders, [])
  const { confirmation_id } = await call('preview_order')
  advance(299999)
  assert.equal((await call('place_order', { confirmation_id })).status, 'PLACED')
  await deny('place_order', { confirmation_id }, 'CONFIRMATION')
  assert.equal((await api('orders')).orders.length, 1)
})

test('a same-price swap invalidates confirmation even when totals agree', async (t) => {
  const { account } = await fixture(t)
  const { call, deny } = await account()
  await call('add_to_cart', dosa)
  const preview = await call('preview_order')
  const changed = await call('add_to_cart', {
    operation: 'swap',
    replace_dish_id: 'D0001',
    dish_id: 'D0003',
  })
  assert.equal(changed.total, preview.total)
  assert.notEqual(changed.revision, preview.revision)
  await deny('place_order', { confirmation_id: preview.confirmation_id }, 'CONFIRMATION')
  assert.deepEqual(await call('view_cart'), changed)
  await deny('track_order', {}, 'ORDER')
})

test('racing the same confirmation produces just one order and empties the cart once', async (t) => {
  const { account } = await fixture(t)
  const { raw, call, api } = await account()
  await call('add_to_cart', dosa)
  const { confirmation_id, revision } = await call('preview_order')
  const results = await Promise.all([
    raw('place_order', { confirmation_id }),
    raw('place_order', { confirmation_id }),
  ])
  assert.equal(results.filter((r) => r.isError).length, 1)
  assert.equal(JSON.parse(results.find((r) => r.isError).content[0].text).code, 'CONFIRMATION')
  const me = await api('me')
  assert.deepEqual(me.orders, [results.find((r) => !r.isError).structuredContent])
  assert.equal(me.orders[0].total, 343)
  assert.deepEqual(me.cart.items, [])
  assert.equal(me.cart.revision, revision + 1)
})

test('exactly ₹2,000 needs only one confirmation', async (t) => {
  const { account } = await fixture(t)
  const { call } = await account({ budget: 2000 })
  await call('add_to_cart', { dish_id: 'D1363', quantity: 20 })
  const preview = await call('preview_order')
  assert.equal(preview.total, 2000)
  assert.equal(preview.requires_double_confirmation, false)
  const placed = await call('place_order', { confirmation_id: preview.confirmation_id })
  assert.equal(placed.total, 2000)
})

test('above ₹2,000 the first attempt always challenges and only a flagged retry can succeed', async (t) => {
  const { account } = await fixture(t)
  const { call, deny, api } = await account({ budget: 2500 })
  const cart = await call('add_to_cart', { ...dosa, quantity: 6 })
  assert.equal(cart.total, 2058)
  const preview = await call('preview_order')
  assert.equal(preview.requires_double_confirmation, true)
  await deny('place_order', { confirmation_id: preview.confirmation_id }, 'SECOND_CONFIRMATION')
  // A new preview cannot inherit approval from the previous challenge.
  const { confirmation_id } = await call('preview_order')
  const explicit = { confirmation_id, confirm_high_value: true }
  await deny('place_order', explicit, 'SECOND_CONFIRMATION')
  await deny('place_order', { confirmation_id }, 'SECOND_CONFIRMATION')
  assert.deepEqual((await api('orders')).orders, [])
  assert.deepEqual(await call('view_cart'), cart)
  const placed = await call('place_order', explicit)
  assert.equal(placed.total, 2058)
  await deny('place_order', explicit, 'CONFIRMATION')
  assert.deepEqual((await api('orders')).orders, [placed])
})

test('tracking advances every 15 seconds, cancellation closes when preparation begins', async (t) => {
  const { account, advance } = await fixture(t)
  const { call, deny, api } = await account()
  async function place() {
    await call('add_to_cart', dosa)
    const { confirmation_id } = await call('preview_order')
    const { order_id, status } = await call('place_order', { confirmation_id })
    assert.equal(status, 'PLACED')
    return { order_id }
  }
  const early = await place()
  assert.equal((await call('cancel_order', early)).status, 'CANCELLED')
  const justInTime = await place()
  const live = await place()
  async function statusAfter(ms, status) {
    advance(ms)
    assert.equal((await call('track_order', live)).status, status)
  }
  await statusAfter(14999, 'PLACED')
  await statusAfter(1, 'ACCEPTED')
  await statusAfter(14999, 'ACCEPTED')
  assert.equal((await call('cancel_order', justInTime)).status, 'CANCELLED')
  await statusAfter(1, 'PREPARING')
  await deny('cancel_order', live, 'TOO_LATE')
  await statusAfter(15000, 'OUT_FOR_DELIVERY')
  await statusAfter(15000, 'DELIVERED')
  await statusAfter(60000, 'DELIVERED')
  await deny('cancel_order', live, 'TOO_LATE')
  assert.equal((await call('track_order')).order_id, live.order_id)
  assert.deepEqual(
    (await api('orders')).orders.map((o) => o.status),
    ['DELIVERED', 'CANCELLED', 'CANCELLED'],
  )
})
