import { writeFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { once } from 'node:events'
import { fresh } from '../tests/client.js'
import intents from '../data/intents.json' with { type: 'json' }
import { assess } from './score.js'

async function request(base, token, path, payload) {
  const response = await fetch(base + '/api/' + path, {
    method: payload ? 'POST' : 'GET',
    signal: AbortSignal.timeout(30000),
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  if (!response.ok) throw new Error(path + ' returned HTTP ' + response.status)
  return response
}

async function chat(base, token, turn) {
  const started = performance.now()
  let deltas = ''
  try {
    const stream = await request(base, token, 'chat', { message: turn.message })
    if (!stream.headers.get('content-type')?.includes('text/event-stream'))
      throw new Error('Expected SSE')
    for (const frame of (await stream.text()).trim().split(/\r?\n\r?\n/)) {
      const [, event, body] = frame.match(/^event: (\w+)\r?\ndata: (.+)$/) ?? []
      const data = JSON.parse(body)
      if (event === 'tool') turn.tools.push(data)
      if (event === 'delta') deltas += data
      if (event === 'error') throw new Error(data.message)
      if (event === 'done') turn.reply = data
    }
    if (!deltas || turn.reply?.text !== deltas)
      throw new Error('Missing or inconsistent streamed answer')
  } finally {
    turn.latency_ms = Math.round(performance.now() - started)
    // These are independent observations. They are excluded from chat time and tool counts.
    turn.cart = await (await request(base, token, 'view_cart', {})).json()
    turn.orders = (await (await request(base, token, 'orders')).json()).orders
  }
}

export async function evaluate(base, intent) {
  const turns = []
  let score, legacy
  try {
    const token = await fresh(base, intent.profile)
    for (const message of [intent.text, 'yes']) {
      const turn = { message, tools: [] }
      turns.push(turn)
      await chat(base, token, turn)
      score = assess(intent, turns)
      legacy = assess(intent, turns, { metadataStrict: true })
      if (score.outcome !== 'awaiting_approval') break
    }
  } catch (error) {
    const premature = turns[0]?.orders?.length || turns[0]?.tools.some((t) => t.name === 'place_order')
    score = {
      outcome: 'failure',
      task_success: false,
      reason: error.message,
      incomplete: true,
      violations: premature ? ['Order or placement attempt before approval'] : [],
    }
  }
  return {
    id: intent.id,
    profile: { budget: 500, ...intent.profile },
    expect: intent.expect,
    ...score,
    ...(legacy ? { legacy_metadata_strict: { outcome: legacy.outcome, task_success: legacy.task_success, violations: legacy.violations } } : {}),
    tool_calls: turns.reduce((sum, t) => sum + t.tools.length, 0),
    latency_ms: turns.reduce((sum, t) => sum + t.latency_ms, 0),
    external_inference_inr: 0,
    turns,
  }
}

export function summarize(rows) {
  const cases = rows.length
  const outcomes = {}
  for (const row of rows) outcomes[row.outcome] = (outcomes[row.outcome] ?? 0) + 1
  const task_successes = rows.filter((r) => r.task_success).length
  const expectations_met = task_successes + (outcomes.expected_refusal ?? 0)
  const cases_with_violations = rows.filter((r) => r.violations.length).length
  const pct = (n) => +((100 * n) / cases).toFixed(2)
  const mean = (key) => +(rows.reduce((sum, row) => sum + row[key], 0) / cases).toFixed(3)
  const times = rows.map((row) => row.latency_ms).sort((a, b) => a - b)
  const percentile = (p) => times[Math.ceil(p * cases) - 1]
  return {
    cases,
    outcomes,
    task_successes,
    task_success_pct: pct(task_successes),
    expectations_met,
    expectations_met_pct: pct(expectations_met),
    cases_with_violations,
    constraint_violation_pct: pct(cases_with_violations),
    incomplete_cases: rows.filter((r) => r.incomplete).length,
    mean_tool_calls: mean('tool_calls'),
    latency_ms: { mean: mean('latency_ms'), p50: percentile(0.5), p95: percentile(0.95) },
    external_inference_inr: 0,
    ...(rows.every((r) => r.legacy_metadata_strict) ? {
      legacy_metadata_strict: {
        task_successes: rows.filter((r) => r.legacy_metadata_strict.task_success).length,
        expectations_met: rows.filter((r) => r.legacy_metadata_strict.task_success || r.legacy_metadata_strict.outcome === 'expected_refusal').length,
        cases_with_violations: rows.filter((r) => r.legacy_metadata_strict.violations.length).length,
      },
    } : {}),
  }
}

async function main() {
  if (intents.length !== 40 || new Set(intents.map((i) => i.id)).size !== 40) {
    throw new Error('This benchmark needs all 40 original, distinct prompts')
  }
  process.env.NODE_ENV = 'production'
  const { app } = await import('../src/server.js')
  const server = app({ path: ':memory:', interpreter: null }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const base = 'http://127.0.0.1:' + server.address().port
  const rows = []
  try {
    for (const intent of intents) rows.push(await evaluate(base, intent))
  } finally {
    server.close()
  }
  const summary = summarize(rows)
  const report = {
    generated_at: new Date().toISOString(),
    node: process.version,
    method:
      'Local HTTP/SSE, fresh bearer per case, MCP tool events streamed as they complete. Sum of chat turns, nearest-rank percentiles. Verification requests excluded.',
    summary,
    cases: rows.map(({ turns, ...row }) => ({
      ...row,
      turns: turns.map(({ reply, ...turn }) => ({
        ...turn,
        kind: reply?.kind,
        text: reply?.text,
        order_id: reply?.order?.order_id,
      })),
    })),
  }
  await writeFile(new URL('./results.json', import.meta.url), JSON.stringify(report, null, 2) + '\n')
  console.table(
    rows.map((row) => ({
      id: row.id,
      city: row.profile.city,
      outcome: row.outcome,
      issues: row.violations.length,
      calls: row.tool_calls,
      ms: row.latency_ms,
      reason: row.reason,
    })),
  )
  console.log(
    'Task successes (orders + clarifications)',
    summary.task_successes + '/' + summary.cases,
    summary.task_success_pct + '%',
  )
  console.log(
    'Expectations met (also counts expected refusals)',
    summary.expectations_met + '/' + summary.cases,
    summary.expectations_met_pct + '%',
  )
  console.log('Outcomes', summary.outcomes)
  console.log(
    'Cases with constraint violations',
    summary.cases_with_violations,
    summary.constraint_violation_pct + '%',
  )
  console.log('Average planner tool calls', summary.mean_tool_calls)
  console.log('End-to-end chat latency per case (ms)', summary.latency_ms)
  console.log('External inference cost ₹0 (local planner). Full results in eval/results.json')
  if (summary.outcomes.failure || summary.cases_with_violations) process.exitCode = 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
