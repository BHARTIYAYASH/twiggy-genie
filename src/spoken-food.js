import { parse, dishTerms } from './food-request.js'

const fillers = new Set(
  'तो मुझे लगता है ऑर्डर करना चाहिए एक एंड और अ आई थिंक बोथ वुड कुड बी डन नीड टू दिस सो'
    .normalize('NFD')
    .split(' '),
)
const negative = /\b(?:without|avoid|bina|no|minus|excluding|hold the|allergic to|allergy to)\b/

// Collapse recognizable repetitions and conversational filler only. Any leftover
// restriction goes through the same parser as a typed order. No consent or cart edits.
export function spokenFood(message) {
  if (!/pizza|burger|पिज|बर्ग|पिझ/i.test(message) && listedFoods(message.toLowerCase()).length < 2)
    return null
  const normalized = message
    .normalize('NFD')
    .toLowerCase()
    .replace(/पिज़?्ज़?ा|पिज़?ा|पिझ्झा/gu, ' pizza ')
    .replace(/बर्गर्स|बर्गर/gu, ' burger ')
    .replace(/आई डोंट केयर अबाउट कॉस्ट|कर दो/gu, ' ')
    .replace(/[\p{Script=Devanagari}]+/gu, (token) => (fillers.has(token) ? ' ' : token))
    .replace(
      /\b(?:no issues|no restrictions|no preferences|no portions|from any restaurant|any restaurant|order that|anyone|just|single|i have|i don't care about cost|i do not care about cost|i think|i should|i need to|i would like to)\b/g,
      ' ',
    )
    .replace(/\b(pizza|burger|dosa|idli|biryani)s\b/g, '$1')
    .replace(/[।,.!?](?!\d)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  const foods = listedFoods(normalized)
  if (!foods.length || foods.length > 3) return null
  if (
    /\b(?:remove|delete|clear|add|change|make|swap|replace|instead|double|cancel|not|mat|nahi|set|quantity|yes|confirm|reorder)\b/.test(
      normalized,
    )
  )
    return null
  const exclusionIndex = normalized.search(negative)
  if (exclusionIndex >= 0 && listedFoods(normalized.slice(exclusionIndex)).length) return null
  if (/\b(?:egg|fish|prawn)[ -]free\b/.test(normalized)) return null
  const remainder = normalized
    .replace(dishTerms(), ' ')
    .replace(/\b(?:a|an|one|and|or|order|show|get me|please)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (/\b(?:no|without|avoid|bina)\s*$/.test(remainder)) return null
  // Validate without stripping ingredient connectors. Unrecognized words must
  // never be silently converted into a more permissive search.
  if (/\b(?:without|avoid|bina|no)\b.*\b(?:and|or)\b/.test(normalized)) return null
  const check = parse(foods[0] + ' ' + remainder)
  if (check.uncertain || check.unverified || check.swap || check.multiple || !check.filters.query)
    return null
  return ['show', foods.join(' and '), remainder].filter(Boolean).join(' ')
}

export function listedFoods(message) {
  return [...new Set(message.match(dishTerms()) || [])]
}
