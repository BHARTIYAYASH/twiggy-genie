import { phrases } from './phrases.js'

const copy = {
  'hi-IN': {
    heading: 'आज क्या खाना चाहेंगे?',
    intro: 'बजट और पसंद बताएँ। मैं डाइट और एलर्जी की जाँच करूँगा।',
    example: '₹300 से कम में कुछ तीखा, बिना मूंगफली के…',
    next: 'बदलाव या कोई और डिश बताएँ…',
    examples: ['डोसा दिखाओ', 'कम तीखा पनीर', 'मेरा पिछला ऑर्डर'],
    guard: 'डाइट और बजट की जाँच चालू है',
    try: 'पूछें',
    voice: 'बातचीत शुरू करें',
    draft: 'पहले लिखकर देखें',
    stop: 'रोकें',
    mic: 'जिनी से बात करें',
  },
  'mr-IN': {
    heading: 'आज काय खायला आवडेल?',
    intro: 'बजेट आणि आवड सांगा. मी आहार आणि ॲलर्जी तपासेन.',
    example: '₹300 पेक्षा कमी, तिखट, शेंगदाणे नको…',
    next: 'बदल किंवा दुसरा पदार्थ सांगा…',
    examples: ['डोसा दाखवा', 'कमी तिखट पनीर', 'माझी मागची ऑर्डर'],
    guard: 'आहार आणि बजेट तपासणी सुरू आहे',
    try: 'विचारा',
    voice: 'संभाषण सुरू करा',
    draft: 'आधी मसुदा तपासा',
    stop: 'थांबा',
    mic: 'जिनीशी बोला',
  },
}
export const browserLocale = (code) => (code === 'od-IN' ? 'or-IN' : code)
export function languagePicker(getMe) {
  const $ = (s) => document.querySelector(s)
  const picker = $('#languagePicker'),
    button = $('#languageButton'),
    browse = $('#browseLanguages'),
    browser = $('#languageBrowser'),
    list = $('#languageList'),
    search = $('#languageSearch')
  const heading = $('#welcome h1'),
    intro = $('#welcome p'),
    prompt = $('#prompt')
  const originals = [heading.cloneNode(true), intro.cloneNode(true)]
  const examples = [...document.querySelectorAll('#shortcuts button')]
  const originalExamples = examples.map((b) => b.textContent)
  const labels = { auto: 'अ A', 'en-IN': 'EN', 'hi-IN': 'हिन्दी', 'mr-IN': 'मराठी' }
  let locale = localStorage.getItem('genie-language') || 'auto'
  if (!Object.hasOwn(labels, locale) && !Object.hasOwn(phrases, locale)) locale = 'auto'
  let cloud = false,
    natural = false
  let hostedSearch = false
  const current = () => ({ locale, cloud, allow_external_inference: hostedSearch })
  function apply() {
    const p = phrases[locale]
    const l = p
      ? {
          heading: p.menu,
          intro: [p.option + ' 1', p.quantity + ' 2', p.total].join(' · '),
          example: p.menu,
          examples: [p.menu, p.total, p.track],
          stop: p.stop,
        }
      : copy[locale]
    button.textContent = labels[locale] || locale.split('-')[0].toUpperCase()
    button.title = 'Chat language · ' + (getMe()?.languageOptions?.[locale] || locale)
    for (const [element, original, text] of [
      [heading, originals[0], l?.heading],
      [intro, originals[1], l?.intro],
    ]) {
      if (text) element.textContent = text
      else element.replaceChildren(...original.cloneNode(true).childNodes)
    }
    $('#welcome').lang = l ? browserLocale(locale) : 'en-IN'
    heading.dir = intro.dir = 'auto'
    prompt.lang = locale === 'auto' ? '' : browserLocale(locale)
    prompt.dir = 'auto'
    prompt.placeholder = document.body.classList.contains('chat')
      ? followUp()
      : l?.example || 'Something spicy under ₹300, ready in 30 minutes, no peanuts…'
    examples.forEach((b, i) => (b.textContent = l?.examples[i] || originalExamples[i]))
    $('#shortcuts span').textContent = l?.try || 'Try asking'
    const profile = getMe()?.profile
    $('.guard span').textContent =
      l?.guard ||
      (profile?.allergens.length
        ? 'Diet, allergens & budget checked'
        : 'Diet & budget checks active')
    $('#talkStart').textContent = l?.voice || 'Start conversation'
    $('#talkDraft').textContent = l?.draft || 'Dictate a draft instead'
    $('#talkStop').textContent = l?.stop || 'Stop'
    $('#talkTitle').textContent = l?.mic || 'Talk to Genie'
  }
  function followUp() {
    const p = phrases[locale]
    return p
      ? [p.menu, p.option + ' 1', p.quantity + ' 2'].join(' · ')
      : copy[locale]?.next || 'Ask for a change or another dish…'
  }
  function choose(code, hosted = false, conversation = false) {
    locale = code
    cloud = hosted
    natural = conversation
    // Consent for external processing expires with this page.
    if (!hosted && !conversation) localStorage.setItem('genie-language', locale)
    apply()
    picker.close()
  }
  let pending, names
  function label(code) {
    const [native, english] = names[code].split(' · ')
    const title = document.createElement('strong')
    title.dir = 'auto'
    if (code !== 'auto') title.lang = browserLocale(code)
    title.textContent = native
    const subtitle = document.createElement('small')
    subtitle.textContent = english
    return [title, subtitle]
  }
  function settings() {
    const me = getMe()
    const indian = Object.hasOwn(me.languageOptions, pending)
    const hasModes = me.canTranslate || me.canSpeak
    $('#languageTitle').textContent = 'Chat language'
    browser.hidden = true
    $('#languageBack').hidden = true
    $('#languageSettings').hidden = $('#languageActions').hidden = false
    $('#languageValue').replaceChildren(...label(pending))
    $('#modeHint').hidden = indian && hasModes
    $('#modeHint').textContent = hasModes
      ? 'Select an Indian language to see chat modes.'
      : 'Sarvam is offline. Built-in phrases are still available.'
    $('#chatModes').hidden = !indian || !hasModes
    $('#naturalRow').hidden = !me.canSpeak
    $('#consentRow').hidden = !me.canTranslate
    if (!indian || !hasModes) $('#standardMode').checked = true
    $('#languageSettings').scrollTop = 0
    if (picker.open) browse.focus()
  }
  button.onclick = () => {
    const me = getMe()
    if (!me) return
    names = { auto: 'Auto · Follow typed messages', 'en-IN': 'English · India', ...me.languageOptions }
    pending = locale
    $('#hostedSearchRow').hidden = !me.hostedSearch
    $('#hostedSearch').checked = hostedSearch
    $('#standardMode').checked = true
    if (cloud && me.canTranslate) $('#translationConsent').checked = true
    if (natural && me.canSpeak) $('#naturalConsent').checked = true
    settings()
    picker.showModal()
  }
  browse.onclick = () => {
    $('#languageTitle').textContent = 'Choose a language'
    $('#languageSettings').hidden = $('#languageActions').hidden = true
    browser.hidden = $('#languageBack').hidden = false
    list.replaceChildren()
    for (const code of Object.keys(names)) {
      const item = document.createElement('button')
      item.dataset.locale = code
      item.setAttribute('aria-pressed', String(code === pending))
      const text = document.createElement('span')
      text.append(...label(code))
      item.append(text)
      item.onclick = () => {
        pending = code
        settings()
      }
      list.append(item)
    }
    search.value = ''
    search.oninput()
    search.focus()
  }
  search.oninput = () => {
    const query = search.value.trim().normalize().toLowerCase()
    for (const item of list.children) {
      const code = item.dataset.locale
      item.hidden = !names[code].normalize().toLowerCase().includes(query) &&
        !code.toLowerCase().startsWith(query)
    }
    browser.scrollTop = 0
    $('#noLanguageMatch').hidden = !!list.querySelector('button:not([hidden])')
  }
  search.onkeydown = (event) => {
    if (event.isComposing) return
    const first = list.querySelector('button:not([hidden])')
    if (event.key === 'ArrowDown') first?.focus()
    if (event.key === 'Enter') {
      // Focus moves back to Browse. Suppress the native activation on that button.
      event.preventDefault()
      first?.click()
    }
  }
  picker.onkeydown = (event) => {
    if (event.key === 'Escape' && !event.isComposing && !browser.hidden) {
      event.preventDefault()
      settings()
    }
  }
  $('#languageBack').onclick = settings
  $('#useSarvam').onclick = () => {
    const me = getMe()
    const indian = Object.hasOwn(me.languageOptions, pending)
    hostedSearch = !!me.hostedSearch && $('#hostedSearch').checked
    choose(
      pending,
      indian && !!me.canTranslate && $('#translationConsent').checked,
      indian && !!me.canSpeak && $('#naturalConsent').checked,
    )
  }
  $('#languageCancel').onclick = $('#languageClose').onclick = () => picker.close()
  return {
    current,
    typed: () => ({ natural }),
    apply,
    followUp,
    resetSearch() {
      hostedSearch = false
    },
    resetCloud() {
      hostedSearch = false
      if (cloud || natural) choose('auto')
    },
  }
}
