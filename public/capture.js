export function encodeWav(blocks) {
  const size = blocks.reduce((total, b) => total + b.length * 2, 0)
  const view = new DataView(new ArrayBuffer(size + 44))
  const label = (pos, text) => [...text].forEach((c, i) => view.setUint8(pos + i, c.charCodeAt(0)))
  label(0, 'RIFF')
  label(8, 'WAVEfmt ')
  label(36, 'data')
  for (const [offset, n] of [
    [4, size + 36],
    [16, 16],
    [24, 16000],
    [28, 32000],
    [40, size],
  ])
    view.setUint32(offset, n, true)
  for (const [offset, n] of [
    [20, 1],
    [22, 1],
    [32, 2],
    [34, 16],
  ])
    view.setUint16(offset, n, true)
  let pos = 44
  for (const block of blocks)
    for (const sample of block) {
      view.setInt16(pos, Math.round(Math.min(1, Math.max(-1, sample)) * 32767), true)
      pos += 2
    }
  return view.buffer
}

export function capture(context, stream, signal) {
  return new Promise((resolve, reject) => {
    const input = context.createMediaStreamSource(stream)
    const processor = new AudioWorkletNode(context, 'genie-input')
    const blocks = []
    let count = 0,
      voiced = 0,
      lastVoice = 0
    function finish(error) {
      clearTimeout(timer)
      signal.removeEventListener('abort', abort)
      processor.port.onmessage = null
      input.disconnect()
      processor.disconnect()
      if (error || voiced < 1600)
        reject(Error(error || 'No speech detected. Tap the microphone to restart.'))
      else resolve(encodeWav(blocks))
    }
    const abort = () => finish('Voice stopped.')
    const timer = setTimeout(() => finish(), 24000)
    if (signal.aborted) return abort()
    signal.addEventListener('abort', abort, { once: true })
    processor.port.onmessage = ({ data }) => {
      blocks.push(data)
      count += data.length
      const energy = data.reduce((s, v) => s + v * v, 0) / data.length
      if (energy > 0.00018) {
        voiced += data.length
        lastVoice = count
      }
      if (
        count >= 16000 * 23 ||
        (voiced >= 1600 && count - lastVoice >= 17600) ||
        (voiced < 1600 && count >= 160000)
      )
        finish()
    }
    input.connect(processor)
    processor.connect(context.destination)
  })
}

export async function playReply(context, data, rate, signal) {
  if (data.audio) {
    const bytes = Uint8Array.from(atob(data.audio), (c) => c.charCodeAt(0))
    const buffer = await context.decodeAudioData(bytes.buffer)
    if (signal.aborted) return
    const source = context.createBufferSource()
    source.buffer = buffer
    source.playbackRate.value = rate
    source.connect(context.destination)
    await new Promise((resolve) => {
      const cancel = () => source.stop()
      signal.addEventListener('abort', cancel, { once: true })
      source.onended = () => {
        signal.removeEventListener('abort', cancel)
        source.disconnect()
        resolve()
      }
      source.start()
    })
    return
  }
  const lang = data.audioLocale === 'od-IN' ? 'or-IN' : data.audioLocale
  const voice = localVoice(lang)
  if (!voice) throw Error('Audio unavailable. Your reply is in chat.')
  await new Promise((resolve, reject) => {
    const u = new SpeechSynthesisUtterance(data.spoken)
    u.voice = voice
    u.lang = lang
    u.rate = rate
    u.onend = resolve
    u.onerror = () => reject(Error('Playback stopped. Your reply is in chat.'))
    window.speechSynthesis.speak(u)
  })
}
export function localVoice(lang) {
  return window.speechSynthesis
    ?.getVoices?.()
    .find((v) => v.localService && v.lang.split(/[-_]/)[0] === lang.split('-')[0])
}
