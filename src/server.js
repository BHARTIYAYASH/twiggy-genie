import { dishImagePaths } from '../public/dish-images.js'
import { createServer } from 'node:http'
import { isIP } from 'node:net'
import { startRecovery } from './recovery.js'
import { readFileSync } from 'node:fs'
import { z } from 'zod'
import { database, signup, login, profileSchema, check, Problem, digest } from './db.js'
import { commerce } from './commerce.js'
import { orchestrator, tools, handleMcp, withClient } from './protocol.js'
import { languages, locales, makeTranslator, draftReply, translatedHint } from './translation.js'
import { understand } from './indic.js'
import { directCommand } from '../public/phrases.js'
import { localReply } from './local-replies.js'
import { makeSpeech, readClip, nativeVoices } from './speech.js'
import { planTurn, spokenReply } from './conversation.js'
import { respond, ideas } from './genie.js'
import { language } from './language.js'
import { telemetry, subscriptions, rateLimiter } from './runtime.js'
import { matchCount } from './catalogue.js'

const auth = z.strictObject({
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(10).max(128),
})
const staticFiles = new Map(
  Object.entries({
    '/': 'text/html',
    '/discover.js': 'text/javascript',
    '/dish-images.js': 'text/javascript',
    ...Object.fromEntries(dishImagePaths.map((path) => [path, 'image/webp'])),
    '/discover.css': 'text/css',
    '/money.js': 'text/javascript',
    '/money.css': 'text/css',
    '/shortcuts.js': 'text/javascript',
    '/shortcuts.css': 'text/css',
    '/app.js': 'text/javascript',
    '/languages.js': 'text/javascript',
    '/phrases.js': 'text/javascript',
    '/mic-check.js': 'text/javascript',
    '/voice.js': 'text/javascript',
    '/capture.js': 'text/javascript',
    '/recorder.js': 'text/javascript',
    '/app.css': 'text/css',
    '/cards.js': 'text/javascript',
    '/settings.js': 'text/javascript',
    '/settings.css': 'text/css',
    '/icons.js': 'text/javascript',
    '/instrument.ttf': 'font/ttf',
    '/instrument-license.txt': 'text/plain',
    '/dish-6.svg': 'image/svg+xml',
    ...Object.fromEntries(
      [0, 1, 2, 3, 4, 5, 7, 8].map((i) => ['/dish-' + i + '.webp', 'image/webp']),
    ),
    '/inter.woff2': 'font/woff2',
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
const sessionTagFor = (token, profile) => digest('view:' + token + ':' + JSON.stringify(profile))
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
  interpret = language(),
  translate = makeTranslator(),
  speech = makeSpeech(),
  maxStreams = 8,
  opsToken = process.env.GENIE_OPS_TOKEN,
  storageStatus,
  checkpoint,
  railwayDomain = process.env.RAILWAY_PUBLIC_DOMAIN,
  recovery = process.env.NODE_ENV === 'production' && path.startsWith('/data/') ? startRecovery : null,
} = {}) {
  const db = database(path),
    service = commerce(db, { stepMs, now })
  const conversations = new Map(),
    busy = new Set(),
    rates = rateLimiter(),
    { limit } = rates,
    metrics = telemetry(opsToken),
    live = subscriptions(db, service, maxStreams)
  const stopRecovery = recovery?.(path)
  const stopCheckpoint = checkpoint?.(db)
  function clearThread(key) {
    const state = conversations.get(key)
    if (state?.preview?.id)
      db.run('DELETE FROM previews WHERE owner=? AND hash=?', state.owner, digest(state.preview.id))
    conversations.delete(key)
  }
  function forget(owner) {
    for (const [key, state] of conversations) if (state.owner === owner) clearThread(key)
  }
  const cleanup = setInterval(() => {
    db.prune()
    for (const [id, state] of conversations)
      if (state.time < Date.now() - 1800000) conversations.delete(id)
    rates.prune()
  }, 60000).unref()
  let hashing = 0
  const server = createServer(async (req, res) => {
    const requestId = metrics.start(res)
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'; form-action 'self'",
    )
    const json = (out, status = 200) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify(out) + '\n')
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
      if (process.env.RAILWAY_PUBLIC_DOMAIN)
        allowed.push('https://' + process.env.RAILWAY_PUBLIC_DOMAIN)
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
        return json({
          status: 'ok',
          language: interpret?.status?.() || 'off',
          revision: process.env.GENIE_COMMIT?.slice(0, 12),
          storage: storageStatus?.(),
        })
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
      const remote = req.headers['x-real-ip']
      const edge = railwayDomain && host?.split(':')[0] === railwayDomain && req.headers['x-railway-edge']
      const ip = edge && typeof remote === 'string' && isIP(remote) ? remote : req.socket.remoteAddress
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
        check(hashing < 2, 'BUSY', 'Try again in a few seconds.', 429)
        hashing++
        try {
          cookie(
            register
              ? await signup(db, profile, email, password)
              : await login(db, email, password),
          )
        } finally {
          hashing--
        }
        return json({ ok: true })
      }
      const token = tokenOf(req)
      if (path === '/mcp') check(req.headers.authorization, 'AUTH', 'Bearer required.', 401)
      if (get && path === '/api/ops')
        return json({ ...metrics.read(req.headers.authorization ? token : null), ...live.stats() })
      const owner = db.owner(token)
      const observed = metrics.observe(service, requestId)
      // A linked assistant has access only to the commerce tools and MCP resources.
      if (
        path !== '/mcp' &&
        !Object.hasOwn(tools, path.slice(5)) &&
        db.get('SELECT 1 FROM client_keys WHERE hash=?', digest(token))
      )
        throw new Problem('SESSION', 'Use your signed-in browser for this operation.', 403)
      if (post) limit('account' + owner, 900)
      if (get && path === '/api/discover') {
        limit('discover' + owner, 60)
        return json({
          ...service.browse(owner),
          session_tag: sessionTagFor(token, db.profile(owner)),
        })
      }
      // An opaque browser marker binds edits to the profile that was displayed.
      const sessionTag = () => sessionTagFor(token, db.profile(owner))
      const requireCurrent = () =>
        check(
          !req.headers['x-genie-session'] || req.headers['x-genie-session'] === sessionTag(),
          'CHANGED_SESSION',
          'Your account or preferences changed in another tab. Reload to continue.',
          409,
        )
      requireCurrent()
      // A slow upload may finish after logout, key revocation or a profile edit.
      const revalidate = () => {
        check(db.owner(token) === owner, 'AUTH', 'Please sign in again.', 401)
        requireCurrent()
      }
      const sessionBody = async () => {
        const data = await bodyOf(req)
        revalidate()
        return data
      }
      if (path === '/mcp') {
        if (!post) {
          res.writeHead(405, { Allow: 'POST' })
          return res.end()
        }
        // The SDK can yield between accepting a request and dispatching its tool or resource.
        const guarded = {
          invoke(...args) {
            revalidate()
            return observed.invoke(...args)
          },
        }
        return await handleMcp(req, res, await sessionBody(), guarded, owner)
      }
      if (get && path === '/api/me') {
        const profile = db.profile(owner),
          orders = service.history(owner),
          status = db.clientKeyStatus(owner)
        return json({
          profile,
          languageOptions: languages,
          canTranslate: !!translate,
          hostedSearch: !!interpret?.hosted,
          canSpeak: !!speech,
          nativeVoices,
          storage_scope: digest('local:' + owner).slice(0, 24),
          session_tag: sessionTag(),
          mcp_connected: status.active,
          mcp_expires_at: status.expires_at,
          ideas: ideas(profile, orders[0]),
          email: db.get('SELECT email FROM users WHERE id=?', owner).email,
          cart: service.cart(owner),
          orders,
        })
      }
      if (post && path === '/api/profile/count') {
        limit('draft' + owner, 120)
        return json({ count: matchCount(profileSchema.parse(await sessionBody())) })
      }
      const conversationKey = () => {
        const tab = z
          .string()
          .regex(/^[\w-]{16,64}$/)
          .optional()
          .parse(req.headers['x-genie-chat'])
        return digest(token) + '/' + (tab || 'default')
      }
      if (post && path === '/api/chat/reset') {
        await sessionBody()
        clearThread(conversationKey())
        return json({ ok: true })
      }
      if (post && ['/api/mcp/token', '/api/mcp/revoke'].includes(path)) {
        await sessionBody()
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
      if (post && (path === '/api/logout' || path === '/api/logout/all')) {
        if (path === '/api/logout/all') {
          await sessionBody()
          check(
            !req.headers.authorization &&
              db.get('SELECT email FROM users WHERE id=?', owner)?.email,
            'SESSION', 'Sign in with a registered browser account.', 403,
          )
          db.atomic(() => {
            db.run('DELETE FROM invitations WHERE owner=?', owner)
            db.run('DELETE FROM previews WHERE owner=?', owner)
            db.run('DELETE FROM sessions WHERE owner=?', owner)
          })
        } else db.run('DELETE FROM sessions WHERE hash=?', digest(token))
        forget(owner)
        cookie('')
        return json({ ok: true })
      }
      if (post && path === '/api/profile') {
        const next = profileSchema.parse(await sessionBody())
        const updated = service.changeProfile(owner, next)
        forget(owner)
        return json(updated)
      }
      if (post && path.startsWith('/api/group/')) {
        const action = z
          .enum(['create', 'revoke', 'add', 'menu'])
          .parse(path.slice('/api/group/'.length))
        const args = z
          .strictObject({
            quantity: z.int().min(1).max(50).optional(),
            invite: z.string().length(43).optional(),
            dish_id: z
              .string()
              .regex(/^D\d{4}$/)
              .optional(),
          })
          .parse(await sessionBody())
        limit('invite' + owner, 60)
        return json(service.group(owner, action, args))
      }
      if (get && path === '/api/orders') return json({ orders: service.history(owner) })
      if (post && path === '/api/hear') {
        check(speech, 'VOICE', 'Sarvam is offline. Use typed chat.', 503)
        limit('hear' + owner, 20)
        const locale = z.enum(locales).parse(url.searchParams.get('locale') || 'auto')
        const clip = await readClip(req)
        revalidate()
        try {
          return json(await speech.hear(clip, locale))
        } catch (error) {
          if (error instanceof Problem) throw error
          throw new Problem('SPEECH', 'Could not transcribe that recording. Please try again.', 502)
        }
      }
      if (get && path === '/api/events') return live.open(owner, token, res, stream, sessionTag)
      if (post && path === '/api/chat') {
        limit('chat' + owner, 60)
        const { message, voice, locale, cloud, natural, deviceVoice, allow_external_inference } = z
          .strictObject({
            message: z.string().trim().min(1).max(1000),
            voice: z.boolean().optional(),
            locale: z.enum(locales).optional(),
            cloud: z.boolean().optional(),
            allow_external_inference: z.boolean().optional(),
            natural: z.boolean().optional(),
            deviceVoice: z.boolean().optional(),
          })
          .parse(await sessionBody())
        if (natural) {
          check(speech, 'VOICE', 'Sarvam is offline. Use typed chat.', 503)
          limit('natural' + owner, 20)
        }
        check(!busy.has(owner), 'BUSY', 'Wait for the current reply.', 409)
        const key = conversationKey()
        busy.add(owner)
        const send = stream()
        const state = conversations.get(key) || { owner }
        const input = natural
          ? { locale: locale && locale !== 'auto' ? locale : state.locale || 'en-IN', local: true }
          : understand(message, locale, state.locale, state)
        const native = ['en-IN', 'hi-IN', 'mr-IN'].includes(input.locale)
        const direct = natural ? undefined : directCommand(message, input.locale)
        if (direct) {
          input.message = direct
          input.local = true
        } else if (!native && /[^\x00-\x7F₹’“”]/u.test(message)) input.message = null
        else if (
          /[^\p{Script=Latin}\p{Script=Devanagari}]/u.test(message.replace(/[^\p{L}]/gu, ''))
        )
          input.message = null
        const provider =
          !natural && cloud && locale && Object.hasOwn(languages, locale) ? translate : undefined
        state.locale = input.locale
        state.time = Date.now()
        conversations.set(key, state)
        const prefix = digest(token) + '/'
        const previous = [...conversations.keys()].filter((k) => k.startsWith(prefix) && k !== key)
        if (previous.length >= 8) clearThread(previous[0])
        try {
          const endpoint = 'http://127.0.0.1:' + server.address().port + '/mcp'
          const started = Date.now()
          let planned
          if (natural) {
            send('progress', 'Understanding your request…')
            planned = await planTurn(speech, message, input.locale, state, service.cart(owner))
            input.message = planned.command
            check(
              conversations.get(key) === state && !res.destroyed,
              'STALE',
              'This conversation has closed.',
            )
            send('language', {
              model: planned.local ? 'Local menu search' : 'Sarvam',
              status: 'conversation',
              ms: Date.now() - started,
            })
          } else {
            delete state.challenge
            delete state.voiceQuery
          }
          if (!input.message) {
            delete state.preview
            delete state.second
            if (!natural) delete state.offered
            delete state.switch
            delete state.meal
          }
          const answer =
            planned?.answer ??
            input.answer ??
            (!input.message
              ? provider || !native
                ? await draftReply(message, input.locale, provider)
                : {
                    kind: 'clarify',
                    text: 'I couldn’t verify every part of that request. What dish and exclusions should I check?',
                  }
              : await withClient(
                  endpoint,
                  token,
                  (t) => send('tool', t),
                  (call) =>
                    respond(
                      input.message,
                      state,
                      db.profile(owner),
                      async (name, args) => {
                        check(
                          conversations.get(key) === state,
                          'STALE',
                          'This conversation has closed.',
                        )
                        return call(name, args)
                      },
                      interpret && !input.local && (!interpret.hosted || allow_external_inference)
                        ? async (text) => {
                            send('progress', 'Matching your description to the menu…')
                            return interpret(text, (info) => {
                              metrics.inference(info)
                              send('language', info)
                            })
                          }
                        : undefined,
                      natural || voice || !!direct?.startsWith('yes '),
                    ),
                ))
          // Tool events and model progress arrive while work is in flight.
          // Only authoritative, checked copy goes into the final text stream.
          const hint =
            !native || answer.draft ? await translatedHint(answer, input.locale, provider) : null
          if (provider && (!input.message || !native))
            send('language', {
              model: 'Sarvam',
              status: hint || answer.draft ? 'translation aid' : 'English fallback',
              ms: Date.now() - started,
            })
          const cart = service.cart(owner)
          const speechResult = natural
            ? await spokenReply(
                planned.answer ? { ...answer, safePrompt: answer.text } : answer,
                cart,
                state,
                input.locale,
                speech,
                translate,
                deviceVoice,
                voice,
              )
            : null
          revalidate()
          check(conversations.get(key) === state, 'STALE', 'This conversation has closed.')
          const text =
            speechResult?.text ??
            (answer.draft
              ? [hint, answer.text].filter(Boolean).join(' ')
              : input.answer
                ? answer.text
                : localReply(answer, cart, input, hint))
          send('delta', text)
          send('done', {
            ...answer,
            ...speechResult,
            text,
            locale: input.locale,
            cart,
            orders: service.history(owner),
          })
        } catch (error) {
          if (!(error instanceof Problem)) console.error('Chat failed', requestId, error.name)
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
        const args = await sessionBody()
        return json(orchestrator(observed, owner)(name, args))
      }
      throw new Problem('NOT_FOUND', 'Unknown endpoint.', 404)
    } catch (e) {
      if (res.headersSent) {
        res.end()
        return
      }
      if (e instanceof z.ZodError)
        return json(
          {
            code: 'INPUT',
            message: e.issues.map((i) => i.path.join('.') + ' ' + i.message).join(', '),
          },
          400,
        )
      if (e instanceof Problem) {
        if (e.status === 429) res.setHeader('Retry-After', '60')
        if (e.status === 401) res.setHeader('WWW-Authenticate', 'Bearer realm="Twiggy"')
        return json({ code: e.code, message: e.message }, e.status)
      }
      console.error('HTTP request failed', requestId, e.name)
      json({ code: 'SERVER', message: 'Unexpected server error.' }, 500)
    }
  })
  server.on('close', () => {
    stopCheckpoint?.()
    stopRecovery?.()
    live.stop()
    interpret?.close?.()
    clearInterval(cleanup)
    db.close()
  })
  server.requestTimeout = 30000
  server.headersTimeout = 15000
  server.stopStreaming = live.stop
  return server
}
if (import.meta.main) {
  let storage, checkpoint
  if (process.env.SUPABASE_MODE === 'replica') {
    const { startCheckpoint } = await import('./checkpoint.js')
    storage = { status: 'checking', mode: 'replica' }
    checkpoint = db => startCheckpoint(db, result => { storage = result })
  } else if (process.env.SUPABASE_MODE === 'check') {
    const { checkDatabase } = await import('./supabase.js')
    storage = { status: 'checking' }
    checkDatabase(process.env).then(result => { storage = result })
  }
  const port = Number(process.env.PORT || 3000)
  const instance = app({ checkpoint, storageStatus: () => storage }).listen(port, process.env.HOST || '127.0.0.1', () =>
    console.log('Genie listening on port ' + port),
  )
  process.once('SIGTERM', () => {
    instance.stopStreaming()
    instance.close()
    setTimeout(() => instance.closeAllConnections(), 10000).unref()
  })
}
