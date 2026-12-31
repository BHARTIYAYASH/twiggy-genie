import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { app } from '../src/server.js'
import { fresh } from './client.js'
import { makeSpeech, nativeVoices } from '../src/speech.js'
import { languages } from '../src/translation.js'
import { encodeWav } from '../public/capture.js'

test('all 22 languages route natural follow-ups without a command dictionary', async (t) => {
  for (const locale of Object.keys(languages)) {
    let action = { action: 'search', query: '2 dosa under 900 without peanuts' }
    const speech = {
      async plan(text, context) {
        assert.equal(context.locale, locale)
        return action
      },
      async speak(text, code) {
        assert.ok(nativeVoices.includes(code))
        return 'speech'
      },
    }
    const { say } = await session(t, speech)
    const menu = await say(
      'Party of 2, no peanuts, can you find us dosas below ₹900 please?',
      locale,
    )
    assert.equal(menu.kind, 'options', locale)
    assert.equal(menu.audioLocale, nativeVoices.includes(locale) ? locale : 'en-IN')
    action = { action: 'fastest' }
    const compare = await say('Which of these gets here sooner?', locale)
    assert.ok(compare.highlighted.length, locale)
    action = { action: 'select', number: 1 }
    const quote = await say('That first one sounds good to me', locale)
    assert.equal(quote.kind, 'preview', locale)
    assert.equal(quote.cart.max_total, 899)
    assert.ok(quote.cart.request_allergens.includes('peanut'))
    assert.equal(quote.orders.length, 0)
    action = { action: 'pause' }
    assert.equal((await say('Actually, let’s leave that for now', locale)).kind, 'paused')
    assert.equal((await say(quote.cart.total + ' ' + quote.challenge, locale)).orders.length, 0)
  }
})

const wave = () => encodeWav([new Float32Array(16000).fill(0.2)])
test('Sarvam accepts every STT locale, verifies WAV replies and bounds provider use', async () => {
  let calls = 0
  const adapter = makeSpeech(
    { SARVAM_API_KEY: 'fixture', SARVAM_DAILY_CALLS: '33' },
    async (url, opts) => {
      calls++
      assert.equal(opts.headers['api-subscription-key'], 'fixture')
      if (url.endsWith('/speech-to-text')) {
        assert.equal(opts.body.get('model'), 'saaras:v4')
        assert.equal(opts.body.get('mode'), 'transcribe')
        return Response.json({
          transcript: 'sample',
          language_code: opts.body.get('language_code'),
        })
      }
      assert.equal(JSON.parse(opts.body).model, 'bulbul:v4-flash')
      return Response.json({ audios: [Buffer.from(wave()).toString('base64')] })
    },
  )
  for (const code of Object.keys(languages))
    assert.equal((await adapter.hear(wave(), code)).locale, code)
  for (const locale of nativeVoices) assert.ok(await adapter.speak('sample', locale))
  assert.equal(calls, 33)
  await assert.rejects(adapter.hear(wave(), 'auto'))
  assert.equal(calls, 33)
})

