import test from 'node:test'
import assert from 'node:assert/strict'
import { language } from '../src/language.js'

test('Gemini fallback pauses on quota exhaustion until the next UTC day', async () => {
  let now = Date.UTC(2026, 11, 27), calls = 0
  const parse = language({ GEMINI_API_KEY: 'fixture', GEMINI_DAILY_CALLS: '1' }, async () => {
    calls++
    return calls === 1 ? new Response('', { status: 429 }) :
      Response.json({ choices: [{ message: { content: '{"query":"dosa"}' } }] })
  }, () => now)
  assert.equal(await parse('crepe'), null)
  assert.equal(parse.status(), 'quota')
  assert.equal(await parse('crepe'), null)
  assert.equal(calls, 1)
  now += 86400000
  assert.deepEqual(await parse('crepe'), { query: 'dosa' })
  assert.equal(await parse('crepe'), null)
  assert.equal(calls, 2)
})

test('zero or invalid daily allowance disables Gemini calls', async () => {
  let calls = 0
  for (const limit of ['0', 'invalid', '-1']) {
    const parse = language({ GEMINI_API_KEY: 'fixture', GEMINI_DAILY_CALLS: limit }, async () => { calls++ })
    assert.equal(await parse('crepe'), null)
  }
  assert.equal(calls, 0)
})
