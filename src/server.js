import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { z } from 'zod'
import { database, signup, login, profileSchema, check, Problem, digest, strictestDiet, normalize } from './db.js'
import { commerce } from './commerce.js'
import { tools, handleMcp, withClient } from './protocol.js'
import { respond, suggestions } from './genie.js'
import { createIntentInterpreter } from './interpreter.js'

const auth = z.strictObject({
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(10).max(128),
})
const staticFiles = new Map(
  Object.entries({
    '/': 'text/html',
    '/app.js': 'text/javascript',
    '/app.css': 'text/css',
    '/food.jpg': 'image/jpeg',
    '/inter.woff2': 'font/woff2',
    '/fraunces.woff2': 'font/woff2',
    '/fraunces-license.txt': 'text/plain',
    '/genie.svg': 'image/svg+xml',
    '/inter-license.txt': 'text/plain',
  }).map(([path, type]) => [
    path,
    { type, file: new URL('../public' + (path === '/' ? '/index.html' : path), import.meta.url) },
  ]),
)
async function bodyOf(req) {
  if (req.method !== 'POST') return {}
  check(
    req.headers['content-type']?.split(';')[0].trim() === 'application/json',
    'TYPE',
    'Use application/json.',
    415,
  )
  let length = 0,
    parts = []
  for await (const chunk of req) {
    length += chunk.length
    check(length <= 32768, 'SIZE', 'Request too large.', 413)
    parts.push(chunk)
  }
  try {
    return JSON.parse(Buffer.concat(parts).toString() || '{}')
  } catch {
    throw new Problem('JSON', 'Invalid JSON.')
  }
}
function tokenOf(req) {
  const bearer = req.headers.authorization
  return bearer
    ? bearer.match(/^Bearer ([A-Za-z0-9_-]+)$/i)?.[1]
    : req.headers.cookie?.match(/(?:^|;\s*)tg=([A-Za-z0-9_-]+)/)?.[1]
}
export function app({
  path = process.env.DB_PATH || 'twiggy.sqlite',
  stepMs = Number(process.env.STEP_MS || 15000),
  now,
  interpreter = createIntentInterpreter(),
} = {}) {
  const db = database(path),
    service = commerce(db, { stepMs, now })
  const conversations = new Map(),
    busy = new Set(),
    rates = new Map()
  const cleanup = setInterval(() => {
    db.prune()
    for (const [id, state] of conversations)
      if (state.time < Date.now() - 1800000) conversations.delete(id)
    for (const [key, rate] of rates) if (rate.end < Date.now()) rates.delete(key)
  }, 60000).unref()
  let hashing = 0
  function limit(key, max) {
    const bucket = rates.get(key)
    if (!bucket || bucket.end < Date.now()) rates.set(key, { end: Date.now() + 60000, count: 1 })
    else check(++bucket.count <= max, 'RATE', 'Too many requests. Please wait a minute.', 429)
  }
  const server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'; form-action 'self'",
    )
    const json = (out, status = 200) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify(out))
    }
    const stream = () => {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'X-Accel-Buffering': 'no',
      })
      return (event, payload) =>
        res.write('event: ' + event + '\ndata: ' + JSON.stringify(payload) + '\n\n')
    }
    try {
      const url = new URL(req.url, 'http://localhost'),
        path = url.pathname,
        post = req.method === 'POST',
        get = req.method === 'GET'
      const { origin, host } = req.headers
      const allowed = [
        process.env.PUBLIC_ORIGIN,
        ...(process.env.ALLOWED_ORIGINS || '').split(','),
      ].filter(Boolean)
      if (process.env.RAILWAY_PUBLIC_DOMAIN) allowed.push('https://' + process.env.RAILWAY_PUBLIC_DOMAIN)
      if (/^((127\.0\.0\.1|localhost|\[::1\])(:\d+)?)$/.test(host)) allowed.push('http://' + host)
      check(!origin || allowed.includes(origin), 'ORIGIN', 'Origin not allowed.', 403)
      if (get && staticFiles.has(path)) {
        const { type, file } = staticFiles.get(path),
          data = readFileSync(file)
        res.writeHead(200, {
          'Content-Type': type + (type.startsWith('text/') ? '; charset=utf-8' : ''),
        })
        return res.end(data)
      }
      if (get && path === '/health')
        return json({ status: 'ok', revision: process.env.GENIE_COMMIT?.slice(0, 12) })
      const cookie = (token) =>
        res.setHeader(
          'Set-Cookie',
          'tg=' +
            token +
            '; HttpOnly; SameSite=Strict; Path=/; Max-Age=' +
            (token ? 86400 : 0) +
            (process.env.NODE_ENV === 'production' || req.headers['x-forwarded-proto'] === 'https'
              ? '; Secure'
              : ''),
        )
      const ip = req.socket.remoteAddress
      if (post && ['/api/eval/token', '/api/guest'].includes(path)) {
        limit('new' + ip, 180)
        const token = db.create(profileSchema.parse(await bodyOf(req)))
        if (path === '/api/eval/token') return json({ token })
        cookie(token)
        return json({ ok: true })
      }
      if (post && ['/api/signup', '/api/login'].includes(path)) {
        limit('auth' + ip, 18)
        const body = await bodyOf(req)
        const register = path === '/api/signup'
        const { email, password, profile } = (
          register ? auth.extend({ profile: profileSchema }) : auth
        ).parse(body)
        // Admission and increment must be adjacent after all awaited work.
        check(hashing < 2, 'BUSY', 'Try again in a few seconds.', 429)
        hashing++
        try {
          cookie(
            register ? await signup(db, profile, email, password) : await login(db, email, password),
          )
        } finally {
          hashing--
        }
        return json({ ok: true })
      }
      const token = tokenOf(req)
      if (path === '/mcp') check(req.headers.authorization, 'AUTH', 'Bearer required.', 401)
      const owner = db.owner(token)
      if (path === '/mcp') {
        if (!post) {
          res.writeHead(405, { Allow: 'POST' })
          return res.end()
        }
        return await handleMcp(req, res, await bodyOf(req), service, owner)
      }
      if (get && path === '/api/me') {
        const profile = db.profile(owner), cart = service.cart(owner)
        const rules = cart.request_restrictions
        const effectiveProfile = {
          ...profile, diet: strictestDiet(profile.diet, rules?.diet),
          allergens: normalize([...profile.allergens, ...(rules?.exclude_allergens || [])]),
          budget: Math.max(0, cart.budget - cart.total),
        }
        return json({
          profile,
          assisted_planner: !!interpreter,
          ideas: suggestions(effectiveProfile),
          email: db.get('SELECT email FROM users WHERE id=?', owner).email,
          cart,
          usual: service.usual(owner),
          mcp_connected: !!db.get('SELECT 1 FROM client_keys k JOIN sessions s ON s.hash=k.hash WHERE k.owner=? AND s.expires>?', owner, Date.now()),
          orders: service.history(owner),
        })
      }
      if (post && ['/api/mcp/token', '/api/mcp/revoke'].includes(path)) {
        await bodyOf(req)
        check(
          !req.headers.authorization &&
            db.get('SELECT email FROM users WHERE id=?', owner)?.email &&
            !db.get('SELECT 1 FROM client_keys WHERE hash=?', digest(token)),
          'SESSION',
          'Use your signed-in browser to manage connections.',
          403,
        )
        return json(db.clientKey(owner, path.endsWith('/token')))
      }
      if (post && path === '/api/logout') {
        check(!busy.has(owner), 'BUSY', 'Wait for the current reply.', 409)
        db.run('DELETE FROM sessions WHERE hash=?', digest(token))
        conversations.delete(owner)
        cookie('')
        return json({ ok: true })
      }
      if (post && path === '/api/profile') {
        const profile = profileSchema.parse(await bodyOf(req))
        check(db.owner(token) === owner, 'AUTH', 'Please sign in again.', 401)
        check(!busy.has(owner), 'BUSY', 'Wait for the current reply.', 409)
        const updated = service.changeProfile(owner, profile)
        conversations.delete(owner)
        return json(updated)
      }
      if (post && ['/api/chat/reset', '/api/cart/reset-cap', '/api/cart/clear'].includes(path)) {
        const home = path === '/api/chat/reset'
        const args = (home ? z.strictObject({}) : z.strictObject({ expected_revision: z.int().nonnegative() }))
          .parse(await bodyOf(req))
        check(db.owner(token) === owner, 'AUTH', 'Please sign in again.', 401)
        check(!busy.has(owner), 'BUSY', 'Wait for the current reply.', 409)
        const cart = service.reset(owner, home ? 'home' : path.split('/').at(-1), args.expected_revision)
        conversations.delete(owner)
        return json(home ? { cart, orders: service.history(owner), usual: service.usual(owner) } : cart)
      }
      if (post && path.startsWith('/api/group/')) {
        const action = z
          .enum(['create', 'revoke', 'add', 'menu'])
          .parse(path.slice('/api/group/'.length))
        const args = z
          .strictObject({
            invite: z.string().length(43).optional(),
            dish_id: z
              .string()
              .regex(/^D\d{4}$/)
              .optional(),
          })
          .parse(await bodyOf(req))
        limit('invite' + owner, 60)
        return json(service.group(owner, action, args))
      }
      if (get && path === '/api/orders') return json({ orders: service.history(owner) })
      if (get && path === '/api/events') {
        const send = stream()
        let previous = ''
        const update = () => {
          try {
            db.owner(token)
            const cart = service.cart(owner),
              orders = service.history(owner)
            const key = cart.revision + '|' + orders.map((o) => o.order_id + o.status).join()
            if (key !== previous) send('state', { cart, orders, usual: service.usual(owner) })
            else res.write(': keepalive\n\n')
            previous = key
          } catch {
            res.end()
          }
        }
        const timer = setInterval(update, 1500)
        res.on('close', () => clearInterval(timer))
        update()
        return
      }
      if (post && path === '/api/chat') {
        limit('chat' + owner, 60)
        const { message, allow_external_inference } = z
          .strictObject({ message: z.string().trim().min(1).max(1000), allow_external_inference: z.boolean().default(false) })
          .parse(await bodyOf(req))
        check(!busy.has(owner), 'BUSY', 'Wait for the current reply.', 409)
        busy.add(owner)
        const send = stream()
        const state = conversations.get(owner) || {}
        state.time = Date.now()
        conversations.set(owner, state)
        try {
          const endpoint = 'http://127.0.0.1:' + server.address().port + '/mcp'
          const answer = await withClient(
            endpoint,
            token,
            (t) => send('tool', t),
            (call) => respond(message, state, db.profile(owner), call, allow_external_inference ? interpreter : undefined),
          )
          // MCP traces stream as the tools finish. A deterministic reply is
          // returned immediately rather than artificially delayed in chunks.
          send('delta', answer.text)
          send('done', { ...answer, cart: service.cart(owner), orders: service.history(owner), usual: service.usual(owner) })
        } catch (error) {
          if (!(error instanceof Problem)) console.error(error)
          send('error', {
            message:
              error instanceof Problem
                ? error.message
                : 'Could not finish this request. Check your cart before trying again.',
          })
        } finally {
          busy.delete(owner)
          res.end()
        }
        return
      }
      const name = path.startsWith('/api/') ? path.slice(5) : ''
      if (post && Object.hasOwn(tools, name)) {
        const args = tools[name].inputSchema.parse(await bodyOf(req))
        return json(service.invoke(owner, name, args))
      }
      throw new Problem('NOT_FOUND', 'Unknown endpoint.', 404)
    } catch (e) {
      if (res.headersSent) {
        res.end()
        return
      }
      if (e instanceof z.ZodError)
        return json(
          { code: 'INPUT', message: e.issues.map((i) => i.path.join('.') + ' ' + i.message).join(', ') },
          400,
        )
      if (e instanceof Problem) {
        if (e.status === 401) res.setHeader('WWW-Authenticate', 'Bearer realm="Twiggy"')
        return json({ code: e.code, message: e.message }, e.status)
      }
      console.error(e)
      json({ code: 'SERVER', message: 'Unexpected server error.' }, 500)
    }
  })
  server.on('close', () => {
    clearInterval(cleanup)
    db.close()
  })
  return server
}
if (import.meta.main) {
  const port = Number(process.env.PORT || 3000)
  app().listen(port, process.env.HOST || '127.0.0.1', () =>
    console.log('Genie listening on port ' + port),
  )
}
