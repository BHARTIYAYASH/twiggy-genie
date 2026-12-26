import assert from 'node:assert/strict'
const base = process.env.TARGET_PUBLIC_URL || process.env.TARGET_URL
async function client() {
  const user = await fetch(new URL('/api/eval/token', base), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ city: 'Bengaluru', diet: 'veg', budget: 1500, allergens: [] }),
  })
  const { token } = await user.json()
  return async (path, body) => {
    const r = await fetch(new URL('/api/' + path, base), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify(body),
    })
    const answer =
      path === 'chat' ? JSON.parse((await r.text()).trim().split('\ndata: ').at(-1)) : await r.json()
    return answer
  }
}
const host = await client(),
  guest = await client()
const preview = await host('chat', { message: 'order a vegetarian dosa from Chaat Hub 1, no peanuts' })
assert.equal(preview.kind, 'preview')
assert.deepEqual(preview.cart.request_allergens, ['peanut'])
const { invite } = await host('group/create', {})
const menu = await guest('group/menu', { invite })
assert.ok(
  !('address' in menu) &&
    menu.dishes.length > 0 &&
    menu.dishes.every((d) => !d.allergens.includes('peanut')),
)
assert.equal((await guest('group/add', { invite, dish_id: 'D0010' })).code, 'RESTRICTED')
const allowed = menu.dishes.find((d) => d.max_quantity >= 2)
const add = await guest('group/add', { invite, dish_id: allowed.id, quantity: 2 })
assert.equal(add.remaining_budget, menu.remaining_budget - 2 * allowed.price)
const refused = await host('chat', { message: 'yes' })
assert.equal(refused.orders.length, 0)
assert.notEqual(refused.kind, 'ordered')
console.log(
  'No-peanut chat constraint held on shared menu and direct guest addition. Two allowed portions updated budget and invalidated approval.',
)
