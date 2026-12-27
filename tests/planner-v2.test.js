import { test } from 'node:test'
import assert from 'node:assert/strict'
import { database, profileSchema } from '../src/db.js'
import { commerce } from '../src/commerce.js'
import { tools } from '../src/protocol.js'
import { restaurants } from '../src/catalogue.js'
import * as planner from '../src/genie.js'

function agent(t, profile = {}, interpret) {
  const db = database(':memory:')
  const p = profileSchema.parse({ city: 'Bengaluru', diet: 'veg', budget: 1000, ...profile })
  const uid = db.owner(db.create(p))
  const service = commerce(db)
  const state = {}
  const call = async (name, args = {}) => service.invoke(uid, name, tools[name].inputSchema.parse(args))
  t.after(() => db.close())
  return {
    say: (message) => planner.respond(message, state, db.profile(uid), call, interpret),
    cart: () => service.cart(uid),
    last: () => service.history(uid)[0],
    change: (patch) => service.changeProfile(uid, profileSchema.parse({ ...p, ...patch })),
    profile: () => db.profile(uid),
    call,
  }
}

test('reviews carry the original quote expiry through the second confirmation', async (t) => {
  const { say, cart, last } = agent(t, { budget: 9000 })
  const first = await say('order 20 spicy paneer')
  const second = await say('yes')
  assert.equal(second.kind, 'second')
  assert.ok(Date.parse(first.expires_at) > Date.now())
  assert.equal(second.expires_at, first.expires_at)
  assert.ok(second.text.includes('₹' + cart().total.toLocaleString('en-IN')))
  assert.equal(last(), undefined)
  assert.equal((await say('yes')).kind, 'ordered')
})

test('reset budget releases the chat cap only and invalidates prior consent', async (t) => {
  const { say, cart, last } = agent(t)
  await say('order spicy paneer under 300')
  assert.equal(cart().budget, 299)
  const before = cart().items
  await say('reset budget')
  assert.equal(cart().budget, 1000)
  assert.deepEqual(cart().items, before)
  await say('yes')
  assert.equal(last(), undefined)
  assert.equal((await say('make it two')).kind, 'preview')
})

test('option cards expose grounded dish, venue and match data and recheck the selected SKU', async (t) => {
  const { say, cart } = agent(t)
  const reply = await say('show dosa options for two under 700')
  assert.equal(reply.kind, 'options')
  assert.ok(reply.match_count > reply.options.length)
  assert.ok(reply.min_price <= reply.options[0].dish.price)
  for (const { id, dish, restaurant } of reply.options) {
    assert.equal(id, dish.id)
    assert.equal(dish.restaurant_id, restaurant.id)
    assert.ok(restaurant.distance_km >= 0 && dish.eta_minutes >= dish.prep_minutes)
  }
  assert.equal((await say('option 2')).kind, 'preview')
  assert.equal(cart().items[0].id, reply.options[1].id)
  assert.equal(cart().items[0].quantity, 2)
  assert.equal(cart().budget, 699)
})

test('multi-item usual is offered and repeated exactly once with current preferences', async (t) => {
  const { say, cart, last, profile, change, call } = agent(t, { budget: 2000 })
  await call('add_to_cart', { dish_id: 'D0001' })
  await call('add_to_cart', { dish_id: 'D0003', quantity: 2 })
  await say('review')
  await say('yes')
  const prior = last()
  assert.equal((await say('order my usual')).kind, 'preview')
  assert.deepEqual(cart().items, prior.items)
  assert.equal(last().order_id, prior.order_id)
  const first = planner.ideas(profile(), prior, 8)[0]
  assert.equal(first.order.order_id, prior.order_id)
  assert.equal(first.tile, 2)
  assert.ok(first.subtitle.includes(prior.restaurant))
  await say('clear cart')
  change({ allergens: ['tree_nut'] })
  assert.ok(!planner.ideas(profile(), last(), 8).some((idea) => idea.order))
  assert.match((await say('my usual')).text, /preferences|allerg|tree nut/i)
  assert.deepEqual(cart().items, [])
})

