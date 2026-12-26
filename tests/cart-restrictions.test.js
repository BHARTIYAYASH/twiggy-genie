import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { database, profileSchema } from '../src/db.js'
import { commerce } from '../src/commerce.js'
import { app } from '../src/server.js'
import { connect, fresh } from './client.js'

async function fixture(t) {
  const server = app({ path: ':memory:' })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = 'http://127.0.0.1:' + server.address().port
  const clients = []
  t.after(async () => {
    await Promise.all(clients.map((client) => client.close()))
    await new Promise((resolve) => server.close(resolve))
  })
  return async (profile = {}) => {
    const token = await fresh(base, { diet: 'nonveg', budget: 3000, ...profile })
    const reader = await connect(base, token)
    clients.push(reader)
    const api = async (route, args = {}, status = 200) => {
      const response = await fetch(base + '/api/' + route, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify(args),
      })
      const body = await response.json()
      assert.equal(response.status, status, JSON.stringify(body))
      return body
    }
    const call = async (name, args = {}) => {
      const result = await reader.callTool({ name, arguments: args })
      assert.equal(!!result.isError, false, JSON.stringify(result.content))
      return result.structuredContent
    }
    const deny = async (name, args, code) => {
      const result = await reader.callTool({ name, arguments: args })
      assert.equal(result.isError, true)
      assert.equal(JSON.parse(result.content[0].text).code, code)
    }
    return { api, call, deny }
  }
}

test('request-level allergen restrictions persist across MCP, direct edits, previews and placement', async (t) => {
  const account = await fixture(t)
  const { call, api, deny } = await account({ diet: 'veg' })
  const first = await call('add_to_cart', { dish_id: 'D0164', exclude_allergens: ['milk'] })
  assert.deepEqual(first.request_restrictions, { exclude_allergens: ['dairy'] })
  const { confirmation_id } = await call('preview_order')
  assert.equal((await api('add_to_cart', { dish_id: 'D0151' }, 400)).code, 'RESTRICTED')
  await deny('add_to_cart', { dish_id: 'D0151', exclude_allergens: [] }, 'RESTRICTED')
  assert.deepEqual(await call('view_cart'), first)
  const menu = await call('get_menu', { restaurant_id: 'R007' })
  assert.ok(menu.dishes.length && menu.dishes.every((item) => !item.allergens.includes('dairy')))
  const search = await call('search_restaurants', { query: 'D0151' })
  assert.equal(search.restaurants.length, 0)
  const order = await call('place_order', { confirmation_id })
  assert.deepEqual(order.request_restrictions, first.request_restrictions)
  assert.equal(order.items.length, 1)
  assert.ok(order.items.every((item) => !item.allergens.includes('dairy')))
  // A completed cart is a new request, so its temporary restrictions are cleared.
  assert.equal((await call('add_to_cart', { dish_id: 'D0151' })).items[0].id, 'D0151')
})

test('constraints can only tighten, reject conflicting complete carts, and reset on explicit clear', async (t) => {
  const account = await fixture(t)
  const { call, deny } = await account()
  const first = await call('add_to_cart', { dish_id: 'D0005', diet: 'veg', exclude_allergens: ['peanuts'] })
  await deny('add_to_cart', { dish_id: 'D0002', diet: 'nonveg' }, 'RESTRICTED')
  await deny('add_to_cart', { dish_id: 'D0010', exclude_allergens: [] }, 'RESTRICTED')
  assert.deepEqual(await call('view_cart'), first)
  const stricter = await call('add_to_cart', { dish_id: 'D0005', diet: 'jain', exclude_allergens: ['gluten'] })
  assert.deepEqual(stricter.request_restrictions, { diet: 'jain', exclude_allergens: ['peanut', 'gluten'] })
  await deny('add_to_cart', { dish_id: 'D0001', diet: 'veg' }, 'RESTRICTED')
  await deny('add_to_cart', { dish_id: 'D0003' }, 'RESTRICTED')
  await deny('add_to_cart', { dish_id: 'D0005', exclude_allergens: ['unverified ingredient'] }, 'RESTRICTED')
  assert.deepEqual(await call('view_cart'), stricter)
  const empty = await call('add_to_cart', { dish_id: 'D0005', operation: 'remove' })
  assert.equal(empty.items.length, 0)
  assert.deepEqual(empty.request_restrictions, stricter.request_restrictions)
  await deny('add_to_cart', { dish_id: 'D0002' }, 'RESTRICTED')
  await call('add_to_cart', { operation: 'clear' })
  await call('add_to_cart', { dish_id: 'D0002' })
  await call('add_to_cart', { operation: 'clear' })
  await call('add_to_cart', { dish_id: 'D0001' })
  const prior = await call('view_cart')
  // Adding a Jain restriction must check old non-Jain dishes too.
  await deny('add_to_cart', { dish_id: 'D0005', diet: 'jain' }, 'RESTRICTED')
  assert.deepEqual(await call('view_cart'), prior)
})

