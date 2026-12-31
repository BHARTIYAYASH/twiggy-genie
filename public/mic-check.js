import { capture } from './capture.js'
import { normalizeDigits, phrases } from './phrases.js'

export const prompts = Object.freeze({
  'en-IN': 'Show me two dosas without peanuts',
  'hi-IN': 'मुझे बिना मूंगफली के दो डोसे दिखाओ',
  'mr-IN': 'मला शेंगदाणे न घालता दोन डोसे दाखवा',
  hinglish: 'मुझे two dosas चाहिए without peanuts',
  ...Object.fromEntries(Object.entries(phrases).map(([code, phrase]) => [code, phrase.menu])),
})

// Word-level Levenshtein distance. Do not forgive changed quantities or missing negatives.
export function recognitionStats(reference, transcript) {
  const tokens = (text) =>
    normalizeDigits(text.normalize('NFC').toLowerCase()).match(/[\p{L}\p{M}\p{N}]+/gu) || []
  const expected = tokens(reference)
  let row = Array.from({ length: expected.length + 1 }, (_, i) => i)
  for (const word of tokens(transcript)) {
    const next = [row[0] + 1]
    for (const [i, ref] of expected.entries()) {
      next.push(Math.min(next[i] + 1, row[i + 1] + 1, row[i] + Number(word !== ref)))
    }
    row = next
  }
  return { words: expected.length, errors: row.at(-1) }
}

export async function openMicrophone(session) {
  const signal = session.controller.signal
  const context = (session.context = new AudioContext({ sampleRate: 16000 }))
  await context.resume()
  await context.audioWorklet.addModule('/recorder.js')
  signal.throwIfAborted()
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  })
  if (signal.aborted) {
    stream.getTracks().forEach((track) => track.stop())
    signal.throwIfAborted()
  }
  session.stream = stream
  return { context, stream }
}

function release(session) {
  session.stream?.getTracks().forEach((track) => track.stop())
  session.context?.close().catch(() => {})
  session.stream = session.context = null
}

// This path receives transcription capability only. Never route a test phrase to chat.
export function mountMicCheck(menu, hear) {
  const dialog = document.createElement('dialog')
  dialog.id = 'micCheck'
  dialog.setAttribute('aria-labelledby', 'micCheckTitle')
  dialog.innerHTML = `
  <div class="between">
    <h2 id="micCheckTitle">Microphone check</h2>
    <button class="close" aria-label="Close microphone check">×</button>
  </div>
  <label for="micLanguage">Practice language</label>
  <select id="micLanguage"></select>
  <p>Read this aloud after tapping Record.</p>
  <blockquote dir="auto"></blockquote>
  <p class="talkNote">Sends one short clip to Sarvam for transcription. Pause after speaking. This check never sends a chat message or changes your cart.</p>
  <button id="micRecord" class="primary">Record sample</button>
  <p role="status"></p>
  <p id="micTranscript" dir="auto"></p>
  <p class="talkNote">Word errors count substitutions, missing words and extra words. Different spellings or scripts can count as errors.</p>`
  document.body.append(dialog)
  const launch = document.createElement('button')
  launch.id = 'micTest'
  launch.className = 'secondary'
  launch.textContent = 'Test my microphone'
  menu.querySelector('.between').after(launch)
  const select = dialog.querySelector('select')
  const quote = dialog.querySelector('blockquote')
  const status = dialog.querySelector('[role=status]')
  const record = dialog.querySelector('#micRecord')
  const transcript = dialog.querySelector('#micTranscript')
  let current
  function reset() {
    if (current) {
      current.controller.abort()
      release(current)
      current = null
    }
    select.disabled = false
    record.textContent = 'Record sample'
    status.textContent = transcript.textContent = ''
  }
  function stop() {
    reset()
    if (dialog.open) dialog.close()
  }
  select.onchange = () => {
    reset()
    quote.lang = select.value === 'hinglish' ? 'hi-IN' : select.value
    quote.textContent = prompts[select.value]
  }
  dialog.onclose = reset
  dialog.querySelector('.close').onclick = stop
  record.onclick = async () => {
    if (current) return reset()
    const session = (current = { controller: new AbortController() })
    const signal = session.controller.signal
    const code = select.value
    select.disabled = true
    record.textContent = 'Cancel'
    status.textContent = 'Allow microphone access to start.'
    transcript.textContent = ''
    try {
      const { context, stream } = await openMicrophone(session)
      status.textContent = 'Listening…'
      const wav = await capture(context, stream, signal)
      release(session)
      signal.throwIfAborted()
      status.textContent = 'Checking the transcript…'
      const { message } = await hear(wav, code === 'hinglish' ? 'hi-IN' : code, signal)
      if (signal.aborted) return
      const { words, errors } = recognitionStats(prompts[code], message)
      status.textContent =
        errors === 0
          ? 'Exact word match'
          : errors +
            ' word edits · ' +
            words +
            ' reference words · ' +
            Math.round((errors / words) * 100) +
            '% word error rate'
      transcript.textContent = message
    } catch (error) {
      if (signal.aborted) return
      status.textContent =
        error.name === 'NotAllowedError'
          ? 'Microphone blocked. Allow access to try again.'
          : error.message || 'Could not hear the sample. Please try again.'
    } finally {
      release(session)
      if (session === current) {
        current = null
        select.disabled = false
        record.textContent = 'Record again'
      }
    }
  }
  return {
    stop,
    configure(available, info, locale) {
      launch.hidden = !available
      if (!available) return
      launch.onclick = () => {
        menu.close()
        select.replaceChildren()
        for (const code of Object.keys(prompts)) {
          select.add(
            new Option(
              info.languageOptions[code] || (code === 'hinglish' ? 'Hinglish' : 'English'),
              code,
            ),
          )
        }
        select.value = Object.hasOwn(prompts, locale) ? locale : 'en-IN'
        select.onchange()
        dialog.showModal()
      }
    },
  }
}
