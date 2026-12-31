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
  await post('eval/token', { city: 'Pune', diet: 'veg', budget: 500, allergens: ['peanut'] })
).json()
async function say(message, locale = 'en-IN', natural = true) {
  const raw = await (await post('chat', { message, locale, natural }, token)).text()
  const answer = JSON.parse(raw.split('event: done\ndata: ')[1])
  console.log(answer.kind, answer.text.slice(0, 106), raw.split('event: tool').length - 1)
  return answer
}

for (const [i, message] of [
  'Burger and pizza, no issues. Just burger and pizza, order that. Anyone. I have no issues from any restaurant.',
  'Pizza, no restrictions, no portions, one single pizza.',
  'तो मुझे लगता है मुझे ऑर्डर करना चाहिए एक बर्गर एंड अ पिज़्ज़ा। आई डोंट केयर अबाउट कॉस्ट। आई थिंक बोथ वुड बी डन। आई नीड टू ऑर्डर दिस। सो एक बर्गर कर दो और एक पिज़्ज़ा कर दो।',
].entries()) {
  const a = await say(message, i === 2 ? 'hi-IN' : 'en-IN')
  assert.equal(a.kind, 'unavailable')
  assert.ok(a.missingFoods.includes('pizza'))
  assert.ok(a.options.length)
  assert.equal(a.cart.items.length, 0)
  for (const { dish } of a.options) {
    assert.equal(dish.veg_type, 'veg')
    assert.ok(dish.price <= 500 && !dish.allergens.includes('peanut'))
  }
}
const quote = await say('option 1', 'en-IN', false)
assert.equal(quote.kind, 'preview')
assert.equal(quote.orders.length, 0)
const done = await say('yes', 'en-IN', false)
assert.equal(done.kind, 'ordered')
assert.equal(done.orders[0].total, quote.cart.total)
console.log('Verified Pune recovery and explicit checkout')
