import { test } from 'node:test'
import assert from 'node:assert/strict'
import { request } from 'node:http'
import { app } from '../src/server.js'

test('simultaneous slow-body authentication requests never exceed two hashing slots', { timeout: 15000 }, async (t) => {
  const server = app({ path: ':memory:' })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const clients = []
  t.after(async () => {
    for (const client of clients) client.destroy()
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
  })

  const credentials = JSON.stringify({ email: 'missing@example.test', password: 'local-test-password' })
  const options = {
    hostname: '127.0.0.1',
    port: server.address().port,
    path: '/api/login',
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(credentials) },
  }

  let started = 0
  // The app's request listener runs first, entering the body-read await. Hold
  // the three bodies until all three listeners have reached that point.
  const headersReady = new Promise((resolve) => {
    server.on('request', () => {
      if (++started === 3) resolve()
    })
  })

  function pendingLogin() {
    let client
    const result = new Promise((resolve, reject) => {
      client = request(options, (response) => {
        response.setEncoding('utf8')
        let body = ''
        response.on('data', (chunk) => { body += chunk })
        response.on('end', () => {
          try {
            resolve({ status: response.statusCode, code: JSON.parse(body).code })
          } catch (error) {
            reject(error)
          }
        })
        response.on('error', reject)
      })
      clients.push(client)
      client.on('error', reject)
      client.flushHeaders()
    })
    return { client, result }
  }

  const pending = Array.from({ length: 3 }, pendingLogin)
  const results = Promise.all(pending.map(({ result }) => result))
  await headersReady
  for (const { client } of pending) client.end(credentials)
  const resolved = await results
  assert.equal(resolved.filter((r) => r.status === 401 && r.code === 'AUTH').length, 2)
  assert.equal(resolved.filter((r) => r.status === 429 && r.code === 'BUSY').length, 1)
  const next = pendingLogin()
  next.client.end(credentials)
  assert.deepEqual(await next.result, { status: 401, code: 'AUTH' })
})
