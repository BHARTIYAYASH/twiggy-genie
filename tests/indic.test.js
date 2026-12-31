import test from 'node:test'
import { languages } from '../src/translation.js'
import { directCommand, phrases } from '../public/phrases.js'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { app } from '../src/server.js'
import { fresh } from './client.js'

test('a dish word inside a restaurant name stays part of the venue in web chat', async (t) => {
  const say = await agent(t)
  const preview = await say('order a vegetarian dosa from Chaat Hub 1, no peanuts')
  assert.equal(preview.kind, 'preview', preview.text)
  assert.equal(preview.cart.restaurant, 'Chaat Hub 1')
  assert.deepEqual(preview.cart.request_allergens, ['peanut'])
  assert.equal(preview.orders.length, 0)
})

test('Tamil spoken menu to tracking uses real offers, edits, native numerals and exact approvals', async (t) => {
  const send = await agent(t)
  const say = (message) => send(message, { locale: 'ta-IN', voice: true })
  const menu = await say('உணவுப் பட்டியல்')
  assert.equal(menu.kind, 'options', menu.text)
  const cheap = await say('எது மலிவானது?')
  assert.deepEqual(cheap.options, menu.options)
  assert.ok(cheap.highlighted.length)
  const p = await say('விருப்பம் ௧')
  assert.equal(p.kind, 'preview')
  assert.equal(p.cart.items[0].id, menu.options[0].id)
  const edit = await say('எண்ணிக்கை ௨')
  assert.equal(edit.cart.total, 2 * p.cart.total)
  assert.equal((await say('மொத்தம்')).expires_at, edit.expires_at)
  const confirm = 'ஆர்டரை உறுதி செய் '
  assert.equal((await say(confirm + p.cart.total)).orders.length, 0)
  assert.equal((await say(confirm + edit.cart.total)).orders.length, 1)
  assert.equal((await say('ஆர்டர் நிலை')).kind, 'tracking')
})

test('unknown language inputs, approval questions and negation never submit an order', async (t) => {
  const say = await agent(t)
  const meta = { locale: 'ta-IN', voice: true }
  for (const suffix of ['?', ' வேண்டாம்', ' 1', ' இல்லை']) {
    const preview = await say('order a dosa', meta)
    assert.equal(preview.kind, 'preview')
    const turn = await say('ஆர்டரை உறுதி செய் ' + preview.cart.total + suffix, meta)
    assert.equal(turn.orders.length, 0)
    assert.equal((await say('yes')).orders.length, 0)
    await say('clear cart')
  }
})

test('every additional language supports distinct direct commands without a key', async () => {
  for (const locale of Object.keys(languages).filter((c) => !['hi-IN', 'mr-IN'].includes(c))) {
    const p = phrases[locale]
    assert.ok(p, locale)
    for (const [input, expected] of [
      [p.menu, 'show lunch options'],
      [p.cheapest, 'which is cheapest'],
      [p.option + ' 2', 'option 2'],
      [p.quantity + ' 3', 'make it 3'],
      [p.total, 'how much'],
      [p.stop, 'no'],
      [p.track, 'track my order'],
      [p.confirm + ' 600', 'yes place order for 600'],
      [p.again + ' 600', 'yes confirm again for 600'],
    ]) {
      assert.equal(directCommand(input, locale), expected, locale + ' ' + input)
      assert.equal(directCommand(input + ' no', locale), undefined)
    }
    assert.equal(directCommand(p.confirm + ' 600?', locale), undefined)
  }
})

test('each phrase set can browse, review, approve and track over HTTP without Sarvam', async (t) => {
  for (const [locale, p] of Object.entries(phrases)) {
    const send = await agent(t, {}, { translate: null })
    const say = (message) => send(message, { locale, voice: true })
    const menu = await say(p.menu)
    assert.equal(menu.kind, 'options', locale)
    const preview = await say(p.option + ' 1')
    assert.equal(preview.kind, 'preview', locale)
    assert.ok(preview.text.includes(p.total))
    assert.equal(preview.cart.items[0].id, menu.options[0].id)
    assert.equal((await say(p.again + ' ' + preview.cart.total)).orders.length, 0)
    const placed = await say(p.confirm + ' ' + preview.cart.total)
    assert.equal(placed.orders.length, 1, locale)
    assert.ok(placed.text.includes(p.placed))
    assert.equal((await say(p.track)).order.order_id, placed.order.order_id)
  }
})

