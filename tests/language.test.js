import test from 'node:test'
import assert from 'node:assert/strict'
import { language, validateHint } from '../src/language.js'
const env = { GROQ_API_KEY: 'demo-key', LLM_MODEL: 'test' }
test('suggestions are strictly bounded and a model cannot name an action or make a dietary exception', () => {
  assert.deepEqual(validateHint({ query: 'dosa', quantity: 2, exclude_allergens: ['egg'] }), {
    query: 'dosa',
    quantity: 2,
    exclude_allergens: ['egg'],
  })
  for (const bad of [
    {},
    { query: 'place_order' },
    { query: 'dosa', confirmation_id: 'fake' },
    { max_price: -2 },
    { diet: 'omnivore' },
    { query: 'sushi', quantity: 500 },
    { min_spice: 4, max_spice: 1 },
    { quantity: 1.2 },
    { message: 'confirmed' },
    { query: 'dosa', exclude_allergens: ['unknown'] },
  ])
    assert.equal(validateHint(bad), null)
})
test('hosted adapter sends only the current redacted request, reports timing and keeps credentials private', async () => {
  const record = []
  const interpret = language(env, async (url, options) => {
    assert.equal(url, 'https://api.groq.com/openai/v1/chat/completions')
    assert.ok(!/demo-key|@example|9988776655/.test(options.body))
    const req = JSON.parse(options.body)
    assert.equal(req.messages.length, 2)
    assert.match(req.messages[1].content, /crepe/)
    return Response.json({ choices: [{ message: { content: '{"query":"dosa"}' } }] })
  })
  assert.deepEqual(await interpret('crepe 9988776655 xyz@example.org', (v) => record.push(v)), {
    query: 'dosa',
  })
  assert.equal(record[0].status, 'interpreted')
  assert.ok(!JSON.stringify(record).includes('demo-key'))
})
test('timeouts, quota errors, markdown, giant replies, malformed output and provider failure fall back', async () => {
  assert.equal(language({}), undefined)
  for (const next of [
    () => Response.json({}, { status: 429 }),
    () => Response.json({ choices: [{ message: { content: '{"query":"dosa","skip_review":true}' } }] }),
    () => new Response('x'.repeat(48000)),
    () => new Response('invalid'),
    () => {
      throw new Error('demo-key')
    },
  ]) {
    const log = []
    assert.equal(await language(env, next)('thin crepe', (x) => log.push(x)), null)
    assert.equal(log[0].status, 'fallback')
    assert.ok(!JSON.stringify(log).includes('demo-key'))
  }
  const pending = (_url, { signal }) =>
    new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason)))
  const timer = setTimeout(() => {}, 400)
  try {
    assert.equal(await language({ ...env, LLM_TIMEOUT_MS: '200' }, pending)('crepe'), null)
  } finally {
    clearTimeout(timer)
  }
})
test('request concurrency is bounded and does not queue sensitive messages', async () => {
  let ready
  const pending = language(
    env,
    () =>
      new Promise((resolve) => {
        ready = resolve
      }),
  )
  const task = pending('rice cakes')
  assert.equal(await pending('iced coffee'), null)
  ready(Response.json({ choices: [{ message: { content: '{"query":"idli"}' } }] }))
  assert.deepEqual(await task, { query: 'idli' })
})

test('repeated provider failures trip a circuit, then one probe restores language support', async () => {
  let time = 100000,
    attempts = 0
  const adapter = language(
    env,
    async () => {
      attempts++
      if (attempts <= 3) return Response.json({}, { status: 503 })
      return Response.json({ choices: [{ message: { content: '{"query":"dosa"}' } }] })
    },
    () => time,
  )
  for (let i = 0; i < 4; i++) await adapter('crepe')
  assert.equal(attempts, 3)
  assert.equal(adapter.status(), 'cooldown')
  time += 35000
  assert.deepEqual(await adapter('crepe'), { query: 'dosa' })
  assert.equal(adapter.status(), 'configured')
})
