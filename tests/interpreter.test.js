import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createIntentInterpreter } from '../src/interpreter.js'

const config = {
  GENIE_LLM_BASE_URL: 'https://provider.example/v1',
  GENIE_LLM_MODEL: 'test-model',
  GENIE_LLM_API_KEY: 'fake-test-key',
  GENIE_LLM_DAILY_LIMIT: '2',
}
const response = (data) => new Response(JSON.stringify({
  choices: [{ message: { content: JSON.stringify(data) } }],
}), { status: 200 })

test('provider disabled without explicit configuration and rejects non-HTTPS remote URLs', () => {
  assert.equal(createIntentInterpreter({}), undefined)
  assert.equal(createIntentInterpreter({ ...config, GENIE_LLM_BASE_URL: 'http://unsafe.example/v1' }), undefined)
  assert.equal(createIntentInterpreter({ ...config, GENIE_LLM_BASE_URL: 'https://a:b@provider.example/v1' }), undefined)
})
test('bounded adapter uses only user message and validates structured model response', async () => {
  let captured
  const interpret = createIntentInterpreter(config, async (url, request) => {
    captured = { url: String(url), ...request, body: JSON.parse(request.body) }
    return response({ query: 'dosa', quantity: 2 })
  })
  assert.deepEqual(await interpret('I fancy a crispy pancake for two'), { query: 'dosa', quantity: 2 })
  assert.equal(captured.url, 'https://provider.example/v1/chat/completions')
  assert.equal(captured.headers.Authorization, 'Bearer fake-test-key')
  assert.equal(captured.redirect, 'error')
  assert.equal(captured.body.messages.length, 2)
  assert.equal(captured.body.messages[1].content, 'I fancy a crispy pancake for two')
  assert.equal(captured.body.max_tokens, 250)
  assert.ok(!JSON.stringify(captured.body).includes('fake-test-key'))
})
test('adapter rejects model commands, extra keys, malformed values and oversize responses', async () => {
  for (const modelOutput of [
    { query: 'dosa', tool: 'place_order' },
    { query: 'dosa', quantity: 500 },
    { query: 'dosa', confirmation_id: 'invented' },
    { query: 'dosa', max_total: -1 },
    { query: 'a'.repeat(10000) },
  ]) {
    const interpret = createIntentInterpreter(config, async () => response(modelOutput))
    assert.equal(await interpret('find food'), null)
  }
})
test('daily limit, privacy guard and provider failures preserve the local fallback', async () => {
  let calls = 0
  const interpret = createIntentInterpreter(config, async () => {
    calls++
    return new Response('', { status: 429 })
  })
  assert.equal(await interpret('Find food; my email is me@example.com'), null)
  assert.equal(await interpret('Find food; API key is dummy'), null)
  assert.equal(calls, 0)
  assert.equal(await interpret('find food'), null)
  assert.equal(await interpret('find food'), null)
  assert.equal(await interpret('find food'), null)
  assert.equal(calls, 2)
})
