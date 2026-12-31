import { normalizeDigits } from '../public/phrases.js'

// Sarvam's translation identifiers differ from browser BCP 47 tags for Odia.
export const languages = Object.freeze({
  'as-IN': 'অসমীয়া · Assamese',
  'bn-IN': 'বাংলা · Bengali',
  'brx-IN': 'बड़ो · Bodo',
  'doi-IN': 'डोगरी · Dogri',
  'gu-IN': 'ગુજરાતી · Gujarati',
  'hi-IN': 'हिन्दी · Hindi',
  'kn-IN': 'ಕನ್ನಡ · Kannada',
  'ks-IN': 'کٲشُر · Kashmiri',
  'kok-IN': 'कोंकणी · Konkani',
  'mai-IN': 'मैथिली · Maithili',
  'ml-IN': 'മലയാളം · Malayalam',
  'mni-IN': 'ꯃꯤꯇꯩꯂꯣꯟ · Manipuri',
  'mr-IN': 'मराठी · Marathi',
  'ne-IN': 'नेपाली · Nepali',
  'od-IN': 'ଓଡ଼ିଆ · Odia',
  'pa-IN': 'ਪੰਜਾਬੀ · Punjabi',
  'sa-IN': 'संस्कृतम् · Sanskrit',
  'sat-IN': 'ᱥᱟᱱᱛᱟᱲᱤ · Santali',
  'sd-IN': 'سنڌي · Sindhi',
  'ta-IN': 'தமிழ் · Tamil',
  'te-IN': 'తెలుగు · Telugu',
  'ur-IN': 'اردو · Urdu',
})
export const locales = ['auto', 'en-IN', ...Object.keys(languages)]
function numbers(text) {
  return (
    normalizeDigits(text)
      .match(/[0-9]+/g)
      ?.join('|') ?? ''
  )
}
export function makeTranslator(env = process.env, fetcher = fetch) {
  const key = env.SARVAM_API_KEY?.trim()
  if (!key) return
  const allowance = Number(env.SARVAM_DAILY_CHARS ?? 10000)
  const cache = new Map()
  let spent = 0,
    day = '',
    active = 0,
    pauseUntil = 0
  return async function translate(input, source, target, cacheHint = false) {
    if (
      !locales.includes(source) ||
      !locales.includes(target) ||
      source === 'auto' ||
      target === 'auto'
    )
      return null
    if (
      !input.trim() ||
      input.length > 500 ||
      /@|https?:|www\.|(?:\p{Nd}[-. ()]*){7}/iu.test(input)
    )
      return null
    // Only prewritten English interface hints can enter this cache.
    const cacheKey = cacheHint && source === 'en-IN' ? target + '|' + input : null
    if (cacheKey && cache.has(cacheKey)) return cache.get(cacheKey)
    const today = new Date().toISOString().slice(0, 10)
    if (today !== day) {
      day = today
      spent = 0
    }
    if (
      active >= 3 ||
      Date.now() < pauseUntil ||
      !Number.isSafeInteger(allowance) ||
      spent + input.length > allowance
    )
      return null
    spent += input.length
    active++
    try {
      const response = await fetcher('https://api.sarvam.ai/translate', {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(3500),
        headers: { 'Content-Type': 'application/json', 'api-subscription-key': key },
        body: JSON.stringify({
          input,
          source_language_code: source,
          target_language_code: target,
          model: 'sarvam-translate:v1',
          mode: 'formal',
        }),
      })
      if (!response.ok) {
        pauseUntil = Date.now() + 30000
        return null
      }
      let raw = ''
      const decoder = new TextDecoder()
      for await (const part of response.body) {
        raw += decoder.decode(part, { stream: true })
        if (raw.length > 12000) return null
      }
      const output = JSON.parse(raw + decoder.decode()).translated_text
      if (
        typeof output !== 'string' ||
        !output.trim() ||
        output.includes(key) ||
        output.length > 700 ||
        /[<>\p{Cc}\p{Cf}]/u.test(output) ||
        numbers(output) !== numbers(input)
      )
        return null
      if (cacheKey) cache.set(cacheKey, output.trim())
      return output.trim()
    } catch {
      pauseUntil = Date.now() + 10000
      return null
    } finally {
      active--
    }
  }
}

const hints = {
  translation:
    'Check this English draft carefully before sending. Verify the food, allergies, price and quantity.',
  options: 'Choose a dish from these options.',
  preview: 'Check the dish, address, total and delivery time before confirming.',
  second: 'Please review your large order and confirm a second time.',
  ordered: 'Your order has been placed.',
  tracking: 'Here is the status of your order.',
  paused: 'No order was placed.',
  unavailable: 'This request could not be fulfilled. Please check the details below.',
  clarify: 'Please specify the dish and your food restrictions.',
}

export async function draftReply(message, locale, translate) {
  if (!translate)
    return {
      kind: 'clarify',
      text: 'Please use English, हिन्दी or मराठी, or enable translation in the language menu.',
    }
  const draft = await translate(message, locale, 'en-IN')
  // Never return approvals, destructive actions or model instructions as ready-to-use drafts.
  if (
    !draft ||
    !/[a-z]/i.test(draft) ||
    /\b(yes|ok|okay|confirm|approve|cancel|clear|delete|place|reset|remove|ignore|instructions?|system|haan|ha|track|reorder|usual|select|choose|switch)\b|https?:/i.test(
      draft,
    )
  )
    return {
      kind: 'clarify',
      text: 'I couldn’t verify this translation. Please rephrase or type your order in English. Nothing was submitted.',
    }
  return { kind: 'translation', draft, text: hints.translation + ' ' + draft }
}

export async function translatedHint(answer, locale, translate) {
  if (!translate || !hints[answer.kind]) return null
  return translate(hints[answer.kind], 'en-IN', locale, true)
}
