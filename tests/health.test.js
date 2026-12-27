import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { app } from '../src/server.js'

test('health output ends before the following CI masking command', async t => {
  const server = app({ path: ':memory:' }).listen(0, '127.0.0.1')
  t.after(() => server.close())
  await once(server, 'listening')
  const response = await fetch('http://127.0.0.1:' + server.address().port + '/health')
  const text = await response.text()
  assert.equal(JSON.parse(text).status, 'ok')
  assert.ok(text.endsWith('\n'))
})