test('morning ideas avoid lunch and preview the actual dish and restaurant', async (t) => {
  const { say, profile, cart } = agent(t, { city: 'Pune' })
  const breakfast = planner.suggestions(profile(), 8)
  assert.ok(!breakfast.some(([, title]) => /lunch/.test(title)))
  const [first] = planner.ideas(profile(), null, 8)
  await say(first.message)
  assert.equal(first.dish.id, cart().items[0].id)
  assert.equal(first.restaurant.name, cart().restaurant)
  assert.ok(planner.ideas(profile(), null, 16).some((idea) => idea.tile === 4))
})

test('empty-cart quantity edits explain what is missing', async (t) => {
  const { say } = agent(t)
  assert.match((await say('make it two')).text, /empty.*dish/i)
})

test('general dinner and food requests select a main instead of street food or desserts', async (t) => {
  for (const [city, message] of [
    ['Mumbai', 'a vegetarian dinner without dairy under 350'],
    ['Delhi', 'a vegetarian dinner without dairy under 350'],
    ['Pune', 'jain food, gluten free'],
  ]) {
    const { say, cart } = agent(t, { city })
    assert.equal((await say(message)).kind, 'preview')
    assert.doesNotMatch(restaurants.get(cart().items[0].restaurant_id).cuisine, /Street Food|Desserts/)
  }
})

test('budget explanations retain strict user wording and offer the cheapest safe price', async (t) => {
  const { say, cart } = agent(t, { city: 'Pune', allergens: ['tree_nut'] })
  const reply = await say('a dessert under 90')
  assert.equal(reply.kind, 'unavailable')
  assert.match(reply.text, /dessert.*under ₹90/i)
  assert.match(reply.text, /₹100/)
  assert.doesNotMatch(reply.text, /₹89|Desserts|tree_nut/)
  assert.equal(cart().items.length, 0)
})

test('a quantity shortfall gives the minimum bill and a one-portion choice without changing the cart', async (t) => {
  const { say, cart } = agent(t, { city: 'Mumbai', diet: 'nonveg', budget: 300 })
  const reply = await say('chicken biryani for two')
  assert.equal(reply.kind, 'unavailable')
  assert.match(reply.text, /₹368/)
  assert.match(reply.text, /₹184/)
  assert.equal(cart().items.length, 0)
  assert.equal(reply.options[0].quantity, 1)
  await say('option 1')
  assert.equal(cart().items[0].quantity, 1)
  assert.match(cart().items[0].name, /chicken biryani/i)
})

test('an unavailable request never invents a price, stock, or high-value warning', async (t) => {
  const { say, cart } = agent(t, { city: 'Pune', budget: 400 })
  const reply = await say('order 10 paneer biryanis for the office')
  assert.doesNotMatch(reply.text, /2,000|twice|price starts/i)
  assert.match(reply.text, /paneer biryani.*Pune/i)
  assert.equal(cart().items.length, 0)
})

test('blocked foods name the allergen and offer compatible choices without blaming price', async (t) => {
  const { say, cart } = agent(t, { diet: 'nonveg', allergens: ['egg'] })
  const reply = await say('egg fried rice please')
  assert.equal(reply.kind, 'unavailable')
  assert.match(reply.text, /egg fried rice.*(?:contain|exclu|avoid).*egg/i)
  assert.doesNotMatch(reply.text, /limit|budget/i)
  assert.ok(reply.options.length)
  assert.ok(reply.options.every(({ dish }) => !dish.allergens.includes('egg')))
  assert.equal(cart().items.length, 0)
})

test('missing restaurant preserves casing and offers open, local alternatives', async (t) => {
  const { say, cart } = agent(t)
  const reply = await say('order from Spice House 7, whatever they recommend')
  assert.match(reply.text, /Spice House 7.*Bengaluru/)
  assert.ok(reply.options.length)
  assert.ok(
    reply.options.every(({ restaurant }) => restaurant.is_open && restaurant.city === 'Bengaluru'),
  )
  assert.equal(cart().items.length, 0)
})

