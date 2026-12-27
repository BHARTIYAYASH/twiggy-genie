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
    select = $('#translationLanguage')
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
  const current = () => ({ locale, cloud })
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
  function enable() {
    $('#useSarvam').disabled = !select.value
    $('#useSarvam').textContent =
      $('#translationConsent').checked || $('#naturalConsent').checked
        ? 'Use with Sarvam'
        : 'Use language'
  }
  button.onclick = () => {
    const me = getMe()
    if (!me) return
    select.replaceChildren(new Option('Choose a language', ''))
    for (const [code, name] of Object.entries(me.languageOptions))
      select.add(new Option(name, code))
    select.value = Object.hasOwn(me.languageOptions, locale) ? locale : ''
    $('#translationNotice').hidden = !!me.canTranslate
    $('#consentRow').hidden = !me.canTranslate
    $('#translationConsent').checked = cloud
    $('#naturalRow').hidden = !me.canSpeak
    $('#naturalConsent').checked = natural
    for (const b of picker.querySelectorAll('[data-locale]'))
      b.setAttribute('aria-pressed', String(!cloud && !natural && b.dataset.locale === locale))
    enable()
    picker.showModal()
  }
  for (const b of picker.querySelectorAll('[data-locale]'))
    b.onclick = () => choose(b.dataset.locale)
  select.onchange = enable
  $('#translationConsent').onchange = () => {
    if ($('#translationConsent').checked) $('#naturalConsent').checked = false
    enable()
  }
  $('#naturalConsent').onchange = () => {
    if ($('#naturalConsent').checked) $('#translationConsent').checked = false
    enable()
  }
  $('#useSarvam').onclick = () =>
    choose(
      select.value,
      !!getMe()?.canTranslate && $('#translationConsent').checked,
      !!getMe()?.canSpeak && $('#naturalConsent').checked,
    )
  $('#languageClose').onclick = () => picker.close()
  return {
    current,
    typed: () => ({ natural }),
    apply,
    followUp,
    resetCloud() {
      if (cloud || natural) choose('auto')
    },
  }
}
