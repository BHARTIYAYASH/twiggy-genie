// Local-only, isolated streaming-capacity exercise. No target URL or external tokens.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { app } from '../src/server.js'
import { database, profileSchema } from '../src/db.js'
import assert from 'node:assert/strict'
import { monitorEventLoopDelay } from 'node:perf_hooks'
const n = Number(process.argv[2] || 1000)
assert.ok(Number.isInteger(n) && n >= 1 && n <= 1500, 'Choose 1–1500 local subscriptions.')
const dir = mkdtempSync(join(tmpdir(), 'genie-'))
const path = join(dir, 'test.sqlite')
const db = database(path)
const tokens = Array.from({ length: n }, (_, i) =>
  db.create(profileSchema.parse({ diet: 'veg', city: 'Bengaluru', address: 'Test ' + i })),
)
db.close()
const server = app({ path, interpret: null }).listen({ port: 0, host: '127.0.0.1', backlog: 1500 })
await once(server, 'listening')
const base = 'http://127.0.0.1:' + server.address().port
const signal = AbortSignal.timeout(120000)
const delay = monitorEventLoopDelay({ resolution: 20 })
delay.enable()
const start = performance.now(),
  readers = [],
  latency = []
const headers = (i) => ({ Authorization: 'Bearer ' + tokens[i], 'Content-Type': 'application/json' })
async function snapshot(reader) {
  const { value, done } = await reader.read()
  assert.ok(!done)
  return JSON.parse(new TextDecoder().decode(value).split('data: ')[1]).cart
}
try {
  for (let i = 0; i < n; i += 50) {
    await Promise.all(
      tokens.slice(i, i + 50).map(async (_, j) => {
        const t = performance.now(),
          idx = i + j
        const response = await fetch(base + '/api/events', { headers: headers(idx), signal })
        assert.equal(response.status, 200)
        const reader = response.body.getReader()
        readers[idx] = reader
        const cart = await snapshot(reader)
        assert.equal(cart.address, 'Test ' + idx)
        latency.push(performance.now() - t)
      }),
    )
  }
  const elapsed = performance.now() - start
  const count = Math.min(n, 25)
  await Promise.all(
    readers.slice(0, count).map(async (reader, i) => {
      const result = await fetch(base + '/api/add_to_cart', {
        method: 'POST',
        headers: headers(i),
        signal,
        body: JSON.stringify({ dish_id: 'D0001', expected_revision: 0 }),
      })
      assert.equal(result.status, 200)
      await result.json()
      const cart = await snapshot(reader)
      assert.equal(cart.address, 'Test ' + i)
      assert.equal(cart.total, 343)
    }),
  )
  latency.sort((a, b) => a - b)
  const report = {
    environment: 'loopback, same Node process for client and server, 50 new connections per batch',
    node: process.version,
    subscriptions: n,
    initial_snapshots: latency.length,
    verified_cart_events: count,
    ramp_ms: Math.round(elapsed),
    first_event_p95_ms: Math.round(latency[Math.ceil(n * 0.95) - 1]),
    event_loop_delay_p99_ms: Math.round(delay.percentile(99) / 1e6),
    combined_rss_mib: Math.ceil(process.memoryUsage().rss / 1048576),
  }
  console.log(report)
  writeFileSync(
    new URL('capacity-results.json', import.meta.url),
    JSON.stringify(report, null, 2) + '\n',
  )
} finally {
  delay.disable()
  server.stopStreaming()
  server.closeAllConnections()
  await new Promise((resolve) => server.close(resolve))
  rmSync(dir, { recursive: true, force: true })
}
