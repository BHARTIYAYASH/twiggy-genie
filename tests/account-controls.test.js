import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { app } from '../src/server.js'

async function fixture(t, railwayDomain) {
  const server = app({ path: ':memory:', railwayDomain }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  const base = 'http://127.0.0.1:' + server.address().port
  return (path, data, headers = {}) => fetch(base + '/api/' + path, {
    method: data ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(data),
  })
}

test('sign out everywhere retires other devices, MCP, invitations and approvals but saves cart', async t => {
  const api = await fixture(t)
  const profile = { city: 'Bengaluru', diet: 'veg', budget: 1200 }
  const auth = { email: 'review@example.com', password: crypto.randomUUID() }
  const session = async response => {
    assert.equal(response.status, 200)
    return { cookie: response.headers.get('set-cookie').split(';')[0] }
  }
  const a = await session(await api('signup', { ...auth, profile }))
  const b = await session(await api('login', auth))
  const guest = await session(await api('guest', profile))
  const { token } = await (await api('mcp/token', {}, a)).json()
  const linked = { Authorization: 'Bearer ' + token }
  assert.equal((await api('add_to_cart', { dish_id: 'D0001' }, linked)).status, 200)
  const { invite } = await (await api('group/create', {}, b)).json()
  const { confirmation_id } = await (await api('preview_order', {}, b)).json()
  assert.ok(invite && confirmation_id)
  assert.equal((await api('logout/all', {}, a)).status, 200)
  for (const headers of [a, b, linked])
    assert.equal((await api('view_cart', {}, headers)).status, 401)
  assert.equal((await api('logout/all', {}, guest)).status, 403)
  assert.notEqual((await api('group/menu', { invite }, guest)).status, 200)
  const again = await session(await api('login', auth))
  assert.equal((await api('place_order', { confirmation_id }, again)).status, 409)
  assert.equal((await (await api('view_cart', {}, again)).json()).total, 343)
})

test('Railway client rate buckets stay separate and untrusted addresses do not override the socket', async t => {
  for (const domain of ['127.0.0.1', '']) {
    const api = await fixture(t, domain)
    const request = ip => api('login', {}, { 'X-Real-IP': ip, 'X-Railway-Edge': 'test' })
    for (let i = 0; i < 18; i++) assert.equal((await request('192.0.2.1')).status, 400)
    assert.equal((await request('192.0.2.1')).status, 429)
    assert.equal((await request('192.0.2.2')).status, domain ? 400 : 429)
    assert.equal((await request('bad, chain')).status, domain ? 400 : 429)
  }
})