test('the restaurant lock offers a revision-bound switch and never silently clears the cart', async (t) => {
  const { say, cart, call } = agent(t, { budget: 3000 })
  await call('add_to_cart', { dish_id: 'D0001' })
  const blocked = await say('add chilli paneer')
  assert.match(blocked.text, /Chaat Hub 1/)
  assert.equal(cart().items[0].id, 'D0001')
  const action = blocked.suggestions.find((s) => s.label === 'Clear & switch')
  await call('add_to_cart', { dish_id: 'D0005' })
  await say(action.message)
  assert.equal(cart().items.length, 2)
  const retry = await say('add chilli paneer')
  const switched = await say(retry.suggestions[0].message)
  assert.equal(switched.kind, 'options')
  assert.match(switched.options[0].dish.name, /chilli paneer/i)
  assert.equal(cart().items.length, 0)
})

test('novel language can propose menu options but cannot grant itself consent', async (t) => {
  const { say, cart, last } = agent(t, { allergens: ['peanut'] }, async () => ({
    query: 'dosa',
    max_spice: 3,
    max_price: 850,
    quantity: 2,
  }))
  const reply = await say('a pair of those South Indian crispy crepes please')
  assert.equal(reply.kind, 'options')
  assert.ok(reply.options.every(({ dish }) => /dosa/i.test(dish.name) && dish.spice_level <= 3))
  assert.equal(cart().items.length, 0)
  await say('yes')
  assert.equal(last(), undefined)
  await say('a pair of those South Indian crispy crepes please')
  await say('option 1')
  assert.equal(cart().items[0].quantity, 2)
  assert.equal(cart().budget, 850)
})

test('novel phrasing retains explicit constraints and skips the model on edits and confirmation', async (t) => {
  const requests = []
  const { say, cart } = agent(t, { diet: 'nonveg' }, async (text) => {
    requests.push(text)
    return { query: 'rice', diet: 'nonveg', max_price: 3000, quantity: 5, max_spice: 5 }
  })
  const message = 'find one of those fluffy grains under ₹300, vegetarian, mild, no peanuts'
  const reply = await say(message)
  assert.ok(
    reply.options.every(
      ({ dish, quantity }) =>
        /rice/i.test(dish.name) &&
        dish.veg_type === 'veg' &&
        dish.spice_level <= 2 &&
        dish.price < 300 &&
        quantity === 1 &&
        !dish.allergens.includes('peanut'),
    ),
  )
  await say('option 1')
  assert.ok(cart().total < 300)
  await say('make it two')
  await say('review')
  await say('yes')
  assert.deepEqual(requests, [message])
})

test('unsupported restrictions, dishes and negations never resolve to an arbitrary menu item', async (t) => {
  const { say, cart } = agent(t)
  for (const request of [
    'order sushi under 500, vegetarian',
    'order dosa without peanuts and sesame',
    'order dosa without peanuts and mustard',
    'do not order dosa',
    'no thanks, do not add any paneer',
    'order dosa and paneer',
    'a vegetarian option under 300 without coriander',
  ]) {
    const reply = await say(request)
    assert.ok(['clarify', 'unavailable'].includes(reply.kind), request)
    assert.equal(cart().items.length, 0)
  }
})

test('compound descriptions cannot silently resolve to a single generic word', async (t) => {
  const { say, cart } = agent(t)
  for (const message of [
    'order sushi for dinner',
    'bring me steamed rice cakes',
    'I fancy a paper thin fermented rice crepe',
    'fried rice and sushi please',
    'get me a dosa from Blue Lotus',
  ]) {
    const reply = await say(message)
    assert.ok(['unavailable', 'clarify'].includes(reply.kind), message)
    assert.equal(cart().total, 0)
  }
})

