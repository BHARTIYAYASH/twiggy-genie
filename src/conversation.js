import { continuation } from './indic.js'
import { spokenFood } from './spoken-food.js'
import { randomInt } from 'node:crypto'
import { z } from 'zod'
import { normalizeDigits } from '../public/phrases.js'
import { nativeVoices } from './speech.js'
import { parse } from './food-request.js'

const simple = {
  cheapest: 'which is cheapest',
  fastest: 'which is fastest',
  mildest: 'which is least spicy',
  list: 'read my options',
  total: 'how much',
  review: 'review cart',
  track: 'track my order',
  pause: 'no',
}
const planSchema = z.union([
  z.strictObject({
    action: z.enum([...Object.keys(simple), 'pickCheapest', 'pickFastest', 'welcome', 'clarify']),
  }),
  z.strictObject({
    action: z.literal('search'),
    query: z
      .string()
      .trim()
      .min(1)
      .max(160)
      .regex(/^[a-zA-Z0-9 ₹,-]+$/),
  }),
  z.strictObject({ action: z.literal('select'), number: z.number().int().min(1).max(3) }),
  z.strictObject({ action: z.literal('quantity'), number: z.number().int().min(1).max(50) }),
])
const numbers = (text) =>
  normalizeDigits(text)
    .replace(/(\d),(?=\d{3}\b)/g, '$1')
    .match(/\d+/g) ?? []
const ask = (text) => ({ answer: { kind: 'clarify', text } })
const uncertain = () =>
  ask('Could you tell me which dish you want, how many portions, and any restrictions?')
function safeQuery(query, message, previous) {
  if (
    /\b(yes|clear|add|order|cancel|switch|approve|select|reset|confirm|place|remove|reorder|usual|delete|track|choose|swap|replace|instead|change)\b/i.test(
      query,
    )
  )
    return false
  const parsed = parse(query)
  if (parsed.unverified || parsed.multiple || parsed.swap || parsed.uncertain) return false
  const original = numbers(message),
    requested = numbers(query)
  if (original.some((n) => !requested.includes(n))) return false
  const known = [...original, ...numbers(previous || '')]
  // A quantity can be spoken in words. Never silently introduce a price or deadline.
  if (requested.some((n) => !known.includes(n) && Number(n) !== parsed.qty)) return false
  if (parsed.cap !== undefined && !known.includes(String(parsed.cap + (parsed.strict ? 1 : 0))))
    return false
  if (
    parsed.filters.max_eta_minutes !== undefined &&
    !known.includes(String(parsed.filters.max_eta_minutes))
  )
    return false
  return true
}

export async function planTurn(speech, message, locale, state, cart) {
  const raw = normalizeDigits(message).trim()
  const pending = state.preview
  // The authorization path reads only the original transcript and server state.
  // No generated or translated turn can produce a checkout instruction.
  if (pending && state.challenge && /^[\d\s,₹]+[.।۔]?$/.test(raw)) {
    const expected = String(pending.total) + ' ' + state.challenge
    const given = raw
      .replace(/^₹\s*/, '')
      .replace(/[.।۔]$/, '')
      .replace(/(\d),(?=\d{3}\s)/g, '$1')
      .replace(/[,\s]+/g, ' ')
    // Saaras sometimes joins the amount and spoken three-digit code into a single number.
    const matches = given === expected || given === String(pending.total) + state.challenge
    if (matches && state.challengeId === pending.id && state.challengeSecond === !!state.second) {
      delete state.challenge
      return {
        command:
          'yes ' + (state.second ? 'confirm again' : 'place order') + ' for ' + pending.total,
      }
    }
    return { command: 'how much' }
  }
  if (message.length > 500 || /@|https?:|www\.|(?:\p{Nd}[-. ()]*){7}/iu.test(message))
    return uncertain()
  const next = continuation(message, locale, state)
  if (next) {
    if (next.command?.startsWith('show ')) state.voiceQuery = next.command
    return { ...next, local: true }
  }
  const requested = spokenFood(message)
  if (requested) {
    state.voiceQuery = requested
    state.lastSearch = requested
    return { command: requested, local: true }
  }
  const options = state.offered?.options || []
  const context = {
    locale,
    previous: state.voiceQuery,
    reviewing: !!pending,
    options: options.map(({ dish }, i) => ({ position: i + 1, name: dish.name })),
    cart: cart.items.map(({ name, quantity }) => ({ name, quantity })),
  }
  let plan
  try {
    plan = planSchema.parse(await speech.plan(message, context))
  } catch {
    return ask('I could not understand that turn. Please try again or use the order card.')
  }
  const { action, number, query } = plan
  if (action === 'welcome')
    return ask(
      'Hello! What would you like to eat today? You can tell me your budget and food preferences.',
    )
  if (action === 'search' && safeQuery(query, message, state.voiceQuery)) {
    state.voiceQuery = query
    state.lastSearch = 'show ' + query
    return { command: 'show ' + query }
  }
  if (action === 'select' && options[number - 1]) return { command: 'option ' + number }
  if (action === 'quantity' && cart.items.length === 1) return { command: 'make it ' + number }
  if ((action === 'pickCheapest' || action === 'pickFastest') && options.length) {
    const scores = options.map(({ quantity, dish }) =>
      action === 'pickCheapest' ? quantity * dish.price : dish.eta_minutes,
    )
    const best = Math.min(...scores)
    if (scores.filter((n) => n === best).length !== 1)
      return { command: action === 'pickCheapest' ? simple.cheapest : simple.fastest }
    return { command: 'option ' + (scores.indexOf(best) + 1) }
  }
  if (Object.hasOwn(simple, action)) {
    if (['cheapest', 'fastest', 'mildest', 'list'].includes(action) && !options.length)
      return uncertain()
    if (action === 'pause') delete state.voiceQuery
    return { command: simple[action] }
  }
  return uncertain()
}

