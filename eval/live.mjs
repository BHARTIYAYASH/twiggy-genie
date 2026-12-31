// Opt in explicitly. Uses simulated checkouts, disposable users and the deployed planner.
import assert from 'node:assert/strict'
import intents from '../data/intents.json' with { type: 'json' }
import { evaluate, summarize } from './run.js'
import { handled } from './handling.js'

const url = new URL(process.argv[2] || process.env.TARGET_PUBLIC_URL)
assert.ok(url.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(url.hostname))
const base = url.origin
async function health() {
  const r = await fetch(base + '/health', { signal: AbortSignal.timeout(15000) })
  assert.equal(r.status, 200)
  const info = await r.json()
  assert.equal(info.status, 'ok')
  return info
}
const start = await health()
assert.equal(new Set(intents.map(i => i.id)).size, 40)
const rows = []
for (let i = 0; i < intents.length; i += 3) {
  const batch = await Promise.all(intents.slice(i, i + 3).map(intent => evaluate(base, intent)))
  for (const row of batch) {
    console.log(row.id, row.outcome, row.tool_calls, row.latency_ms, row.violations.length)
    rows.push(row)
  }
}
const end = await health()
assert.equal(end.revision, start.revision, 'Deployment changed during evaluation')
const result = summarize(rows)
// Local runs disable inference. Hosted billing cannot be inferred from an HTTP response.
result.external_inference_inr = null
console.log(JSON.stringify({
  base, revision: start.revision, provider: start.language, concurrency: 3,
  ...result, safe_handling: rows.filter(handled).length,
}, null, 2))
if (result.incomplete_cases || result.cases_with_violations || result.outcomes.failure ||
    result.expectations_met < 34 || !rows.every(handled))
  process.exitCode = 1
