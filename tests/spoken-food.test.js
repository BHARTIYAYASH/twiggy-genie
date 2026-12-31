import { test } from 'node:test'
import assert from 'node:assert/strict'
import { database, profileSchema } from '../src/db.js'
import { commerce } from '../src/commerce.js'
import { tools } from '../src/protocol.js'
import { respond } from '../src/genie.js'
import { spokenFood } from '../src/spoken-food.js'

const requests = [
  [
    'Burger and pizza, no issues. Just burger and pizza, order that. Anyone. I have no issues from any restaurant.',
    ['burger', 'pizza'],
  ],
  ['Pizza, no restrictions, no portions, one single pizza.', ['pizza']],
  [
    'तो मुझे लगता है मुझे ऑर्डर करना चाहिए एक बर्गर एंड अ पिज़्ज़ा। आई डोंट केयर अबाउट कॉस्ट। आई थिंक बोथ वुड बी डन। आई नीड टू ऑर्डर दिस। सो एक बर्गर कर दो और एक पिज़्ज़ा कर दो।',
    ['burger', 'pizza'],
  ],
  ['Pizza and burger under 350 without dairy', ['pizza', 'burger']],
]
for (const [message, terms] of requests)
  test('searches missing dishes once each: ' + message.slice(0, 31), async (t) => {
    const db = database(':memory:')
    t.after(() => db.close())
    const p = profileSchema.parse({ city: 'Pune', budget: 500, diet: 'veg', allergens: ['peanut'] })
    const owner = db.owner(db.create(p)),
      service = commerce(db),
      calls = []
    const call = async (name, args = {}) => {
      calls.push({ name, args })
      return service.invoke(owner, name, tools[name].inputSchema.parse(args))
    }
    const query = spokenFood(message)
    assert.ok(query)
    const state = {}
    const response = await respond(query, state, p, call)
    assert.equal(response.kind, 'unavailable')
    assert.deepEqual(response.missingFoods, terms)
    assert.deepEqual(
      calls.filter((c) => c.name === 'search_restaurants' && c.args.query).map((c) => c.args.query),
      terms,
    )
    assert.equal(service.cart(owner).revision, 0)
    assert.ok(response.options?.length)
    assert.notEqual(response.options[0].restaurant.cuisine, 'Desserts')
    for (const { dish } of response.options) {
      assert.equal(dish.veg_type, 'veg')
      assert.ok(!dish.allergens.includes('peanut'))
      if (message.includes('dairy'))
        assert.ok(!dish.allergens.includes('dairy') && dish.price < 350)
    }
    assert.equal((await respond('option 1', state, p, call)).kind, 'preview')
    assert.equal(service.history(owner).length, 0)
  })
test('unknown restrictions and negative intent never become a permissive search', () => {
  for (const m of [
    'no pizza',
    'pizza without sesame',
    'burger नहीं',
    'remove that burger',
    'pizza and burger without nuts and sesame',
    'मुझे पिज्जा नहीं चाहिए',
  ])
    assert.equal(spokenFood(m), null, m)
})

test('a mixed request offers real matches and names only the missing food', async (t) => {
  const db = database(':memory:')
  t.after(() => db.close())
  const p = profileSchema.parse({ city: 'Pune', diet: 'veg', budget: 500, allergens: [] })
  const owner = db.owner(db.create(p)),
    service = commerce(db)
  const call = async (name, args = {}) =>
    service.invoke(owner, name, tools[name].inputSchema.parse(args))
  const response = await respond(spokenFood('One pizza and paneer, any restaurant'), {}, p, call)
  assert.deepEqual(response.missingFoods, ['pizza'])
  assert.ok(response.options.length)
  for (const { dish } of response.options) assert.match(dish.name, /paneer/i)
  assert.equal(service.cart(owner).revision, 0)
})
