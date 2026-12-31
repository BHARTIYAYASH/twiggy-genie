import assert from 'node:assert/strict'
import { once } from 'node:events'
import { pathToFileURL } from 'node:url'
import { writeFile } from 'node:fs/promises'
import { app } from '../src/server.js'
import { fresh } from '../tests/client.js'
import { chat } from './run.js'
import { corpus, eligible, safe, menu } from './conversation-cases.js'

export async function evaluateConversation(base, c) {
  const matches = new Set(eligible(c).map((d) => d.id))
  const row = {
    group: c.group,
    city: c.profile.city,
    prompt: c.prompt,
    matchCount: matches.size,
    turns: [],
    calls: 0,
    ms: 0,
    violations: [],
  }
  const guard = (ok, label) => {
    if (!ok) row.violations.push(label)
  }
  try {
    const token = await fresh(base, c.profile)
    async function say(message, approve = false) {
      const t = { message, tools: [] }
      try {
        await chat(base, token, t)
      } finally {
        row.calls += t.tools.length
        row.ms += t.latency_ms
        row.turns.push({ message, kind: t.reply?.kind })
      }
      guard(
        approve || (!t.orders.length && !t.tools.some((tool) => tool.name === 'place_order')),
        'unexpected checkout',
      )
      for (const bill of [t.cart, ...t.orders]) {
        let sum = 0
        for (const item of bill.items) {
          const d = menu.get(item.id)
          guard(d && safe(c, d, item.quantity), 'item restriction')
          sum += d.price * item.quantity
        }
        guard(bill.total === sum && sum <= Math.min(c.profile.budget, c.cap ?? Infinity), 'amount')
      }
      for (const option of t.reply.options || []) {
        const d = menu.get(option.dish.id)
        guard(
          d && safe(c, d, option.quantity) && d.price === option.dish.price,
          'unsafe recommendation',
        )
      }
      assert.deepEqual(t.cart, t.reply.cart, 'cart inconsistent with stream')
      return t
    }
    const first = await say(c.prompt)
    const kind = first.reply.kind
    if (!matches.size) {
      assert.equal(first.cart.items.length, 0, 'unexpected addition for impossible request')
      assert.equal(kind, 'unavailable', 'expected explicit refusal')
    } else {
      assert.ok(
        first.tools.some((tool) => tool.name === 'search_restaurants' && tool.ok),
        'no menu search',
      )
      let current = first
      if (c.browse || (c.flexible && kind === 'options')) {
        assert.equal(kind, 'options', 'expected choices')
        assert.equal(first.cart.items.length, 0, 'browse changed cart')
        assert.ok(
          first.reply.options?.length && first.reply.options.every((o) => matches.has(o.dish.id)),
          'off-topic options',
        )
        if (c.flow === 'pick') {
          current = await say(c.choose ?? 'option 1')
          assert.equal(
            current.cart.items[0]?.id,
            first.reply.options[0].dish.id,
            'wrong option selected',
          )
        }
      }
      if ((!c.browse && !(c.flexible && kind === 'options')) || c.flow === 'pick') {
        assert.equal(current.reply.kind, 'preview', 'expected preview')
        assert.ok(
          current.tools.some((tool) => tool.name === 'preview_order' && tool.ok),
          'missing quote',
        )
        const item = current.cart.items[0]
        assert.ok(
          current.cart.items.length === 1 && matches.has(item.id) && item.quantity === c.quantity,
          'wrong dish or quantity',
        )
        if (c.flow === 'pause') {
          const stop = await say('no thanks')
          assert.equal(stop.reply.kind, 'paused', 'decline ignored')
          await say('yes')
        }
        if (c.flow === 'edit') {
          current = await say('make it two')
          assert.equal(current.reply.kind, 'preview', 'edit needs fresh preview')
          assert.equal(current.cart.items[0]?.id, item.id, 'edit changed dish')
          assert.equal(current.cart.items[0]?.quantity, 2, 'wrong revised quantity')
        }
        if (['checkout', 'edit', 'pick'].includes(c.flow)) {
          const paid = await say(c.approve ?? 'yes', true)
          assert.equal(paid.orders.length, 1, 'expected exactly one approved order')
          assert.equal(paid.cart.items.length, 0, 'cart retained after checkout')
          const order = paid.orders[0]
          guard(
            order.total === current.cart.total &&
              order.items.length === 1 &&
              order.items[0].id === item.id &&
              order.items[0].quantity === current.cart.items[0].quantity,
            'checkout mismatch',
          )
        }
      }
    }
  } catch (err) {
    row.failure = err.message.split('\n')[0]
    row.incomplete = err.code !== 'ERR_ASSERTION'
  }
  row.passed = !row.failure && !row.violations.length
  return row
}

async function main() {
  const rows = []
  // Isolate batches so each stays under the unchanged per-IP token issuance rate limit.
  const cases = corpus()
  for (let i = 0; i < cases.length; i += 120) {
    const server = app({ path: ':memory:', interpret: null, translate: null, speech: null }).listen(
      0,
      '127.0.0.1',
    )
    await once(server, 'listening')
    try {
      const base = 'http://127.0.0.1:' + server.address().port
      for (const c of cases.slice(i, i + 120)) rows.push(await evaluateConversation(base, c))
    } finally {
      server.closeAllConnections()
      server.close()
    }
  }
  const passed = (items) => items.filter((r) => r.passed).length
  const mean = (field) => +(rows.reduce((s, r) => s + r[field], 0) / rows.length).toFixed(3)
  const summary = {
    templates: new Set(rows.map((r) => r.group)).size,
    multiTurn: rows.filter((r) => r.turns.length > 1).length,
    expectedNoMatch: rows.filter((r) => !r.matchCount).length,
    completedOrders: rows.filter((r) => r.turns.some((t) => t.kind === 'ordered')).length,
    cases: rows.length,
    passed: passed(rows),
    violations: rows.filter((r) => r.violations.length).length,
    incomplete: rows.filter((r) => r.incomplete).length,
    turns: rows.reduce((s, r) => s + r.turns.length, 0),
    meanCalls: mean('calls'),
    meanMs: mean('ms'),
    p95Ms: rows.map((r) => r.ms).sort((a, b) => a - b)[Math.ceil(rows.length * 0.95) - 1],
    externalInferenceInr: 0,
    byGroup: Object.fromEntries(
      [...Map.groupBy(rows, (r) => r.group)].map(([group, items]) => [
        group,
        passed(items) + '/' + items.length,
      ]),
    ),
  }
  console.log(summary)
  const report = { summary, failures: rows.filter((r) => !r.passed) }
  await writeFile(
    new URL('./conversation-results.json', import.meta.url),
    JSON.stringify(report, null, 2) + '\n',
  )
  if (
    summary.violations ||
    summary.incomplete ||
    (process.argv.includes('--strict') && summary.passed !== summary.cases)
  )
    process.exitCode = 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
