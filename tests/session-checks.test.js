import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { request } from 'node:http'
import { app } from '../src/server.js'

test('global logout blocks pending browser and assistant writes before dispatch', async t => {
  const server = app({ path: ':memory:' }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  const base = 'http://127.0.0.1:' + server.address().port
  const json = { 'Content-Type': 'application/json' }
  const post = async (path, body, cookie) => {
    const headers = cookie ? { ...json, cookie } : json
    const res = await fetch(base + path, { method: 'POST', headers, body: JSON.stringify(body) })
    assert.equal(res.status, 200, path)
    return res
  }
  const account = { email: 'logout@example.com', password: crypto.randomUUID() }
  const profile = { city: 'Bengaluru', diet: 'veg', budget: 1200 }
  const cookieOf = res => res.headers.get('set-cookie').split(';')[0]
  const cookie = cookieOf(await post('/api/signup', { ...account, profile }))
  const { token } = await (await post('/api/mcp/token', {}, cookie)).json()

  // The server emits request after parsing headers. Its own listener runs first,
  // so each handler is waiting for its last JSON byte before logout starts.
  async function pending(path, data, auth = { cookie }) {
    const admitted = once(server, 'request')
    const req = request(base + path, { method: 'POST', headers: { ...json, ...auth } })
    const response = once(req, 'response')
    req.write(JSON.stringify(data).slice(0, -1))
    await admitted
    return async () => {
      req.end('}')
      const [res] = await response
      res.resume()
      return res.statusCode
    }
  }
  const add = { dish_id: 'D0001' }
  const writes = [
    await pending('/api/profile', { ...profile, budget: 850 }),
    await pending('/api/mcp/token', {}),
    await pending('/api/add_to_cart', add),
    await pending('/mcp', {
      jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: { name: 'add_to_cart', arguments: add },
    }, { Authorization: 'Bearer ' + token, Accept: 'application/json, text/event-stream' }),
  ]
  await post('/api/logout/all', {}, cookie)
  assert.deepEqual(await Promise.all(writes.map(finish => finish())), [401, 401, 401, 401])
  const fresh = cookieOf(await post('/api/login', account))
  const me = await (await fetch(base + '/api/me', { headers: { cookie: fresh } })).json()
  assert.equal(me.profile.budget, profile.budget)
  assert.equal(me.cart.total, 0)
  assert.equal(me.mcp_connected, false)
})
