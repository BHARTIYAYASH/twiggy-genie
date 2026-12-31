import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { app } from '../src/server.js'
import { fresh } from './client.js'
async function fixture(t, interpret) {
  const s = app({ path: ':memory:', interpret }).listen(0, '127.0.0.1')
  await once(s, 'listening')
  t.after(() => {
    s.closeAllConnections()
    s.close()
  })
  const base = 'http://127.0.0.1:' + s.address().port
  const token = await fresh(base)
  const post = async (path, body, tab = 'a') => {
    const r = await fetch(base + '/api/' + path, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
        'X-Genie-Chat': tab.repeat(32),
      },
      body: JSON.stringify(body),
    })
    assert.equal(r.status, 200, path)
    return path === 'chat'
      ? (await r.text())
          .trim()
          .split('\n\n')
          .map((block) => JSON.parse(block.split('data: ')[1]))
      : r.json()
  }
  return { post, say: async (message, tab) => (await post('chat', { message }, tab)).at(-1) }
}
test('confirmation belongs to the visible conversation and Home drops only that quote', async (t) => {
  const { say, post } = await fixture(t)
  assert.equal((await say('order spicy paneer')).kind, 'preview')
  assert.equal((await say('yes', 'b')).kind, 'clarify')
  await post('chat/reset', {})
  assert.equal((await say('yes')).kind, 'clarify')
  assert.equal((await say('review cart', 'b')).kind, 'preview')
  await post('chat/reset', {})
  assert.equal((await say('yes', 'b')).kind, 'ordered')
})
test('draft count cannot change the saved city or eligibility', async (t) => {
  const { post } = await fixture(t)
  assert.deepEqual(await post('profile/count', { city: 'Pune', diet: 'veg', budget: 1 }), { count: 0 })
  assert.equal((await post('view_cart', {})).city, 'Bengaluru')
})
test('model-assisted search streams suggestions with no auto-add or permission to confirm', async (t) => {
  const { post, say } = await fixture(t, async (text) => ({ query: 'dosa' }))
  const events = await post('chat', { message: 'I fancy a paper thin fermented rice crepe' })
  const answer = events.at(-1)
  assert.equal(answer.kind, 'options')
  assert.ok(answer.options.every((o) => /dosa/i.test(o.dish.name)))
  assert.equal(answer.cart.total, 0)
  assert.equal((await say('yes')).orders.length, 0)
})

test('a stale browser tab cannot overwrite another session or a newly saved allergen', async (t) => {
  const s = app({ path: ':memory:' }).listen(0, '127.0.0.1')
  await once(s, 'listening')
  t.after(() => {
    s.closeAllConnections()
    s.close()
  })
  const base = 'http://127.0.0.1:' + s.address().port
  const first = await fresh(base),
    second = await fresh(base)
  const me = (token) =>
    fetch(base + '/api/me', { headers: { Authorization: 'Bearer ' + token } }).then((r) => r.json())
  const { session_tag, profile } = await me(first)
  assert.ok(session_tag)
  const edit = (token, allergens) =>
    fetch(base + '/api/profile', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + token,
        'X-Genie-Session': session_tag,
      },
      body: JSON.stringify({ ...profile, allergens }),
    })
  assert.equal((await edit(second, ['egg'])).status, 409)
  assert.equal((await edit(first, ['peanut'])).status, 200)
  assert.equal((await edit(first, [])).status, 409)
  assert.deepEqual((await me(first)).profile.allergens, ['peanut'])
})

test('hosted menu interpretation requires consent on each request', async (t) => {
  let calls = 0
  const interpret = async () => {
    calls++
    return { query: 'dosa' }
  }
  interpret.hosted = true
  const { post } = await fixture(t, interpret)
  const message = 'I fancy a paper thin fermented rice crepe'
  await post('chat', { message })
  assert.equal(calls, 0)
  const answer = (await post('chat', { message, allow_external_inference: true })).at(-1)
  assert.equal(calls, 1)
  assert.equal(answer.kind, 'options')
  assert.equal(answer.cart.total, 0)
  await post('chat', { message, allow_external_inference: false })
  assert.equal(calls, 1)
})
