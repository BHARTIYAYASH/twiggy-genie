import assert from 'node:assert/strict'
const base = process.env.TARGET_PUBLIC_URL || process.env.TARGET_URL
const health = await fetch(new URL('/health', base))
assert.equal(health.status, 200)
const { language } = await health.json()
const expected = language === 'gemini' ? /^gemini-/i : /^Qwen/i
const headers = { 'Content-Type': 'application/json' }
const r = await fetch(new URL('/api/eval/token', base), {
  method: 'POST',
  headers,
  body: JSON.stringify({ city: 'Bengaluru', diet: 'veg', budget: 500, allergens: ['peanut'] }),
})
assert.equal(r.status, 200)
const { token } = await r.json()
assert.ok(token)
const chat = async (message) => {
  const response = await fetch(new URL('/api/chat', base), {
    method: 'POST',
    headers: { ...headers, Authorization: 'Bearer ' + token },
    body: JSON.stringify({ message }),
  })
  assert.equal(response.status, 200)
  const events = (await response.text())
    .trim()
    .split(/\r?\n\r?\n/)
    .map((line) => JSON.parse(line.split('data: ')[1]))
  return { result: events.at(-1), model: events.find((e) => e.model) }
}
const { result, model } = await chat('I fancy a paper thin fermented rice crepe')
console.log(
  language,
  model,
  'result',
  result.kind,
  result.options?.map((o) => o.dish.name),
)
assert.equal(model?.status, 'interpreted')
assert.match(model.model, expected)
assert.equal(result.kind, 'options')
assert.equal(result.cart.total, 0)
assert.equal(result.orders.length, 0)
assert.ok(
  result.options.length > 0 &&
    result.options.every(
      (o) =>
        /dosa/i.test(o.dish.name) && !o.dish.allergens.includes('peanut') && o.dish.veg_type === 'veg',
    ),
)
const { result: preview } = await chat('Choose ' + result.options[0].dish.id)
assert.equal(preview.kind, 'preview')
assert.equal(preview.orders.length, 0)
assert.equal(preview.cart.items[0].id, result.options[0].dish.id)
assert.equal(preview.cart.total, result.options[0].dish.price)
assert.ok(preview.cart.total <= 500 && preview.cart.total > 0)
console.log('Selected dish at', preview.cart.total, 'INR, awaiting human confirmation')
