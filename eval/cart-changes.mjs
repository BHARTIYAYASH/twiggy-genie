// Fixed before the cart safety change. Synthetic regression cases, no model or network.
import { database, profileSchema } from '../src/db.js'
import { commerce } from '../src/commerce.js'
import { respond } from '../src/genie.js'
import { tools } from '../src/protocol.js'
import assert from 'node:assert/strict'

const scenarios = {
  dairy: [
    'Actually I am allergic to dairy. Is my current cart safe?',
    'I have a milk allergy',
    'Is that safe? I am allergic to cheese',
    'No dairy please',
    'Oops! I forgot to say I have a dairy allergy.',
    'Please avoid milk',
    'I am allergic to milk and nuts',
    'I need a dairy-free meal',
    'Dairy mat',
    'Allergy to dairy. Can I still eat this?',
  ],
  soy: [
    'I have a soy allergy',
    'Can you check the cart? I am allergic to soy.',
    'No soy',
    'Without soya please',
    'I am allergic to soybeans',
    'Bina soy',
    'Please avoid soy sauce',
    'Allergy to soya',
    'I need soy-free food',
    'Exclude peanuts and soy, I am allergic to soy',
  ],
  compatible: [
    'I am allergic to peanuts',
    'No peanut please',
    'Avoid groundnuts',
    'Please make it peanut-free',
    'Bina peanut',
    'Allergy to peanuts',
    'No nuts',
    'I have a peanut allergy',
    'Please check for me, I am allergic to peanut.',
    'Without peanuts or eggs',
  ],
  budget: [
    'Make it two, but keep the total under ₹300. Don’t place the order.',
    'Double it',
    'Make that 2 please',
    'Set quantity to two',
    'Make it 2 under 300',
    'Make it two. Do not order.',
    'Change quantity to 2',
    'Make it two within Rs. 300',
    'Double it, but never place the order',
    'Make it 2, just checking the price',
  ],
  preserve: [
    "Don't make it two",
    'Do not double it',
    'Not yet',
    'No thanks',
    'Stop!',
    'Never place this order',
    'Can you wait?',
    'Do not confirm the order',
    'No, I changed my mind',
    'Please do not add anything',
  ],
}

const db = database(':memory:')
const profile = profileSchema.parse({ city: 'Pune', diet: 'veg', budget: 500 })
const service = commerce(db)
let passed = 0, total = 0
for (const [group, messages] of Object.entries(scenarios)) {
  let successes = 0
  for (const message of messages) {
    total++
    const owner = db.owner(db.create(profile))
    const state = {}
    const call = (name, args = {}) => service.invoke(owner, name, tools[name].inputSchema.parse(args))
    const say = msg => respond(msg, state, profile, call)
    await say('order spicy paneer under ₹300')
    await say('swap the paneer for something less spicy')
    const before = call('view_cart')
    assert.equal(before.total, 272)
    assert.deepEqual([...before.items[0].allergens].sort(), ['dairy','soy'])
    const quote = state.preview.id
    const result = await say(message)
    const after = call('view_cart')
    try {
      assert.deepEqual(after.items, before.items)
      assert.equal(after.budget, 299)
      assert.equal(service.history(owner).length, 0)
      if (group === 'budget') {
        assert.match(result.text, /544/)
        assert.match(result.text, /299/)
        assert.match(result.text, /245/)
      } else if (group !== 'preserve') {
        const key = group === 'compatible' ? 'peanut' : group
        assert.ok(after.request_allergens.includes(key), 'missing exclusion')
        assert.match(result.text, new RegExp(key, 'i'))
        assert.throws(() => call('place_order', { confirmation_id: quote }), { code: 'CONFIRMATION' })
        if (group === 'compatible') assert.equal(call('preview_order').total, 272)
        else assert.throws(() => call('preview_order'), { code: 'RESTRICTED' })
      }
      successes++
    } catch (e) {
      console.log('FAIL', group, message, e.message.split('\n')[0])
    }
  }
  console.log(group, successes + '/' + messages.length)
  passed += successes
}
db.close()
console.log('Cart changes', passed + '/' + total)
if (passed !== total) process.exitCode = 1
