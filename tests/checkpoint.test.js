import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { capture } from '../src/checkpoint.js'
import { app } from '../src/server.js'

test('replica snapshots share the active store, preserve lineage and stop at shutdown', async () => {
  let active, stopped = false
  const server = app({
    path: ':memory:',
    checkpoint(db) {
      active = db
      return () => { stopped = true }
    },
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const first = capture(active)
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/eval/token', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ city: 'Pune', diet: 'veg' }),
    })
    assert.equal(response.status, 200)
    const next = capture(active)
    assert.equal(next.origin, first.origin)
    assert.ok(next.generation > first.generation)
    assert.equal(first.data.users.length, 0)
    assert.equal(next.data.users.length, 1)
    assert.equal(next.data.sessions[0].owner, next.data.users[0].id)
  } finally {
    server.close()
    await once(server, 'close')
  }
  assert.ok(stopped)
})
