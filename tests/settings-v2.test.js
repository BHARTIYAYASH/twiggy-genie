import test from 'node:test'
import assert from 'node:assert/strict'
import { cities, profileSchema } from '../src/db.js'
import { dishes, restriction } from '../src/catalogue.js'
import { editProfile, cartWarning, mcpConfig } from '../public/settings.js'

const saved = profileSchema.parse({
  city: 'Bengaluru',
  address: '17 Example Lane',
  lat: 12.9,
  lng: 77.5,
  diet: 'veg',
  budget: 1500,
  allergens: ['tree_nut'],
})

test('quick edits keep untouched profile fields and both coordinates', () => {
  const next = editProfile(saved, { budget: 450 })
  assert.deepEqual(next, { ...saved, budget: 450 })
  assert.equal(saved.budget, 1500)
  assert.deepEqual(profileSchema.parse(next), next)
})

test('moving resets old ETA coordinates without discarding a custom address', () => {
  for (const fields of [{ city: 'Delhi' }, { address: '18 Example Lane' }]) {
    const next = editProfile(saved, fields)
    assert.equal(next.address, fields.address ?? saved.address)
    assert.ok(!('lat' in next || 'lng' in next))
    const parsed = profileSchema.parse(next)
    assert.deepEqual([parsed.lat, parsed.lng], cities[next.city])
  }
  const guest = profileSchema.parse({ city: 'Pune', diet: 'veg' })
  assert.equal(editProfile(guest, { city: 'Mumbai' }).address, 'Mumbai city centre')
})

test('cart warnings match the catalogue across diets, allergens and mixed carts', () => {
  const items = [dishes.get('D0001'), dishes.get('D0003')]
  const cart = { items, total: 686, city: 'Bengaluru' }
  for (const diet of ['veg', 'eggetarian', 'jain', 'nonveg']) {
    for (const allergens of [[], ['gluten'], ['tree_nut'], ['unlisted']]) {
      const p = { ...saved, diet, allergens }
      const blocked = items.find((dish) => restriction(dish, p))
      const warning = cartWarning(cart, p)
      if (blocked) assert.ok(warning.includes(blocked.name))
      else assert.equal(warning, '')
    }
  }
  const p = { ...saved, allergens: [] }
  assert.match(cartWarning(cart, { ...p, budget: 685 }), /budget/i)
  assert.match(cartWarning(cart, { ...p, city: 'Pune' }), /Pune/)
  assert.equal(cartWarning({ ...cart, items: [], total: 0 }, saved), '')
})

test('client JSON uses the actual origin and the full bearer header', () => {
  for (const origin of ['http://127.0.0.1:3401', 'https://genie-production-b729e88c.up.railway.app']) {
    const json = JSON.parse(mcpConfig(origin, 'sample-token'))
    assert.deepEqual(json.mcpServers.twiggy, {
      url: origin + '/mcp',
      headers: { Authorization: 'Bearer sample-token' },
    })
  }
})
