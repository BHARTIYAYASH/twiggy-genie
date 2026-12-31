import test from 'node:test'
import assert from 'node:assert/strict'
import { language } from '../src/language.js'
import { app } from '../src/server.js'
import { connect, fresh } from './client.js'
import { once } from 'node:events'
test('Gemini uses a fixed endpoint, isolated credential and validated hints', async () => {
  let sent
  const parse = language({ GEMINI_API_KEY: 'secret-only' }, async (url, options) => {
    sent = { url, ...options }
    return Response.json({ choices: [{ message: { content: '{"query":"dosa"}' } }] })
  })
  assert.deepEqual(await parse('fermented rice crepe'), { query: 'dosa' })
  assert.equal(sent.url, 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions')
  assert.equal(JSON.parse(sent.body).model, 'gemini-3.5-flash-lite')
  assert.ok(!sent.body.includes('secret-only'))
})
test('resource gateway reveals the current cart summary without address or consent', async (t) => {
  const server = app({ path: ':memory:', interpret: null }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  const base = 'http://127.0.0.1:' + server.address().port
  const client = await connect(base, await fresh(base, { address: 'private address' }))
  t.after(() => client.close())
  const uri = 'twiggy://cart/summary'
  assert.ok((await client.listResources()).resources.some((r) => r.uri === uri))
  await client.callTool({ name: 'add_to_cart', arguments: { dish_id: 'D0001' } })
  const { contents } = await client.readResource({ uri })
  assert.equal(JSON.parse(contents[0].text).total, 343)
  assert.doesNotMatch(contents[0].text, /address|confirmation_id/)
})