async function agent(t, profile = {}, options = {}) {
  const server = app({ path: ':memory:', interpret: null, ...options }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  const base = 'http://127.0.0.1:' + server.address().port
  const token = await fresh(base, { budget: 1000, ...profile })
  return async (message, extra = {}) => {
    const r = await fetch(base + '/api/chat', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, ...extra }),
    })
    const raw = await r.text()
    assert.equal(r.status, 200, raw)
    const frames = raw
      .trim()
      .split(/\r?\n\r?\n/)
      .map((f) => f.split('\ndata: '))
    const data = JSON.parse(frames.find((f) => f[0] === 'event: done')?.[1] || 'null')
    assert.ok(data, raw)
    assert.equal(
      frames
        .filter((f) => f[0] === 'event: delta')
        .map((f) => JSON.parse(f[1]))
        .join(''),
      data.text,
    )
    return data
  }
}

test('Hindi Devanagari and mixed digits retain the budget, quantity, allergen and ETA', async (t) => {
  const say = await agent(t)
  const result = await say('मुझे ८०० रुपये से कम में दो डोसे चाहिए, बिना मूंगफली के, 60 मिनट में')
  assert.equal(result.kind, 'preview', result.text)
  assert.equal(result.locale, 'hi-IN')
  assert.match(result.text, /कुल/)
  assert.equal(result.cart.items[0].quantity, 2)
  assert.ok(result.cart.eta_minutes <= 60)
  assert.ok(result.cart.request_allergens.includes('peanut'))
  assert.equal(result.cart.max_total, 799)
  assert.equal(result.orders.length, 0)
  const decline = await say('नहीं')
  assert.equal(decline.kind, 'paused')
  assert.equal((await say('हाँ')).orders.length, 0)
})
test('Marathi selection, comparison, price question, edit and voice approval preserve context', async (t) => {
  const say = await agent(t)
  const menu = await say('मला ९०० रुपयांच्या आत डोसा दाखवा, शेंगदाणे नको')
  assert.equal(menu.kind, 'options', menu.text)
  assert.equal(menu.locale, 'mr-IN')
  const compare = await say('सगळ्यात स्वस्त कोणता?')
  assert.match(compare.text, /स्वस्त/)
  assert.deepEqual(compare.options, menu.options)
  const p = await say('पहिला पर्याय')
  assert.equal(p.cart.items[0].id, menu.options[0].id)
  assert.ok(p.cart.request_allergens.includes('peanut'))
  const two = await say('दोन करा')
  assert.equal(two.cart.items[0].quantity, 2)
  assert.equal(two.cart.total, 2 * p.cart.total)
  const info = await say('किती पैसे उरले?')
  assert.equal(info.expires_at, two.expires_at)
  assert.match(info.text, /शिल्लक/)
  const voice = { voice: true }
  for (const s of ['हो', 'हो १ रुपयांची ऑर्डर करा'])
    assert.equal((await say(s, voice)).orders.length, 0)
  const done = await say('हो ' + two.cart.total + ' रुपयांची ऑर्डर करा', voice)
  assert.equal(done.orders.length, 1, done.text)
  assert.match(done.text, /झाली/)
  assert.equal((await say('माझी ऑर्डर कुठे आहे?')).kind, 'tracking')
})
test('local negation and unknown ingredients never become authorization', async (t) => {
  const say = await agent(t)
  for (const s of [
    'हाँ लेकिन दूध नहीं',
    'हो पण ऑर्डर नको',
    'मला डोसा हवा, तिळाची अॅलर्जी आहे',
    'order dosa बिना तिल',
    'मला डोसा नको',
    'डोसा बिना peanut और तिल',
    'मला ३०० आणि ५०० रुपयात डोसा',
  ]) {
    const a = await say(s)
    assert.equal(a.cart.revision, 0, s)
    assert.equal(a.orders.length, 0)
  }
})
test('Hindi voice cannot reuse the first approval for high value', async (t) => {
  const say = await agent(t, { city: 'Hyderabad', budget: 4100 })
  const v = { voice: true, locale: 'hi-IN' }
  const p = await say('दस पनीर बिरयानी ऑर्डर करो', v)
  assert.ok(p.cart.total > 2000, p.text)
  const yes = 'हाँ ' + p.cart.total + ' रुपये का ऑर्डर करो'
  assert.equal((await say(yes, v)).kind, 'second')
  assert.equal((await say(yes, v)).orders.length, 0)
  assert.equal(
    (await say('हाँ ' + p.cart.total + ' रुपये की दोबारा पुष्टि करो', v)).orders.length,
    1,
  )
})
test('Roman Hinglish, Marathi speech and strict caps use the ordinary commerce checks', async (t) => {
  const say = await agent(t)
  const a = await say('mujhe 500 se kam mein ek dosa chahiye bina moongfali ke', {
    locale: 'hi-IN',
  })
  assert.equal(a.kind, 'preview', a.text)
  assert.equal(a.cart.budget, 499)
  assert.ok(a.cart.request_allergens.includes('peanut'))
  assert.equal((await say('नहीं')).orders.length, 0)
})
test('no match preserves city and affordability explanation', async (t) => {
  const say = await agent(t, { city: 'Pune', budget: 400 })
  const result = await say('मला दहा पनीर बिर्याणी हवी')
  assert.equal(result.kind, 'unavailable')
  assert.match(result.text, /Pune/)
  assert.match(result.text, /₹40/)
  assert.equal(result.cart.revision, 0)
})

