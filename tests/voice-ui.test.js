import test from 'node:test'
import assert from 'node:assert/strict'
import { setupVoice } from '../public/voice.js'

test('native mode gates microphone, playback and teardown without browser speech APIs', async (t) => {
  const nodes = {}
  const getElementById = (id) =>
    (nodes[id] ??= { dataset: {}, close() {}, classList: { add() {}, remove() {} } })
  const track = {
    enabled: true,
    stop() {
      this.stopped = true
    },
  }
  let turnCount = 0,
    plays = 0,
    closed = false
  const stream = { getAudioTracks: () => [track], getTracks: () => [track] }
  class Context {
    audioWorklet = { async addModule() {} }
    async resume() {}
    async close() {
      closed = true
    }
    createMediaStreamSource() {
      return { connect() {}, disconnect() {} }
    }
    async decodeAudioData() {
      return {}
    }
    createBufferSource() {
      return {
        playbackRate: {},
        connect() {},
        disconnect() {},
        start() {
          plays++
          this.onended()
        },
      }
    }
  }
  class Processor {
    port = {}
    disconnect() {}
    connect() {
      queueMicrotask(() => {
        for (let i = 0; i < 170; i++)
          this.port.onmessage?.({ data: new Float32Array(128).fill(i < 25 ? 0.1 : 0) })
      })
    }
  }
  const mocks = {
    AudioContext: Context,
    AudioWorkletNode: Processor,
    window: { addEventListener() {} },
    document: { getElementById, addEventListener() {} },
    navigator: {
      mediaDevices: {
        async getUserMedia() {
          return stream
        },
      },
    },
  }
  for (const [key, value] of Object.entries(mocks)) {
    const saved = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { configurable: true, value })
    t.after(() => {
      if (saved) Object.defineProperty(globalThis, key, saved)
      else delete globalThis[key]
    })
  }
  const errors = []
  setupVoice({
    ready: () => true,
    prefs: () => ({ chatLocale: 'auto', speed: 1 }),
    voiceInfo: () => ({ canSpeak: true }),
    toast: (m) => errors.push(m),
    async hear(clip, locale) {
      assert.equal(locale, 'auto')
      assert.ok(clip.byteLength > 6400)
      assert.equal(track.enabled, false)
      return { locale: 'mr-IN', message: 'भूक लागली आहे' }
    },
    async send(message, meta) {
      assert.ok(meta.natural)
      assert.equal(meta.locale, 'mr-IN')
      turnCount++
      return {
        kind: turnCount === 2 ? 'paused' : 'options',
        locale: 'mr-IN',
        audioLocale: 'mr-IN',
        audio: 'YQ==',
      }
    },
  })
  await getElementById('nativeStart').onclick()
  assert.deepEqual(errors, [])
  assert.equal(turnCount, 2)
  assert.equal(plays, 2)
  assert.ok(track.stopped && closed)
})

test('a spoken translation is read for review, then the microphone stays off', async (t) => {
  const nodes = new Map()
  function getElementById(id) {
    if (!nodes.has(id))
      nodes.set(id, {
        dataset: {},
        close() {},
        classList: { add() {}, remove() {} },
      })
    return nodes.get(id)
  }
  let recorder,
    utterance,
    starts = 0
  class Recognition {
    start() {
      recorder = this
      starts++
      this.onstart()
    }
    abort() {
      this.onend()
    }
  }
  class Utterance {
    constructor(text) {
      this.text = text
    }
  }
  const window = {
    addEventListener() {},
    SpeechRecognition: Recognition,
    SpeechSynthesisUtterance: Utterance,
    speechSynthesis: {
      cancel() {},
      speak(u) {
        utterance = u
      },
    },
  }
  const document = { getElementById, addEventListener() {} }
  const saved = new Map()
  for (const [key, value] of Object.entries({
    window,
    document,
    SpeechSynthesisUtterance: Utterance,
  })) {
    saved.set(key, Object.getOwnPropertyDescriptor(globalThis, key))
    Object.defineProperty(globalThis, key, { value, configurable: true })
  }
  t.after(() => {
    for (const [key, previous] of saved)
      if (previous) Object.defineProperty(globalThis, key, previous)
      else delete globalThis[key]
  })
  const sent = []
  const ui = setupVoice({
    ready: () => true,
    toast() {},
    prefs: () => ({ speech: 'ta-IN', chatLocale: 'ta-IN', speed: 1 }),
    async send(text) {
      sent.push(text)
      return {
        kind: 'translation',
        locale: 'ta-IN',
        text: 'சரிபார்க்கவும். Two dosas.',
        draft: 'Two dosas.',
      }
    },
  })
  t.after(() => ui.stop())
  getElementById('talkStart').onclick()
  assert.equal(recorder.lang, 'ta-IN')
  assert.match(getElementById('talkHint').textContent, /உணவுப் பட்டியல்/)
  recorder.onresult({ results: [[{ transcript: 'இரண்டு தோசை' }]] })
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(utterance?.lang, 'ta-IN')
  assert.match(utterance.text, /Two dosas/)
  utterance.onend()
  assert.equal(getElementById('talkBar').hidden, true)
  assert.equal(starts, 1)
  assert.deepEqual(sent, ['இரண்டு தோசை'])
})
