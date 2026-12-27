// Explicit live check. Uses provider credit for synthetic speech only.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { fresh } from './client.js'
import { makeSpeech } from '../src/speech.js'
import { app } from '../src/server.js'
const speech = makeSpeech()
assert.ok(speech, 'Set SARVAM_API_KEY for this live test.')
const server = process.env.TARGET_PUBLIC_URL
  ? null
  : app({ path: ':memory:', interpret: null }).listen(0, '127.0.0.1')
if (server) await once(server, 'listening')
try {
  const base = process.env.TARGET_PUBLIC_URL || 'http://127.0.0.1:' + server.address().port
  const token = await fresh(base, { budget: 1000 })
  const headers = { Authorization: 'Bearer ' + token }
  const me = await (await fetch(base + '/api/me', { headers })).json()
  assert.ok(me.canSpeak)
  const audio = await speech.speak('मला दोन डोसे हवे आहेत.', 'mr-IN')
  const wav = Buffer.from(audio, 'base64')
  console.log('Bulbul WAV bytes', wav.length)
  const res = await fetch(base + '/api/hear?locale=mr-IN', {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'audio/wav' },
    body: wav,
  })
  assert.equal(res.status, 200)
  const turn = await res.json()
  console.log('Saaras', turn.message)
  async function say(message) {
    const response = await fetch(base + '/api/chat', {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, locale: turn.locale, natural: true, voice: true }),
    })
    const frames = await response.text()
    assert.equal(response.status, 200)
    const answer = JSON.parse(frames.split('event: done\ndata: ')[1])
    console.log(answer.kind, answer.audioLocale, answer.text.slice(0, 200), answer.audio?.length)
    assert.ok(answer.audio?.startsWith('UklGR'))
    assert.equal(answer.audioLocale, 'mr-IN')
    return answer
  }
  const menu = await say(turn.message)
  assert.equal(menu.kind, 'options')
  assert.ok(menu.options.every((o) => o.quantity === 2 && /dosa/i.test(o.dish.name)))
  const preview = await say('तुम्ही सुचवलेला पहिला पर्याय मला आवडला, तोच घ्या')
  assert.equal(preview.kind, 'preview')
  assert.equal(preview.orders.length, 0)
  assert.equal(preview.cart.items[0].id, menu.options[0].id)
  assert.ok(preview.challenge)
  const confirmation = await speech.speak(
    preview.cart.total + ', ' + preview.challenge + '.',
    'mr-IN',
  )
  const spoken = await fetch(base + '/api/hear?locale=mr-IN', {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'audio/wav' },
    body: Buffer.from(confirmation, 'base64'),
  })
  assert.equal(spoken.status, 200)
  const receipt = await say((await spoken.json()).message)
  assert.equal(receipt.orders.length, 1)
  assert.equal(receipt.order.total, preview.cart.total)
  console.log('PASS simulated speech checkout')
} finally {
  server?.closeAllConnections()
  server?.close()
}
