import test from 'node:test'
import assert from 'node:assert/strict'
import { shortlist, combine } from '../src/retrieval.js'
import { validateHint } from '../src/language.js'
test('ranked food families use independent evidence when the small model confuses similar foods', () => {
  for (const [description, expected] of [
    ['paper thin fermented rice crepe', 'dosa'],
    ['steamed fluffy rice cakes', 'idli'],
    ['fried balls soaked in syrup', 'gulab jamun'],
    ['stir fried long strands', 'noodles'],
    ['cottage cheese cubes in curry', 'paneer'],
    ['Mumbai potato fritter in a bun', 'vada pav'],
    ['lentil and grain porridge', 'khichdi'],
    ['flaky stuffed flatbread', 'paratha'],
  ]) {
    const candidates = shortlist(description)
    assert.equal(candidates[0].label, expected, description)
    const decision = combine(candidates, 'pani puri')
    assert.deepEqual(validateHint(decision), { query: expected }, description)
  }
})
test('a weak, irrelevant or ambiguous suggestion asks instead of inventing an item', () => {
  assert.equal(combine(shortlist('please sing the menu'), 'dosa'), null)
  assert.equal(combine(shortlist('yummy cheese'), 'unknown'), null)
  assert.equal(combine(shortlist('mixed sweet or savoury'), 'place_order'), null)
})
test('a model can disambiguate tied evidence and cannot introduce an unseen category', () => {
  const ties = [
    { label: 'dosa', score: 2, hits: 1 },
    { label: 'idli', score: 2, hits: 1 },
  ]
  assert.deepEqual(combine(ties, 'idli'), { query: 'idli' })
  assert.equal(combine(ties, 'pani puri'), null)
})