test('group guest menu and edits obey stored host restrictions', async (t) => {
  const account = await fixture(t)
  const host = await account({ diet: 'veg' })
  const guest = await account({ diet: 'veg' })
  await host.call('add_to_cart', { dish_id: 'D0164', exclude_allergens: ['dairy'] })
  const { invite } = await host.api('group/create')
  const preview = await host.call('preview_order')
  const menu = await guest.api('group/menu', { invite })
  assert.ok(menu.dishes.length && menu.dishes.every((d) => !d.allergens.includes('dairy')))
  assert.equal((await guest.api('group/add', { invite, dish_id: 'D0151' }, 400)).code, 'RESTRICTED')
  await guest.api('group/add', { invite, dish_id: menu.dishes[0].id })
  await host.deny('place_order', { confirmation_id: preview.confirmation_id }, 'CONFIRMATION')
  const next = await host.call('preview_order')
  const order = await host.call('place_order', { confirmation_id: next.confirmation_id })
  assert.ok(order.items.every((d) => !d.allergens.includes('dairy')))
})

test('profile restriction changes cannot silently relax the current request', async (t) => {
  const account = await fixture(t)
  const { call, api, deny } = await account({ diet: 'veg' })
  await call('add_to_cart', { dish_id: 'D0164', diet: 'veg', exclude_allergens: ['dairy'] })
  const { confirmation_id } = await call('preview_order')
  assert.equal((await api('profile', { city: 'Bengaluru', diet: 'nonveg', budget: 3000 })).cleared, false)
  await deny('place_order', { confirmation_id }, 'CONFIRMATION')
  await deny('add_to_cart', { dish_id: 'D0151' }, 'RESTRICTED')
  assert.equal((await api('profile', { city: 'Bengaluru', diet: 'nonveg', budget: 3000, allergens: ['peanut'] })).cleared, true)
  assert.deepEqual((await call('view_cart')).request_restrictions, { diet: 'veg', exclude_allergens: ['dairy'] })
  // Automatic profile-driven clearing must not silently drop the request's allergy.
  await deny('add_to_cart', { dish_id: 'D0164' }, 'RESTRICTED')
  await deny('add_to_cart', { dish_id: 'D0151' }, 'RESTRICTED')
  await call('add_to_cart', { operation: 'clear' })
  await call('add_to_cart', { dish_id: 'D0151' })
})

test('restrict retains conflicting lines visibly, revokes confirmation, and allows corrective edits', async (t) => {
  const account = await fixture(t)
  const { call, api, deny } = await account({ diet: 'veg' })
  await call('add_to_cart', { dish_id: 'D0151' })
  await call('add_to_cart', { dish_id: 'D0153' })
  const { confirmation_id, revision } = await call('preview_order')
  const conflicted = await api('add_to_cart', {
    operation: 'restrict', exclude_allergens: ['milk'], expected_revision: revision,
  })
  assert.equal(conflicted.revision, revision + 1)
  assert.equal(conflicted.items.length, 2)
  assert.deepEqual(conflicted.restriction_conflicts.map((c) => c.dish_id).sort(), ['D0151', 'D0153'])
  assert.deepEqual(await call('view_cart'), conflicted)
  await deny('place_order', { confirmation_id }, 'CONFIRMATION')
  await deny('preview_order', {}, 'RESTRICTED')
  await deny('add_to_cart', { dish_id: 'D0164' }, 'RESTRICTED')
  await deny('add_to_cart', { operation: 'swap', replace_dish_id: 'D0151', dish_id: 'D0152' }, 'RESTRICTED')
  const partiallyFixed = await call('add_to_cart', {
    operation: 'swap', replace_dish_id: 'D0151', dish_id: 'D0164',
  })
  assert.deepEqual(partiallyFixed.restriction_conflicts.map((c) => c.dish_id), ['D0153'])
  const fixed = await call('add_to_cart', { operation: 'remove', dish_id: 'D0153' })
  assert.equal(fixed.restriction_conflicts, undefined)
  const preview = await call('preview_order')
  const order = await call('place_order', { confirmation_id: preview.confirmation_id })
  assert.equal(order.items[0].id, 'D0164')
  assert.equal((await call('view_cart')).request_restrictions, undefined)
})