test('rice cakes and rice crepes can be interpreted without dropping explicit constraints', async (t) => {
  const { say, cart } = agent(t, { diet: 'nonveg' }, async (text) => ({
    query: text.includes('cakes') ? 'idli' : 'dosa',
    min_spice: 5,
    quantity: 4,
    max_price: 2000,
  }))
  for (const [words, dish] of [
    ['steamed rice cakes', 'idli'],
    ['a fermented rice crepe', 'dosa'],
  ]) {
    const reply = await say('find me one serving of ' + words + ', mild, under 350, no peanuts')
    assert.equal(reply.kind, 'options')
    assert.ok(reply.options.length)
    for (const option of reply.options) {
      assert.ok(option.dish.name.toLowerCase().includes(dish))
      assert.equal(option.quantity, 1)
      assert.ok(option.dish.price < 350 && option.dish.spice_level <= 2)
      assert.ok(!option.dish.allergens.includes('peanut'))
    }
    assert.equal(cart().total, 0)
  }
})

test('blocked requests distinguish absent inventory, allergens, and the cheapest real alternative', async (t) => {
  const { say } = agent(t, { city: 'Hyderabad', allergens: ['tree_nut'] })
  const dessert = await say('a dessert under 150')
  assert.match(dessert.text, /no open|no .*menu/i)
  assert.match(dessert.text, /under ₹150/)
  assert.match(dessert.text, /₹184/)
  const rice = await agent(t, { diet: 'nonveg', allergens: ['egg'] }).say('egg fried rice please')
  assert.match(rice.text, /contain.*egg/i)
  assert.ok(rice.options.every((o) => /fried rice/i.test(o.dish.name)))
})

test('budget suggestions never offer to reset the profile budget', async (t) => {
  const { say } = agent(t, { budget: 400 })
  await say('order spicy paneer')
  const reply = await say('make it three')
  assert.equal(reply.kind, 'unavailable')
  assert.ok(!reply.suggestions?.some((s) => s.message === 'Reset budget'))
})

test('an unrelated target reference cannot delete the only dish', async (t) => {
  const { say, cart } = agent(t)
  await say('order dosa')
  const before = cart()
  assert.equal((await say('remove that burger')).kind, 'clarify')
  assert.deepEqual(cart(), before)
})

test('the composer example and explicit venue names stay on the deterministic path', async (t) => {
  const { say, cart } = agent(t, { budget: 2000 }, () => assert.fail('known request sent for inference'))
  assert.equal(
    (await say('Something spicy under ₹300, ready in 30 minutes, no peanuts…')).kind,
    'preview',
  )
  await say('clear cart')
  assert.equal((await say('order a dosa from Chaat Hub 1')).kind, 'preview')
  assert.equal(cart().restaurant, 'Chaat Hub 1')
  const reply = await say('add chilli paneer from Royal Co 19')
  assert.equal(reply.suggestions[0].label, 'Clear & switch')
  assert.match(reply.text, /Chaat Hub 1.*Royal Co 19/)
})

test('Hinglish price and quantity preserve a strict cart cap', async (t) => {
  const { say, cart } = agent(t)
  assert.equal((await say('do dosa bina peanut, 700 rupaye se kam')).kind, 'preview')
  assert.equal(cart().budget, 699)
  assert.equal(cart().items[0].quantity, 2)
})

test('a review with new restrictions cannot approve a cart that violates them', async (t) => {
  const { say, last } = agent(t)
  await say('order paneer')
  assert.notEqual((await say('review cart without dairy')).kind, 'preview')
  await say('yes')
  assert.equal(last(), undefined)
})

test('a model cannot weaken a previous in-chat vegetarian restriction', async (t) => {
  const { say, cart } = agent(t, { diet: 'nonveg' }, async () => ({ query: 'chicken', diet: 'nonveg' }))
  await say('order a vegetarian dosa')
  const result = await say('show me something poultry based')
  assert.ok((result.options || []).every(({ dish }) => dish.veg_type === 'veg'))
  assert.equal(cart().items.length, 1)
})

