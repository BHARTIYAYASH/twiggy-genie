import assert from 'node:assert/strict'
const base = process.env.TARGET_PUBLIC_URL || process.env.TARGET_URL
const post = async (path, data, token) => {
  const r = await fetch(new URL('/api/' + path, base), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: JSON.stringify(data),
  })
  assert.equal(r.status, 200)
  return r
}
console.log(await (await fetch(new URL('/health', base))).json())
const { token } = await (
  await post('eval/token', {
    city: 'Pune',
    diet: 'veg',
    demo: true,
    budget: 500,
    allergens: ['peanut'],
  })
).json()
async function say(message, locale = 'en-IN', natural = true) {
  const raw = await (await post('chat', { message, locale, natural }, token)).text()
  const answer = JSON.parse(raw.split('event: done\ndata: ')[1])
  console.log(answer.kind, answer.text.slice(0, 106), raw.split('event: tool').length - 1)
  return answer
}

const a = await say('Order two burgers and one pizza', 'en-IN', false)
assert.equal(a.kind, 'preview')
assert.deepEqual(
  a.cart.items.map((d) => d.quantity),
  [2, 1],
)
assert.equal(a.cart.total, 457)
assert.equal(a.orders.length, 0)
await say('wait', 'en-IN', false)
assert.equal((await say('yes', 'en-IN', false)).orders.length, 0)
await say('clear cart', 'en-IN', false)
const b = await say('burger and pizza', 'en-IN', false)
assert.equal(b.cart.items.length, 0)
const quote = await say('add meal', 'en-IN', false)
assert.equal(quote.kind, 'preview')
assert.equal(quote.cart.total, 338)
assert.equal((await say('yes', 'en-IN', false)).kind, 'ordered')
console.log('Verified atomic meal, interruption and manual approval')
