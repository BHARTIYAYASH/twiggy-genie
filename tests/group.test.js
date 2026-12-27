import test from 'node:test'
import assert from 'node:assert/strict'
import { app } from '../src/server.js'
import { fresh } from './client.js'

async function setup(t) {
  let time = Date.now()
  const server = app({ path: ':memory:', now: () => time })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  t.after(() => server.close())
  const base = 'http://127.0.0.1:' + server.address().port
  const client = async (p) => {
    const token = await fresh(base, { budget: 3000, ...p })
    return async (route, body = {}) => {
      const res = await fetch(base + '/api/' + route, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      return res.json()
    }
  }
  const host = await client({ address: 'Do not share', allergens: ['peanut'] })
  const friend = await client({ diet: 'jain', allergens: ['gluten'] })
  await host('add_to_cart', { dish_id: 'D0001', max_total: 900 })
  return { host, friend, client, advance: () => (time += 900000) }
}
test('guest spending accumulates per cart across dishes, link changes and host edits', async (t) => {
  const { host, client } = await setup(t)
  const guest = await client({ budget: 350 })
  const other = await client({ budget: 350 })
  await host('add_to_cart', { operation: 'clear' })
  await host('add_to_cart', { dish_id: 'D0001' })
  let link = await host('group/create')
  const add = (who, dish_id = 'D0001') => who('group/add', { ...link, dish_id })
  assert.ok((await add(guest)).added)
  assert.equal((await add(guest)).code, 'RESTRICTED')
  link = await host('group/create')
  assert.equal((await add(guest, 'D0005')).code, 'RESTRICTED')
  assert.equal((await guest('group/menu', link)).dishes.length, 0)
  assert.ok((await add(other)).added)
  assert.equal((await host('view_cart')).total, 1029)
  await host('add_to_cart', { operation: 'set', dish_id: 'D0001', quantity: 2 })
  assert.equal((await add(guest)).code, 'RESTRICTED')
  assert.ok((await add(other)).added)
  await host('add_to_cart', { operation: 'clear' })
  await host('add_to_cart', { dish_id: 'D0001' })
  link = await host('group/create')
  assert.ok((await add(guest)).added)
})
test('cart-level user cap survives edits by any client until cleared', async (t) => {
  const { host } = await setup(t)
  assert.equal((await host('add_to_cart', { dish_id: 'D0001', quantity: 2 })).code, 'BUDGET')
  await host('add_to_cart', { operation: 'clear' })
  assert.equal((await host('add_to_cart', { dish_id: 'D0001', quantity: 3 })).total, 1029)
})
test('shared link permits constrained additions only, revoking earlier approval', async (t) => {
  const { host, friend } = await setup(t)
  const { invite } = await host('group/create')
  assert.ok(invite)
  const { confirmation_id } = await host('preview_order')
  const menu = await friend('group/menu', { invite })
  assert.ok(menu.dishes.length)
  assert.ok(
    menu.dishes.every(
      (d) => d.jain_friendly && !d.allergens.includes('peanut') && !d.allergens.includes('gluten'),
    ),
  )
  assert.equal(JSON.stringify(menu).includes('Do not share'), false)
  assert.equal((await friend('group/add', { invite, dish_id: 'D0001' })).code, 'RESTRICTED')
  const added = await friend('group/add', { invite, dish_id: menu.dishes[0].id })
  assert.deepEqual(added, { added: true })
  assert.equal((await host('place_order', { confirmation_id })).code, 'CONFIRMATION')
  assert.equal((await host('view_cart')).items.length, 2)
  assert.equal((await friend('view_cart')).total, 0)
  await host('group/revoke')
  assert.equal((await friend('group/menu', { invite })).code, 'INVITE')
})
test('links expire and cannot survive clearing or checkout', async (t) => {
  const { host, friend, advance } = await setup(t)
  const first = await host('group/create')
  advance()
  assert.equal((await friend('group/menu', { invite: first.invite })).code, 'INVITE')
  const second = await host('group/create')
  const { confirmation_id } = await host('preview_order')
  assert.equal((await host('place_order', { confirmation_id })).status, 'PLACED')
  assert.equal((await friend('group/menu', { invite: second.invite })).code, 'INVITE')
})
