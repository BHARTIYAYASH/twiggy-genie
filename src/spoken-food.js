import { parse, dishTerms } from './food-request.js'

const fillers = new Set(
  'मला हवा हवी हवे आहे तो मुझे लगता है ऑर्डर करना चाहिए एक एंड और अ आई थिंक बोथ वुड कुड बी डन नीड टू दिस सो'
    .normalize('NFD')
    .split(' '),
)
const negative = /\b(?:without|avoid|bina|no|minus|excluding|hold the|allergic to|allergy to)\b/

// Collapse recognizable repetitions and conversational filler only. Any leftover
// restriction goes through the same parser as a typed order. No consent or cart edits.
export function spokenFood(message) {
  if (
    !/pizza|burger|sandwich|coffee|pasta|wrap|fries|lemonade|पिज|बर्ग|पिझ/i.test(message) &&
    listedFoods(message.toLowerCase()).length < 2
  )
    return null
  // A dish term can belong to the restaurant name. Let the venue-aware
  // parser handle these requests before moving any words or quantities.
  const request = parse(message)
  if (request.filters.restaurant_id || request.missing) return null
  const normalized = message
    .normalize('NFD')
    .toLowerCase()
    .replace(/पिज़?्ज़?ा|पिज़?ा|पिझ्झा/gu, ' pizza ')
    .replace(/बर्गर्स|बर्गर/gu, ' burger ')
    .replace(/कर दो/gu, ' ')
    .replace(
      /(?:^|\s)(दो|दोन|तीन|चार|एक)(?=\s)/gu,
      (_, count) => ' ' + { दो: 2, दोन: 2, तीन: 3, चार: 4, एक: 1 }[count],
    )
    .replace(/\b(?:mujhe|mala|chahiye|pahije|i want)\b/g, ' ')
    .replace(/\bek\b/g,'1')
    .replace(/\baur\b/g,'and')
    .replace(/आणि|और|एंड/gu, ' and ')
    .replace(/आई डोंट केयर अबाउट कॉस्ट|ऑर्डर करा/gu, ' ')
    .replace(/[\p{Script=Devanagari}]+/gu, (token) => (fillers.has(token) ? ' ' : token))
    .replace(
      /\b(?:no issues|no restrictions|no preferences|no portions|from any restaurant|any restaurant|order that|anyone|just|single|i have|i don't care about cost|i do not care about cost|i think|i should|i need to|i would like to)\b/g,
      ' ',
    )
    .replace(/\b(pizza|burger|dosa|idli|biryani|coffee|wrap|lemonade)s\b/g, '$1')
    .replace(/\bsandwiches\b/g, 'sandwich')
    .replace(/[।,.!?](?!\d)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  const foods = listedFoods(normalized)
  if (!foods.length || foods.length > 3 || (foods.length > 1 && /\bor\b/.test(normalized)))
    return null
  if (
    /\b(?:remove|delete|clear|add|change|make|swap|replace|instead|double|cancel|not|mat|nahi|set|quantity|yes|confirm|reorder)\b/.test(
      normalized,
    )
  )
    return null
  const exclusionIndex = normalized.search(negative)
  if (exclusionIndex >= 0 && listedFoods(normalized.slice(exclusionIndex)).length) return null
  if (/\b(?:egg|fish|prawn)[ -]free\b/.test(normalized)) return null
  const portions = []
  for (const match of normalized.matchAll(dishTerms())) {
    const dish = match[0],
      index = match.index
    const count = normalized
      .slice(0, index)
      .match(/\b(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten) $/)?.[1]
    if (
      count &&
      /(?:under|within|max|below|budget|₹)\s*$/.test(normalized.slice(0, index - count.length - 1))
    ) {
      portions.push([dish])
      continue
    }
    portions.push([dish, count])
  }
  const hasCounts = portions.some(([, count]) => count && !['1', 'one'].includes(count))
  if (hasCounts && portions.length !== foods.length) return null
  let remainder = normalized
  for (const [dish, count] of portions)
    if (count) remainder = remainder.replace(count + ' ' + dish, dish)
  remainder = remainder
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
  const menu = hasCounts
    ? portions.map(([dish, count]) => (count ? count + ' ' + dish : dish))
    : foods
  const explicit =
    foods.length > 1 &&
    !/[?？]/.test(message) &&
    /^(?:please )?order\b|\border that\b|कर दो|ऑर्डर करा/i.test(message.trim())
  return [explicit ? 'order' : 'show', menu.join(' and '), remainder].filter(Boolean).join(' ')
}

export function listedFoods(message) {
  return [...new Set(message.match(dishTerms()) || [])]
}