function summary(answer, cart, state) {
  const { kind, options, highlighted, order } = answer
  if (kind === 'preview' || kind === 'second') {
    if (
      !state.challenge ||
      state.challengeId !== state.preview.id ||
      state.challengeSecond !== !!state.second
    ) {
      let code
      do {
        code = String(randomInt(100, 1000))
      } while (code === state.lastCode)
      state.lastCode = state.challenge = code
      state.challengeId = state.preview.id
      state.challengeSecond = !!state.second
    }
    const items = cart.items.map((d) => d.quantity + ' × ' + d.name).join(', ')
    const note =
      kind === 'second'
        ? 'Please confirm again. '
        : cart.requires_double_confirmation
          ? 'Two confirmations are needed. '
          : ''
    return (
      items +
      '. Total ₹' +
      cart.total +
      '. Delivery in ' +
      cart.eta_minutes +
      ' minutes. ' +
      note +
      'To approve, say the total followed by code ' +
      state.challenge +
      '. You can also ask for changes.'
    )
  }
  delete state.challenge
  const missing = answer.missingFoods?.length
    ? 'I couldn’t find ' +
      answer.missingFoods.join(' or ') +
      ' in ' +
      answer.searchCity +
      ' within your preferences. '
    : ''
  if (options?.length) {
    const list = options.flatMap(({ dish, quantity }, i) =>
      highlighted && !highlighted.includes(i)
        ? []
        : [
            'Option ' +
              (i + 1) +
              ': ' +
              quantity +
              ' × ' +
              dish.name +
              ', ₹' +
              quantity * dish.price +
              ', ' +
              dish.eta_minutes +
              ' minutes.',
          ],
    )
    return (
      (kind === 'unavailable' ? (missing || 'No exact match. ') + 'Here are alternatives. ' : '') +
      list.join(' ') +
      ' Which would you like?'
    )
  }
  if (kind === 'ordered') {
    delete state.voiceQuery
    return 'Your order was placed for ₹' + order.total + '. Would you like delivery updates?'
  }
  if (kind === 'tracking')
    return 'Your order is ' + order.status.toLowerCase().replaceAll('_', ' ') + '.'
  // Never forward arbitrary commerce errors, stored profiles or addresses to a provider.
  if (kind === 'paused') return 'I have paused ordering. Your cart is unchanged.'
  if (missing) return missing + 'What other dish would you like?'
  if (kind === 'unavailable')
    return 'I could not find a matching dish within your restrictions. What else would you like?'
  return (
    answer.safePrompt ||
    'What food would you like? Please mention your budget and any ingredients to avoid.'
  )
}

export async function spokenReply(
  answer,
  cart,
  state,
  locale,
  speech,
  translate,
  deviceVoice,
  voice,
) {
  const english = summary(answer, cart, state)
  const translated =
    locale === 'en-IN' ? english : await translate?.(english, 'en-IN', locale).catch(() => null)
  const text = translated || english
  const audioLocale =
    translated && (nativeVoices.includes(locale) || deviceVoice) ? locale : 'en-IN'
  const spoken = audioLocale === 'en-IN' ? english : text
  const audio =
    voice && nativeVoices.includes(audioLocale)
      ? await speech.speak(spoken, audioLocale).catch(() => null)
      : null
  return { text, spoken, audio, audioLocale, challenge: state.challenge }
}
