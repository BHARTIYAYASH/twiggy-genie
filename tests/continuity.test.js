import test from 'node:test'
import assert from 'node:assert/strict'
import { understand } from '../src/indic.js'
import { planTurn } from '../src/conversation.js'
import { spokenFood } from '../src/spoken-food.js'

test('spoken bundles preserve portions and constraints without silently combining duplicates', () => {
  assert.equal(
    spokenFood('two burgers and one pizza under 600 without peanuts'),
    'show two burger and one pizza under 600 without peanuts',
  )
  assert.equal(spokenFood('दो बर्गर और एक पिज्जा'), 'show 2 burger and 1 pizza')
  assert.equal(spokenFood('दोन बर्गर आणि एक पिझ्झा'), 'show 2 burger and 1 pizza')
  assert.equal(spokenFood('two burgers and three burgers'), null)
})

test('interruption never resumes or authorizes checkout', async () => {
  const state = { preview: { total: 420, id: 'stale' }, challenge: '123', voiceQuery: 'show dosa' }
  for (const text of ['wait', 'hold on', 'जरा रुको', 'थांबा जरा']) {
    assert.equal(understand(text).message, 'no')
    assert.equal((await planTurn({}, text, 'en-IN', state, { items: [] })).command, 'no')
  }
  assert.equal(state.voiceQuery, undefined)
})

test('a correction changes only the food and keeps quantity, budget and exclusions', () => {
  const state = {}
  const say = (m) => understand(m, 'auto', undefined, state)
  say('show two dosa under 700 without peanuts')
  state.offered = { options: [{}] }
  assert.equal(say('actually idli instead').message, 'show two idli under 700 without peanuts')
  assert.equal(say('no, I meant dosa').message, 'show two dosa under 700 without peanuts')
  assert.notEqual(say('actually yes').message, 'yes')
  assert.equal(say('dosa, sorry, I meant idli').message, 'show idli')
  assert.equal(say('डोसा नहीं, इडली').message, 'show idli')
})

test('finish incomplete queries in speech or typing without placing an order', async () => {
  const state = {}
  const say = (m) => understand(m, 'auto', undefined, state)
  assert.match(say('I would like two').answer.text, /dish/i)
  assert.equal(say('masala dosa').message, 'show two masala dosa')
  assert.match(say('show dosa under').answer.text, /budget/i)
  assert.equal(say('₹350').message, 'show dosa under 350')
  assert.equal(
    (await planTurn({}, 'show me three', 'en-IN', state, { items: [] })).answer.kind,
    'clarify',
  )
  assert.equal(
    (await planTurn({}, 'idli', 'en-IN', state, { items: [] })).command,
    'show three idli',
  )
  assert.ok(say('मुझे दो').answer)
  assert.equal(say('इडली').message, 'show 2 idli')
  say('show dosa under')
  assert.ok(say('yes').message !== 'yes')
})

test('contextual filters cannot loosen caps or invent consent', async () => {
  const state = { voiceQuery: 'dosa under 400', offered: { options: [{ dish: { name: 'Dosa' } }] } }
  const say = (m) => planTurn({}, m, 'en-IN', state, { items: [] })
  assert.equal((await say('under 300')).command, 'show dosa under 300')
  assert.equal((await say('without peanuts')).command, 'show dosa under 300 without peanuts')
  assert.ok((await say('under 500')).answer)
  assert.equal((await say('what arrives first?')).command, 'which is fastest')
  assert.notEqual((await say('actually yes')).command, 'yes')
})
test('single servings, cravings and self-corrections keep explicit intent', async () => {
  assert.equal(understand('Add a single serving of idli').message, 'add one idli')
  assert.equal(
    understand('Sorry, make that three thali instead of two').message,
    'order three thali',
  )
  assert.equal(
    understand('Actually, make it one thali instead of two', 'auto', undefined, { preview: {} })
      .message,
    'make it one thali',
  )
  assert.equal(understand("I'm craving dosa right now, can you help?").message, 'show dosa')
  assert.equal(spokenFood('order two burgers and one pizza'), 'order two burger and one pizza')
  assert.equal(spokenFood('order a burger or pizza'), null)
  assert.equal(
    (await planTurn({}, 'add both', 'en-IN', { meal: {} }, { items: [] })).command,
    'add both',
  )
})

test('switching from speech to typed comparisons keeps the latest meal restrictions', async () => {
  const state = { lastSearch: 'show pizza under 900' }
  const spoken = await planTurn({}, 'two burgers under 250 without peanuts', 'en-IN', state, { items: [] })
  assert.equal(spoken.command, 'show two burger under 250 without peanuts')
  state.offered = { options: [{}] }
  assert.equal(understand('cheapest', 'auto', undefined, state).message, 'which is cheapest')
  // The server drops speech context when returning to the typed channel.
  delete state.voiceQuery
  assert.equal(
    understand('actually idli instead', 'auto', undefined, state).message,
    'show two idli under 250 without peanuts',
  )
})