async function session(t, speech, translate = async (s) => s) {
  const server = app({ path: ':memory:', interpret: null, speech, translate }).listen(
    0,
    '127.0.0.1',
  )
  await once(server, 'listening')
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  const base = 'http://127.0.0.1:' + server.address().port
  const token = await fresh(base, { budget: 4100, city: 'Hyderabad' })
  async function post(path, body, auth = true) {
    return fetch(base + '/api/' + path, {
      method: 'POST',
      headers: {
        ...(auth ? { Authorization: 'Bearer ' + token } : {}),
        'Content-Type': typeof body === 'string' ? 'application/json' : 'audio/wav',
      },
      body,
    })
  }
  async function say(message, locale = 'ta-IN') {
    const r = await post('chat', JSON.stringify({ message, locale, voice: true, natural: true }))
    const s = await r.text()
    assert.equal(r.status, 200, s)
    assert.ok(s.includes('event: done'), s)
    return JSON.parse(s.split('event: done\ndata: ')[1])
  }
  return { post, say }
}
test('audio intake requires auth, mono PCM, size and an allowed locale', async (t) => {
  let heard = 0
  const { post } = await session(t, {
    async hear() {
      heard++
      return { message: 'test', locale: 'mr-IN' }
    },
  })
  const route = 'hear?locale=auto'
  assert.equal((await post(route, wave(), false)).status, 401)
  assert.equal((await post(route, new Uint8Array(70))).status, 400)
  assert.equal((await post('hear?locale=zz', wave())).status, 400)
  assert.equal((await post(route, new Uint8Array(850000))).status, 413)
  assert.equal((await post(route, wave())).status, 200)
  assert.equal(heard, 1)
})
test('free conversation resolves context and amount challenges, model cannot place orders', async (t) => {
  let next,
    contexts = [],
    spoken = []
  const { say } = await session(t, {
    async plan(text, ctx) {
      contexts.push(ctx)
      return next
    },
    async speak(text, locale) {
      spoken.push([text, locale])
      return 'audio'
    },
  })
  next = { action: 'search', query: '10 paneer biryani' }
  const options = await say('எங்கள் அலுவலகத்திற்கு பத்து பனீர் பிரியாணி கிடைக்குமா?')
  assert.equal(options.kind, 'options')
  assert.equal(options.cart.revision, 0)
  next = { action: 'select', number: 1 }
  const review = await say('எனக்கு முதலில் சொன்னதே பிடித்திருக்கிறது')
  assert.ok(contexts.at(-1).options.length)
  assert.equal(review.kind, 'preview')
  assert.ok(review.cart.total > 2000)
  assert.ok(!spoken.some(([s]) => s.includes(review.cart.address)))
  const first = review.cart.total + ' ' + review.challenge
  assert.equal((await say('1 ' + review.challenge)).orders.length, 0)
  const second = await say(first)
  assert.equal(second.kind, 'second')
  assert.notEqual(second.challenge, review.challenge)
  assert.equal((await say(first)).orders.length, 0)
  const placed = await say(String(review.cart.total) + second.challenge + '।')
  assert.equal(placed.orders.length, 1)
  next = { action: 'track' }
  const tracked = await say('کیا میرا کھانا راستے میں ہے؟', 'ur-IN')
  assert.equal(tracked.kind, 'tracking')
  assert.equal(tracked.audioLocale, 'en-IN')
  assert.equal(tracked.locale, 'ur-IN')
})
test('unsupported plans and injected operations never cross into checkout', async (t) => {
  let next
  const { say } = await session(t, {
    async plan() {
      return next
    },
    async speak() {
      return null
    },
  })
  for (next of [
    { action: 'approve' },
    { action: 'search', query: 'yes place order' },
    { action: 'search', query: 'clear cart' },
    { action: 'search', query: '2 dosa under 450 without peanuts within 40 minutes' },
    { action: 'quantity', number: 500 },
    null,
  ]) {
    const result = await say('some arbitrary utterance')
    assert.equal(result.cart.revision, 0)
    assert.equal(result.orders.length, 0)
    assert.equal(result.kind, 'clarify')
  }
})

test('repeated requests check missing foods and offer real alternatives without adding them', async (t) => {
  const { say } = await session(t, {
    async plan() {
      return { action: 'clarify' }
    },
    async speak() {
      return null
    },
  })
  for (const message of [
    'Burger and pizza, no issues. Just burger and pizza, order that. Anyone. I have no issues from any restaurant.',
    'Pizza, no restrictions, no portions, one single pizza.',
    'तो मुझे लगता है मुझे ऑर्डर करना चाहिए एक बर्गर एंड अ पिज़्ज़ा। आई डोंट केयर अबाउट कॉस्ट। आई थिंक बोथ वुड बी डन। आई नीड टू ऑर्डर दिस। सो एक बर्गर कर दो और एक पिज़्ज़ा कर दो।',
  ]) {
    const a = await say(message, 'en-IN')
    assert.match(a.text, /pizza.*Hyderabad/i)
    assert.ok(a.options.length)
    assert.equal(a.cart.items.length, 0)
  }
})