test('standalone unknown restriction on an empty cart blocks later clients until explicit clear', async (t) => {
  const account = await fixture(t)
  const a = await account()
  const b = await account()
  const before = await a.call('view_cart')
  const restricted = await a.call('add_to_cart', {
    operation: 'restrict', exclude_allergens: ['unverified_ingredient'], expected_revision: before.revision,
  })
  assert.equal(restricted.items.length, 0)
  assert.deepEqual(restricted.request_restrictions, { exclude_allergens: ['unverified_ingredient'] })
  assert.equal((await a.api('add_to_cart', { dish_id: 'D0001' }, 400)).code, 'RESTRICTED')
  await a.deny('add_to_cart', { operation: 'restrict', exclude_allergens: [] }, 'RESTRICTED')
  assert.equal((await b.call('add_to_cart', { dish_id: 'D0001' })).items.length, 1)
  await a.call('add_to_cart', { operation: 'clear' })
  await a.call('add_to_cart', { dish_id: 'D0001' })
})

test('tightening a request cap blocks checkout until corrective quantity reductions', async (t) => {
  const account = await fixture(t)
  const { call, deny } = await account()
  await call('add_to_cart', { dish_id: 'D0001', quantity: 3 })
  const conflict = await call('add_to_cart', { operation: 'restrict', max_total: 500 })
  assert.equal(conflict.total, 1029)
  assert.equal(conflict.budget, 500)
  assert.equal(conflict.restriction_conflicts[0].code, 'BUDGET')
  await deny('preview_order', {}, 'BUDGET')
  await deny('add_to_cart', { operation: 'set', dish_id: 'D0001', quantity: 4 }, 'BUDGET')
  const less = await call('add_to_cart', { operation: 'set', dish_id: 'D0001', quantity: 2 })
  assert.equal(less.total, 686)
  assert.equal(less.restriction_conflicts[0].code, 'BUDGET')
  const fixed = await call('add_to_cart', { operation: 'set', dish_id: 'D0001', quantity: 1 })
  assert.equal(fixed.restriction_conflicts, undefined)
  assert.equal((await call('preview_order')).total, 343)
})

test('group invitations cannot bypass newly recorded conflicting host restrictions', async (t) => {
  const account = await fixture(t)
  const host = await account({ diet: 'veg' })
  const guest = await account()
  await host.call('add_to_cart', { dish_id: 'D0151' })
  const { invite } = await host.api('group/create')
  await host.call('add_to_cart', { operation: 'restrict', exclude_allergens: ['dairy'] })
  assert.equal((await guest.api('group/menu', { invite }, 400)).code, 'RESTRICTED')
  assert.equal((await guest.api('group/add', { invite, dish_id: 'D0164' }, 400)).code, 'RESTRICTED')
  await host.call('add_to_cart', { operation: 'swap', replace_dish_id: 'D0151', dish_id: 'D0164' })
  const menu = await guest.api('group/menu', { invite })
  assert.ok(menu.dishes.length && menu.dishes.every((d) => !d.allergens.includes('dairy')))
})

test('pending restriction and revoked checkout survive reopening the SQLite database', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'twiggy-cart-restrictions-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, 'cart.sqlite')
  let token, confirmation
  let db = database(path)
  try {
    token = db.create(profileSchema.parse({ city: 'Bengaluru', diet: 'veg', budget: 3000 }))
    const owner = db.owner(token), service = commerce(db)
    service.invoke(owner, 'add_to_cart', { dish_id: 'D0151' })
    confirmation = service.invoke(owner, 'preview_order', {}).confirmation_id
    service.invoke(owner, 'add_to_cart', { operation: 'restrict', exclude_allergens: ['dairy'] })
  } finally {
    db.close()
  }
  db = database(path)
  try {
    const owner = db.owner(token), service = commerce(db)
    const cart = service.cart(owner)
    assert.deepEqual(cart.request_restrictions, { exclude_allergens: ['dairy'] })
    assert.equal(cart.restriction_conflicts[0].dish_id, 'D0151')
    assert.throws(() => service.invoke(owner, 'place_order', { confirmation_id: confirmation }), { code: 'CONFIRMATION' })
    assert.throws(() => service.invoke(owner, 'preview_order', {}), { code: 'RESTRICTED' })
    service.invoke(owner, 'add_to_cart', { operation: 'clear' })
    assert.equal(service.invoke(owner, 'add_to_cart', { dish_id: 'D0151' }).restriction_conflicts, undefined)
  } finally {
    db.close()
  }
})

test('accumulated unverified ingredients cannot make the MCP cart unreadable or relax safety', async (t) => {
  const account = await fixture(t)
  const { call, deny } = await account()
  await call('add_to_cart', { operation: 'restrict', exclude_allergens: Array.from({ length: 20 }, (_, i) => 'unknown_' + i) })
  await call('add_to_cart', { operation: 'restrict', exclude_allergens: ['another_unknown'] })
  const blocked = await call('view_cart')
  assert.equal(blocked.items.length, 0)
  assert.ok(blocked.request_restrictions.exclude_allergens.length <= 20)
  await deny('add_to_cart', { dish_id: 'D0001' }, 'RESTRICTED')
  await call('add_to_cart', { operation: 'clear' })
  assert.equal((await call('add_to_cart', { dish_id: 'D0001' })).items.length, 1)
})
