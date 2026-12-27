import { browserLocale } from './languages.js'
import { phrases } from './phrases.js'
import { capture, localVoice, playReply } from './capture.js'

function voiceCopy(data) {
  const second = data.kind === 'second'
  const p = phrases[data.locale]
  if (p) {
    if (second || data.kind === 'preview') {
      const phrase = second ? p.again : p.confirm
      return [phrase + ' ' + data.cart.total + ' · ' + p.stop, ' ' + phrase + '. ' + p.stop + '.']
    }
    if (data.options?.length) return [p.cheapest + ' · ' + p.option + ' 1', ' ' + p.cheapest + '?']
    return [data.kind === 'ordered' ? p.track : p.menu, '']
  }
  const amount = '₹' + data.cart.total.toLocaleString('en-IN')
  const hi = data.locale === 'hi-IN',
    mr = data.locale === 'mr-IN'
  if (['preview', 'second'].includes(data.kind)) {
    if (mr)
      return [
        '“हो ' + amount + (second ? ' रुपयांची पुन्हा पुष्टी करा' : ' रुपयांची ऑर्डर करा') + '”',
        ' रक्कम सांगून पुष्टी करा.',
      ]
    if (hi)
      return [
        '“हाँ ' + amount + (second ? ' रुपये की दोबारा पुष्टि करो' : ' रुपये का ऑर्डर करो') + '”',
        ' रकम बोलकर पुष्टि करें।',
      ]
    const phrase = second ? 'Yes confirm again for' : 'Yes place order for'
    return [
      'Say “' + phrase + ' ' + amount + '”',
      ' Say ' + phrase + ', followed by the total in rupees.',
    ]
  }
  if (data.options?.length) {
    if (mr) return ['“पहिला पर्याय”', ' पर्याय ऐकण्यासाठी “पर्याय वाचा” म्हणा.']
    if (hi) return ['“पहला विकल्प”', ' सभी विकल्प सुनने के लिए “विकल्प बताओ” कहें।']
    return ['Try “which is cheapest?” or “option one”', ' Say read my options to hear the list.']
  }
  if (data.kind === 'ordered')
    return [
      mr ? '“माझी ऑर्डर कुठे आहे?”' : hi ? '“मेरा ऑर्डर कहाँ है?”' : 'Try “track my order”',
      '',
    ]
  return [mr ? '“ऐकणे थांबवा”' : hi ? '“सुनना बंद करो”' : 'Say “stop listening” to end', '']
}