test('spoken forms distinguish Hindi give from two and preserve Marathi price inflections', async () => {
  const { understand } = await import('../src/indic.js')
  const { parse } = await import('../src/food-request.js')
  for (const [text, quantity, limit] of [
    ['मुझे एक डोसा दो', 1, undefined],
    ['मुझे 2 डोसे दो', 2, undefined],
    ['मेरे लिए दो डोसा ऑर्डर कर दो', 2, undefined],
    ['मुझे 300 रुपये में डोसा चाहिए', 1, 300],
    ['मला ३०० रुपयात काहीतरी तिखट हवंय, शेंगदाणे नको', 1, 300],
    ['मला 300 च्या आत मसाला डोसा पाहिजे', 1, 300],
    ['३५० रुपयांपेक्षा कमी किमतीत पनीर दाखव', 1, 349],
    ['mujhe do dosa de do', 2, undefined],
    ['mala don dose pahije', 2, undefined],
    ['मला दोन डोसे ४० मिनिटांच्या आत पाहिजेत', 2, undefined],
  ]) {
    const { message } = understand(text)
    assert.ok(message, text)
    const req = parse(message)
    assert.equal(req.qty ?? 1, quantity, text)
    assert.equal(req.cap, limit, text)
  }
})

test('questions and negated confirmations cannot turn into consent', async (t) => {
  for (const phrase of ['हाँ?', 'हो का?', 'हो पण थांबा', 'हाँ, ऑर्डर मत करो']) {
    const say = await agent(t)
    assert.equal((await say('एक डोसा चाहिए')).kind, 'preview')
    const reply = await say(phrase)
    assert.equal(reply.orders.length, 0, phrase)
    assert.equal((await say('yes')).orders.length, 0)
  }
})
test('requests with unverified spice, quantity or price changes cannot cross the language boundary', async (t) => {
  const say = await agent(t)
  for (const phrase of [
    'मुझे २.५ डोसे चाहिए',
    'मुझे एक डोसा ३०० रुपये या ५०० रुपये में चाहिए',
    'मला ३०० रुपये आणि ५०० रुपये डोसा',
    'मुझे ४० मिनट में ६० मिनट में डोसा चाहिए',
  ]) {
    const reply = await say(phrase)
    assert.equal(reply.cart.revision, 0, phrase)
  }
})
