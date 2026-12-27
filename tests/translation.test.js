import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { app } from '../src/server.js'
import { fresh } from './client.js'
import { makeTranslator, languages } from '../src/translation.js'

test('all 22 source and target codes use the Sarvam formal contract with server-only credentials', async () => {
  const calls = []
  const translate = makeTranslator({ SARVAM_API_KEY: 'fake' }, async (url, opts) => {
    assert.equal(url, 'https://api.sarvam.ai/translate')
    assert.equal(opts.headers['api-subscription-key'], 'fake')
    const data = JSON.parse(opts.body)
    assert.equal(data.model, 'sarvam-translate:v1')
    assert.equal(data.mode, 'formal')
    calls.push([data.source_language_code, data.target_language_code])
    return Response.json({ translated_text: 'show dosa' })
  })
  assert.equal(Object.keys(languages).length, 22)
  for (const code of Object.keys(languages)) {
    assert.equal(await translate('sample', code, 'en-IN'), 'show dosa')
    assert.equal(await translate('sample', 'en-IN', code), 'show dosa')
  }
  assert.equal(new Set(calls.flat()).size, 23)
})
test('translation failures, changed numbers and contact details fail closed', async () => {
  let count = 0
  const t = makeTranslator({ SARVAM_API_KEY: 'fake' }, async () => {
    count++
    return Response.json({ translated_text: 'under 700' })
  })
  assert.equal(await t('under ३००', 'hi-IN', 'en-IN'), null)
  assert.equal(await t('me@example.org', 'hi-IN', 'en-IN'), null)
  assert.equal(await t('call 9999999999', 'hi-IN', 'en-IN'), null)
  assert.equal(count, 1)
  const broken = makeTranslator({ SARVAM_API_KEY: 'fake' }, async () => {
    throw Error('timeout')
  })
  assert.equal(await broken('food', 'hi-IN', 'en-IN'), null)
  const reflected = makeTranslator({ SARVAM_API_KEY: 'test-secret' }, async () =>
    Response.json({ translated_text: 'test-secret' }),
  )
  assert.equal(await reflected('food', 'ta-IN', 'en-IN'), null)
})
test('opt-in Tamil draft never runs as a tool or grants approval', async (t) => {
  let translated = 'order a dosa',
    requests = 0
  const server = app({
    path: ':memory:',
    interpret: null,
    translate: async (input, src, dest) => {
      requests++
      if (src === 'en-IN') return 'விவரங்களைச் சரிபார்க்கவும்'
      assert.equal(src, 'ta-IN')
      assert.equal(dest, 'en-IN')
      assert.equal(input, 'தோசை வேண்டும்')
      return translated
    },
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  const base = 'http://127.0.0.1:' + server.address().port
  const token = await fresh(base)
  const send = async (message, cloud) => {
    const response = await fetch(base + '/api/chat', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, locale: 'ta-IN', cloud }),
    })
    const frames = await response.text()
    assert.equal(response.status, 200, frames)
    return JSON.parse(frames.split('event: done\ndata: ')[1])
  }
  const privateReply = await send('தோசை வேண்டும்', false)
  assert.equal(privateReply.kind, 'clarify')
  assert.equal(requests, 0)
  const proposed = await send('தோசை வேண்டும்', true)
  assert.equal(proposed.draft, 'order a dosa')
  assert.equal(proposed.cart.revision, 0)
  const result = await send('order a dosa', true)
  assert.equal(result.kind, 'preview')
  assert.match(result.text, /விவரங்களை/)
  translated = 'yes'
  const injection = await send('தோசை வேண்டும்', true)
  assert.equal(injection.draft, undefined)
  assert.equal(injection.orders.length, 0)
  assert.equal((await send('yes', false)).orders.length, 0)
})
