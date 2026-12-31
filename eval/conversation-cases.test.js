import { test } from 'node:test'
import assert from 'node:assert/strict'
import intents from '../data/intents.json' with { type: 'json' }
import { corpus, eligible, menu, safe } from './conversation-cases.js'

test('expanded conversations stay independent of the original prompts and cover every city', () => {
  const cases = corpus()
  const unique = new Set(cases.map((c) => c.prompt.toLowerCase()))
  assert.ok(unique.size >= 200)
  assert.equal(cases.length, unique.size)
  assert.ok(intents.every((i) => !unique.has(i.text.toLowerCase())))
  assert.equal(new Set(cases.map((c) => c.profile.city)).size, 6)
  assert.ok(cases.filter((c) => c.flow && eligible(c).length).length >= 30)
  assert.ok(cases.some((c) => !eligible(c).length))
})

test('the independent checker rejects equality above a strict cap, wrong cities and hidden allergens', () => {
  const c = { profile: { city: 'Bengaluru', diet: 'veg', allergens: [], budget: 500 } }
  assert.ok(safe(c, menu.get('D0001'), 1))
  assert.ok(!safe({ ...c, cap: 342 }, menu.get('D0001'), 1))
  assert.ok(!safe(c, menu.get('D0001'), 2))
  assert.ok(!safe({ ...c, exclude: ['peanut'] }, menu.get('D0010'), 1))
  assert.ok(!safe({ ...c, profile: { ...c.profile, city: 'Pune' } }, menu.get('D0001'), 1))
})