// One recognition session per turn. Only the current session may restart the mic.
export function setupVoice({ send, draft, toast, prefs, ready, voiceInfo, hear }) {
  const $ = (id) => document.getElementById(id)
  const bar = $('talkBar')
  const dialog = $('speechMenu')
  const synthesis = window.speechSynthesis
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition
  let active, mic, timer

  function stop(note) {
    if (!active) return
    const previous = active
    active = null
    previous.controller?.abort()
    previous.stream?.getTracks().forEach((track) => track.stop())
    previous.context?.close().catch(() => {})
    clearTimeout(timer)
    const recorder = mic
    mic = null
    recorder?.abort()
    synthesis?.cancel()
    bar.hidden = true
    delete bar.dataset.mode
    $('mic').classList.remove('on')
    if (note) toast(note)
  }

  function status(mode, label, hint) {
    bar.hidden = false
    bar.dataset.mode = mode
    $('talkStatus').textContent = label
    $('talkHint').textContent = hint
  }

  async function nativeConversation() {
    if (!ready() || active || !voiceInfo()?.canSpeak) return
    dialog.close()
    synthesis?.cancel()
    const session = (active = { controller: new AbortController() })
    const signal = session.controller.signal
    const locale = prefs().chatLocale || 'auto'
    $('mic').classList.add('on')
    status('starting', 'Connecting microphone…', 'Allow microphone access to start.')
    try {
      const context = (session.context = new AudioContext({ sampleRate: 16000 }))
      await context.resume()
      await context.audioWorklet.addModule('/recorder.js')
      if (signal.aborted) return
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      })
      if (signal.aborted) {
        stream.getTracks().forEach((t) => t.stop())
        return
      }
      session.stream = stream
      const track = stream.getAudioTracks()[0]
      let hint = 'Describe your meal or ask a follow-up.'
      while (active === session && !document.hidden && ready()) {
        track.enabled = true
        status('listening', 'Listening · Sarvam', hint)
        const clip = await capture(context, stream, signal)
        track.enabled = false
        if (signal.aborted || !ready()) break
        status('waiting', 'Transcribing…', 'Microphone paused')
        const turn = await hear(clip, locale, signal)
        if (signal.aborted || !ready()) break
        status('waiting', 'Checking…', turn.message)
        const data = await send(
          turn.message,
          {
            locale: turn.locale,
            natural: true,
            deviceVoice: !!localVoice(browserLocale(turn.locale)),
          },
          signal,
        )
        if (signal.aborted || !data) break
        hint = data.challenge
          ? '₹' + data.cart.total + ' · ' + data.challenge
          : 'Ask another question, or tap Stop.'
        status(
          'speaking',
          data.audioLocale !== data.locale
            ? 'English audio · translated text'
            : 'Genie is speaking',
          hint,
        )
        timer = setTimeout(() => {
          if (active === session) stop('Playback timed out. Check the chat.')
        }, 90000)
        await playReply(context, data, prefs().speed, signal)
        clearTimeout(timer)
        if (data.kind === 'paused') break
        await new Promise((resolve) => setTimeout(resolve, 350))
      }
      if (active === session) stop()
    } catch (e) {
      if (active === session)
        stop(
          e.name === 'NotAllowedError'
            ? 'Allow microphone access or type instead.'
            : e.message || 'Voice stopped. Check the chat.',
        )
    }
  }

  function listen(session, hint) {
    if (active !== session) return
    if (document.hidden || !ready()) return stop()
    status('starting', 'Connecting microphone…', hint)
    const recorder = (mic = new Recognition())
    recorder.lang = session.locale
    recorder.continuous = false
    recorder.interimResults = false
    const current = () => active === session && mic === recorder
    recorder.onstart = () => {
      if (current()) status('listening', 'Listening…', hint)
    }
    recorder.onerror = (event) => {
      if (current())
        stop(
          event.error === 'not-allowed'
            ? 'Microphone blocked. Allow access or type instead.'
            : 'Voice paused. You can type or try again.',
        )
    }
    recorder.onend = () => {
      if (current()) stop('No words captured. Tap the microphone to restart.')
    }
    recorder.onresult = (event) => {
      if (!current()) return
      const text = event.results[0][0].transcript.trim()
      clearTimeout(timer)
      mic = null
      recorder.abort()
      if (!text || !ready() || document.hidden) return stop()
      if (session.draft) {
        stop()
        return draft(text)
      }
      if (
        /^(stop listening|end conversation|stop voice|stop|ऐकणे थांबवा|ऐकणं थांबवा|सुनना बंद करो|सुनना बंद करें)[.!।]?$/i.test(
          text,
        )
      )
        return stop('Voice off.')
      status('waiting', 'Checking…', text)
      respond(session, text).catch(() => {
        if (active === session) stop('Voice paused. Check the chat before trying again.')
      })
    }
    timer = setTimeout(() => {
      if (current()) stop('Voice session timed out.')
    }, 30000)
    try {
      recorder.start()
    } catch {
      stop('Could not start the microphone. Please type instead.')
    }
  }

  async function respond(session, text) {
    const data = await send(text)
    if (active !== session) return
    if (!data || data.kind === 'paused') return stop()
    const [hint, guidance] = data.draft ? ['Review the draft before sending.', ''] : voiceCopy(data)
    status('speaking', 'Genie is speaking', hint)
    const utterance = new SpeechSynthesisUtterance(data.text + guidance)
    utterance.lang = browserLocale(data.locale || session.locale)
    utterance.rate = prefs().speed
    utterance.onend = () => {
      if (active !== session) return
      if (data.draft) return stop()
      clearTimeout(timer)
      timer = setTimeout(() => listen(session, hint), 350)
    }
    utterance.onerror = () => {
      if (active === session) stop('Audio stopped. Your reply is in chat.')
    }
    timer = setTimeout(() => {
      if (active === session) stop('Voice paused.')
    }, 90000)
    synthesis.speak(utterance)
  }

  function start(once) {
    dialog.close()
    if (!ready()) return
    synthesis?.cancel()
    const { speech, chatLocale } = prefs()
    active = { draft: once, locale: speech }
    $('mic').classList.add('on')
    listen(
      active,
      once
        ? 'Review the draft before sending.'
        : phrases[chatLocale]?.menu || 'Try “show lunch options”',
    )
  }
  $('mic').onclick = () => {
    if (active) return stop()
    if (!ready()) return toast('Finish your draft or wait for the current reply first.')
    const info = voiceInfo?.()
    const native = !!(
      info?.canSpeak &&
      navigator.mediaDevices?.getUserMedia &&
      window.AudioContext &&
      window.AudioWorkletNode
    )
    $('nativePanel').hidden = !native
    const locale = prefs().chatLocale
    if (native)
      $('nativeLocale').textContent =
        locale === 'auto'
          ? 'Automatic language detection · 22 Indian languages and English'
          : (info.languageOptions[locale] || 'English') +
            (info.nativeVoices.includes(locale)
              ? ' · Sarvam audio'
              : ' · Device voice or English audio')
    $('voiceUnavailable').hidden = !!Recognition || native
    $('talkDraft').disabled = !Recognition
    $('talkStart').disabled = !Recognition || !synthesis || !window.SpeechSynthesisUtterance
    dialog.showModal()
  }
  $('talkStart').onclick = () => start(false)
  $('nativeStart').onclick = nativeConversation
  $('talkDraft').onclick = () => start(true)
  $('talkStop').onclick = () => stop()
  $('talkClose').onclick = () => dialog.close()
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop()
  })
  window.addEventListener('pagehide', () => stop())
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') stop()
  })
  document.addEventListener(
    'click',
    (e) => {
      if (
        active &&
        e.target.closest('button:not(#talkStart,#nativeStart,#talkDraft,#mic,#talkStop)')
      )
        stop()
    },
    true,
  )
  return { stop }
}
