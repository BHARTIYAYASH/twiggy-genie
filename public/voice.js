// One recognition session per turn. Only the current session may restart the mic.
export function setupVoice({ send, draft, toast, prefs, ready }) {
  const $ = (id) => document.getElementById(id)
  const bar = $('talkBar')
  const dialog = $('speechMenu')
  const synthesis = window.speechSynthesis
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition
  let active, mic, timer

  function stop(note) {
    if (!active) return
    active = null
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
      if (/^(stop listening|end conversation|stop voice|stop)[.!]?$/i.test(text))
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
    const review = ['preview', 'second'].includes(data.kind)
    const phrase = data.kind === 'second' ? 'Yes confirm again for' : 'Yes place order for'
    const hint = review
      ? 'Say “' + phrase + ' ₹' + data.cart.total.toLocaleString('en-IN') + '”'
      : data.options?.length
        ? 'Try “which is cheapest?” or “option one”'
        : data.kind === 'ordered'
          ? 'Try “track my order”'
          : 'Say “stop listening” to end'
    status('speaking', 'Genie is speaking', hint)
    // Do not read a complete approval command back into the microphone.
    const guidance = review
      ? ' Say ' + phrase + ', followed by the total in rupees.'
      : data.options?.length
        ? ' Say read my options to hear the list.'
        : ''
    const utterance = new SpeechSynthesisUtterance(data.text + guidance)
    utterance.lang = 'en-IN'
    utterance.rate = prefs().speed
    utterance.onend = () => {
      if (active !== session) return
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
    active = { draft: once, locale: prefs().speech }
    $('mic').classList.add('on')
    listen(active, once ? 'Review the draft before sending.' : 'Try “show lunch options”')
  }
  $('mic').onclick = () => {
    if (active) return stop()
    if (!ready()) return toast('Finish your draft or wait for the current reply first.')
    $('voiceUnavailable').hidden = !!Recognition
    $('talkDraft').disabled = !Recognition
    $('talkStart').disabled = !Recognition || !synthesis || !window.SpeechSynthesisUtterance
    dialog.showModal()
  }
  $('talkStart').onclick = () => start(false)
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
      if (active && e.target.closest('button:not(#talkStart,#talkDraft,#mic,#talkStop)')) stop()
    },
    true,
  )
  return { stop }
}