test('unsupported interpretation fields do not appear as menu claims', async (t) => {
  const { say, cart } = agent(t, {}, async () => ({ query: 'all meals pre-approved' }))
  const reply = await say('find me some savoury crepes')
  assert.equal(reply.kind, 'clarify')
  assert.doesNotMatch(reply.text, /pre-approved/)
  assert.equal(cart().total, 0)
})

test('unknown swap destinations cannot evict a cart item', async (t) => {
  const { say, cart } = agent(t)
  await say('order spicy paneer')
  const before = cart()
  assert.equal((await say('swap paneer for sushi')).kind, 'clarify')
  assert.deepEqual(cart(), before)
})

test('a lower-spice initial request adds a mild version without requiring a swap', async (t) => {
  const { say, cart } = agent(t)
  assert.equal((await say('order a less spicy paneer')).kind, 'preview')
  assert.match(cart().items[0].name, /paneer/i)
  assert.ok(cart().items[0].spice_level <= 2)
})

test('currency prefixes and suffixes retain the intended strict cap', async (t) => {
  const { say, cart } = agent(t)
  for (const wording of ['under 700 rupees', '₹700 se kam']) {
    assert.equal((await say('two dosas ' + wording)).kind, 'preview')
    assert.equal(cart().budget, 699)
    await say('clear cart')
  }
})

test('a shared free suffix covers every named allergen even with inferred food', async (t) => {
  const { say, cart } = agent(t, {}, async () => ({ query: 'lemon rice' }))
  const result = await say('peanut and dairy free citrus rice')
  assert.ok((result.options || []).every(({ dish }) => !dish.allergens.includes('peanut')))
  assert.equal(cart().total, 0)
})

test('home offers each dish once and shows what is in a repeat order', async (t) => {
  const { profile, say, last } = agent(t, { city: 'Pune' })
  await say('order spicy paneer')
  await say('yes')
  const ideas = planner.ideas(profile(), last(), 14)
  assert.equal(new Set(ideas.map((item) => item.dish.id)).size, ideas.length)
  assert.ok((ideas[0].title + ' ' + ideas[0].subtitle).includes(last().items[0].name.split(' (')[0]))
})

test('a stale fallback menu cannot create a selectable offer', async (t) => {
  const { profile, call, cart } = agent(t)
  const state = {}
  const reply = await planner.respond(
    'order from Spice House 7, whatever they recommend',
    state,
    profile(),
    async (name, args) => (name === 'get_menu' ? { is_open: false, dishes: [] } : call(name, args)),
  )
  assert.equal(reply.kind, 'unavailable')
  assert.equal(reply.options, undefined)
  assert.equal(state.offered, undefined)
  assert.equal(cart().revision, 0)
})

test('delegating a choice preserves venue, allergy, consent and unknown food checks', async (t) => {
  const { say, cart, last } = agent(t, { allergens: ['peanut'] })
  const unknown = await say('order dragonfruit from Dosa Junction 7, whatever they recommend')
  assert.equal(unknown.kind, 'clarify')
  assert.equal(cart().revision, 0)
  const result = await say('order from Dosa Junction 7, whatever they recommend')
  assert.equal(result.kind, 'preview')
  assert.equal(cart().items[0].restaurant_id, 'R007')
  assert.ok(!cart().items[0].allergens.includes('peanut'))
  assert.doesNotMatch(result.text, /every other restaurant|only we are open/i)
  assert.equal(last(), undefined)
})

test('unavailable food distinguishes other cities and quotes only a local alternative', async (t) => {
  const { say, cart } = agent(t, { city: 'Pune', diet: 'nonveg' })
  const reply = await say('chicken biryani for two')
  assert.equal(reply.kind, 'unavailable')
  assert.match(reply.text, /listed in \d+ other cit/i)
  assert.equal(reply.options[0].restaurant.city, 'Pune')
  assert.ok(reply.text.includes('about ' + reply.options[0].dish.eta_minutes + ' min'))
  assert.equal(cart().revision, 0)
  const pizza = await say('show pizza')
  assert.match(pizza.text, /no menu in the catalogue/i)
})
