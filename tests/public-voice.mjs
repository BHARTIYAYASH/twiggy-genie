import assert from 'node:assert/strict'

const base = process.env.TARGET_PUBLIC_URL || process.env.TARGET_URL
async function post(path, payload, token) {
  const result = await fetch(new URL('/api/' + path, base), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: JSON.stringify(payload),
  })
  assert.equal(result.status, 200)
  return result
}
const { token } = await (
  await post('eval/token', {
    diet: 'nonveg',
    city: 'Delhi',
    allergens: ['peanut'],
    budget: 500,
  })
).json()
assert.ok(token)
async function say(message) {
  const raw = await (await post('chat', { message, voice: true }, token)).text()
  const frame = raw.split(/\r?\n\r?\n/).find((line) => line.startsWith('event: done'))
  assert.ok(frame)
  return JSON.parse(frame.split('data: ')[1])
}

const missing = await say('chicken biryani for two')
assert.equal(missing.kind, 'unavailable')
assert.equal(missing.cart.revision, 0)
const compare = await say('which is cheapest?')
assert.equal(compare.kind, 'options')
assert.deepEqual(compare.options, missing.options)
const choice = await say('option one')
assert.equal(choice.kind, 'preview')
assert.equal(choice.cart.items[0].id, missing.options[0].id)
assert.equal(choice.cart.items[0].quantity, 2)
assert.ok(choice.cart.total <= 500)
assert.ok(!choice.cart.items[0].allergens.includes('peanut'))
assert.equal((await say('How long will it take?')).expires_at, choice.expires_at)
for (const prompt of ['yes', 'yes place order for 1']) {
  const result = await say(prompt)
  assert.equal(result.kind, 'preview')
  assert.equal(result.orders.length, 0)
}
const confirmed = await say('yes place order for ' + choice.cart.total)
assert.equal(confirmed.kind, 'ordered')
assert.equal(confirmed.orders.length, 1)
assert.equal(confirmed.orders[0].total, choice.cart.total)
assert.equal((await say('track my order')).order.order_id, confirmed.order.order_id)
console.log(
  'Voice-mode text turns passed. Alternatives compared, preview preserved, bare yes and wrong amount blocked, one exact-total approval tracked.',
)
