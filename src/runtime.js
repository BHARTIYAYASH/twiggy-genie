import { randomUUID, timingSafeEqual } from 'node:crypto'
import { check, digest, Problem } from './db.js'

// Bounded, process-local data only. Never store request bodies or query strings.
export function telemetry(secret) {
  const started = Date.now()
  const requests = { total: 0, active: 0, peak: 0, errors: 0, rateLimited: 0 }
  const tools = Object.create(null)
  const language = { attempts: 0, interpreted: 0, fallback: 0, disagreements: 0, totalMs: 0 }
  const recent = []
  function record(kind, code, ms, id) {
    if (recent.length >= 100) recent.shift()
    recent.push({ at: new Date().toISOString(), kind, code, ms: Math.round(ms), request_id: id })
  }
  function start(res) {
    const id = randomUUID()
    const before = performance.now()
    res.setHeader('X-Request-Id', id)
    res.setHeader('X-Genie-Version', '3')
    requests.total++
    requests.peak = Math.max(requests.peak, ++requests.active)
    res.once('close', () => {
      requests.active--
      if (res.statusCode >= 400 || !res.writableFinished) {
        requests.errors++
        if (res.statusCode === 429) requests.rateLimited++
        record(
          'http',
          res.writableFinished ? res.statusCode : 'interrupted',
          performance.now() - before,
          id,
        )
      }
    })
    return id
  }
  function observe(service, id) {
    return {
      invoke(owner, name, args) {
        const time = performance.now()
        const stat = (tools[name] ??= { ok: 0, blocked: 0, errors: 0, totalMs: 0, maxMs: 0 })
        let code = 'OK'
        try {
          const result = service.invoke(owner, name, args)
          stat.ok++
          return result
        } catch (e) {
          code = e instanceof Problem ? e.code : 'SERVER'
          if (e instanceof Problem) stat.blocked++
          else stat.errors++
          throw e
        } finally {
          const elapsed = performance.now() - time
          stat.totalMs += elapsed
          stat.maxMs = Math.max(stat.maxMs, elapsed)
          record(name, code, elapsed, id)
        }
      },
    }
  }
  function inference({ status, ms, agreement }) {
    language.attempts++
    language[status === 'interpreted' ? 'interpreted' : 'fallback']++
    if (agreement === false) language.disagreements++
    language.totalMs += ms
  }
  function read(key) {
    check(
      secret?.length >= 32 &&
        key &&
        timingSafeEqual(Buffer.from(digest(key)), Buffer.from(digest(secret))),
      'FORBIDDEN',
      'Operations access required.',
      403,
    )
    return {
      uptimeSeconds: Math.floor((Date.now() - started) / 1000),
      requests,
      tools,
      language,
      recent,
    }
  }
  return { start, observe, inference, read }
}

// One poll clock for the process and one snapshot per changed account.
// Backpressured clients wait for the next tick and receive a complete state.
export function subscriptions(db, service, limit) {
  const groups = new Map()
  let active = 0
  function tick() {
    for (const [owner, group] of groups) {
      try {
        let version, snapshot
        for (const client of group) {
          const { res, token, send, sessionTag } = client
          try {
            db.owner(token)
            if (res.writableNeedDrain) continue
            version ??= service.version(owner)
            if (client.previous !== version) {
              snapshot ??= { cart: service.cart(owner), orders: service.history(owner) }
              send('state', { ...snapshot, session_tag: sessionTag() })
              client.previous = version
              client.lastSent = Date.now()
            } else if (Date.now() - client.lastSent >= 15000) {
              res.write(': keepalive\n\n')
              client.lastSent = Date.now()
            }
          } catch {
            res.end()
          }
        }
      } catch {
        for (const { res } of group) res.end()
      }
    }
  }
  const timer = setInterval(tick, 1500).unref()
  function open(owner, token, res, stream, sessionTag) {
    const group = groups.get(owner) ?? new Set()
    check(
      group.size < limit && active < 2000,
      'RATE',
      'Too many live views. Close another tab and reconnect.',
      429,
    )
    const version = service.version(owner)
    const payload = {
      cart: service.cart(owner),
      orders: service.history(owner),
      session_tag: sessionTag(),
    }
    const client = { res, token, sessionTag, send: stream(), previous: version, lastSent: Date.now() }
    active++
    group.add(client)
    groups.set(owner, group)
    res.on('close', () => {
      active--
      group.delete(client)
      if (!group.size) groups.delete(owner)
    })
    client.send('state', payload)
  }
  function stop() {
    clearInterval(timer)
    for (const clients of groups.values()) for (const { res } of clients) res.end()
  }
  return { open, stop, stats: () => ({ streams: active, accounts: groups.size }) }
}

export function rateLimiter() {
  const rates = new Map()
  function prune() {
    const now = Date.now()
    for (const [key, bucket] of rates) if (bucket.end <= now) rates.delete(key)
  }
  function limit(key, max) {
    const bucket = rates.get(key)
    if (!bucket || bucket.end <= Date.now()) {
      check(bucket || rates.size < 50000, 'RATE', 'Service busy. Try again shortly.', 429)
      rates.set(key, { end: Date.now() + 60000, count: 1 })
    } else check(++bucket.count <= max, 'RATE', 'Too many requests. Please wait a minute.', 429)
  }
  return { limit, prune }
}
