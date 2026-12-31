import { normalize } from './db.js'
import { cuisines, dishes, restaurants } from './catalogue.js'

const quantities = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  ek: 1,
  do: 2,
  teen: 3,
  chaar: 4,
}
const names = [
  ...new Set([...dishes.values()].map((d) => d.name.toLowerCase().split(' (')[0])),
].sort((a, b) => b.length - a.length)
export const keywords = [
  'chicken biryani',
  'paneer',
  'dosa',
  'chicken',
  'biryani',
  'idli',
  'sandwich',
  'fries',
  'lemonade',
  'coffee',
  'wrap',
  'shake',
  'pizza',
  'burger',
  'pasta',
  'noodles',
  'salad',
  'fried rice',
  'chole',
  'prawn',
  'egg',
  'mutton',
  'brownie',
  'chikki',
  'khichdi',
  'bhel',
  'dal',
  'sambar',
  'thali',
  'paratha',
  'vada',
  'rice',
  'manchurian',
  'fish',
  'roll',
  'upma',
  'chaat',
]

const terms = new RegExp('\\b(' + [...names, ...keywords].join('|') + ')\\b')
export const dishTerms = () => new RegExp(terms.source, 'g')
// After removing recognised dishes and constraints, unexplained words may
// describe another food. A rice cake is not a request for a plate of rice.
const familiar = new Set(
  (
    'i am im would like want need can could you get me us my a an some the that with in on of for this is ' +
    'and or as please thanks order add bring have send show find browse list options recommend recommendations ' +
    'it make change set quantity double remove delete everything item ' +
    'suggest surprise ready next arrives arrive delivery delivered within under up to less than minutes hot ' +
    'people person servings serving portions portion plates plate office x now today tonight regular large combo special ' +
    'mild not spicy vegetarian veg non nonveg eggetarian jain light healthy breakfast dinner lunch meal food snack ' +
    'sweet dessert meetha mithai hungry something nice anything bhook kuch bhi chahiye shakahari ' +
    'halka chatpata teekha teekhi teekhe tikha mirch mirchi kam mein kar do'
  ).split(' '),
)
function uncertainWords(text, term, cuisine) {
  const words =
    text
      .replace(term || '', '')
      .replace(cuisine?.toLowerCase() || '', '')
      .match(/\p{L}+/gu) || []
  return words.some((w) => !familiar.has(w) && !Object.hasOwn(quantities, w))
}
const exclusion =
  /\b(?:without|no|avoid|allergic to|allergy to|bina|excluding|minus|hold the) (?:any )?/g
const ingredient =
  /^(?:tree[ -]nuts?|peanuts?|nuts?|groundnuts?|milk|lactose|soya? ?beans?|prawns?|shrimp|dairy|eggs?|soya?|gluten|wheat|shellfish|fish|seafood|cheese|cashews?|almonds?)\b/
const knownExclusions = new Set([
  'tree_nut',
  'peanut',
  'dairy',
  'egg',
  'soy',
  'gluten',
  'shellfish',
  'fish',
])

function exclusions(text) {
  const avoid = []
  // Remove restrictions before matching dish names, including every member of a list.
  const foodWord = ingredient.source.slice(1)
  const joins = '(?:\\s+(?:and|or|&)\\s+|\\s*[,/]\\s*)'
  const sharedFree = new RegExp(
    '\\b(' + foodWord + '(?:' + joins + foodWord + ')+)[- ]free\\b',
    'g',
  )
  text = text
    .replace(sharedFree, (_, list) => {
      avoid.push(...list.split(new RegExp(joins)))
      return ' '
    })
    .replace(/\bno spice\b/g, 'mild')
    .replace(/\b(tree[ -]nuts?|[a-z]+)(?:[- ]free| nahi| mat| allergy)\b(?! to)/g, (_, item) => {
      avoid.push(item)
      return ' '
    })
  let unknown = false
  let food = ''
  let end = 0
  for (const match of text.matchAll(exclusion)) {
    food += text.slice(end, match.index)
    end = match.index + match[0].length
    for (;;) {
      const item = text.slice(end).match(ingredient)?.[0]
      if (!item) {
        unknown = true
        break
      }
      avoid.push(item)
      end += item.length
      const join = text
        .slice(end)
        .match(/^(?:\s*,\s*(?:(?:and|or)\s+)?|\s+(?:and|or|&)\s+|\s*\/\s*)/i)
      if (!join) break
      const next = text.slice(end + join[0].length)
      if (
        !next.trim() ||
        /^(?:i |please|order|no |without |bina |under |within |get |find |show |\d)/.test(next)
      )
        break
      end += join[0].length
    }
  }
  food += text.slice(end)
  const aliases = { cheese: 'dairy', cashews: 'tree_nut', almonds: 'tree_nut', prawn: 'shellfish' }
  const exclude = normalize(
    avoid.map((item) =>
      /^soya? ?beans?$/.test(item) ? 'soy' : Object.hasOwn(aliases, item) ? aliases[item] : item,
    ),
  )
  return {
    food,
    exclude,
    unverified:
      unknown ||
      exclude.some((x) => !knownExclusions.has(x)) ||
      /\b(?:vegan|allerg\w*|intoleran\w*)\b/.test(food),
  }
}

function constraints(text) {
  const f = {}
  if (/\bjain\b/.test(text)) f.diet = 'jain'
  else if (/\beggetarian\b/.test(text)) f.diet = 'eggetarian'
  else if (/\b(vegetarian|veg|shakahari)\b/.test(text) && !/\bnon[ -]?veg/.test(text))
    f.diet = 'veg'
  if (/\b(mild|less spicy|not spicy|kam (teekha|mirch|spicy)|light|halka)\b/.test(text))
    f.max_spice = 2
  else if (/\b(spicy|hot|teekha|tikha|chatpata|teekhi|teekhe|mirchi)\b/.test(text)) f.min_spice = 4
  const time = text.match(/(?:(under|below|less than)\s+)?(\d+)\s*(?:minutes?|mins?)\b/)
  if (time) f.max_eta_minutes = Number(time[2]) - (time[1] ? 1 : 0)
  return f
}

export function parse(message) {
  let text = message
    .toLowerCase()
    .trim()
    .replace(/(\d),(\d{3})/g, '$1$2')
    .replace(/\b(biryani|dosa|idli|paratha|thali|roll)s\b/g, '$1')
    .replace(/\bdesert\b/g, 'dessert')
    .replace(/\s+/g, ' ')
  const { food, exclude, unverified } = exclusions(text)
  text = food
  const filters = constraints(text)
  if (exclude.length) filters.exclude_allergens = exclude
  const price = /\b(?:cheapest|least expensive|lowest[- ]price[d]?|sabse sast[ai])\b/
  const speed = /\b(?:fastest|quickest|sabse jaldi)\b/
  if (price.test(text) && speed.test(text))
    return { filters, conflictingRank: true, uncertain: true, unverified }
  if (price.test(text) || speed.test(text)) {
    filters.sort_by = price.test(text) ? 'price' : 'eta'
    text = text.replace(price, '').replace(speed, '').replace(/\s+/g, ' ').trim()
  }
  const money =
    text.match(
      /(?:under|below|less than|within|budget(?: of)?|up to|max(?:imum)?|at most|₹|rs\.?)\s*(?:rs\.?|₹)?\s*(\d+)(?!\d|\s*(?:min|people|person))(?:\s*(?:rupees|rupaye)\b)?(?:\s*(?:se kam|ke andar)\b)?/,
    ) || text.match(/(\d+)\s*(?:(?:rupees|rupaye)\s*)?(?:ke andar|se kam|rupees|rupaye)/)
  const strict = money && /^(under|below|less than)|se kam/.test(money[0])
  const cap = money ? Number(money[1]) - (strict ? 1 : 0) : undefined
  if (money) text = text.replace(money[0], ' ')
  text = text.replace(/\d+\s*(?:minutes?|mins?)\b/g, ' ')
  const restaurant = [...restaurants.values()].find(
    (r) =>
      text.includes(r.name.toLowerCase()) && new RegExp(r.name.toLowerCase() + '\\b').test(text),
  )
  const from = text.match(/\bfrom ([a-z ]+ \d+)\b/)?.[1]
  let missing
  if (restaurant) {
    filters.restaurant_id = restaurant.id
    // A request for the venue's pick delegates ranking only. Leave unknown
    // foods and exclusions in the text for the normal uncertainty checks.
    text = text.replace(/\b(?:whatever|anything) (?:they|you) recommend\b/g, ' ')
    text = text.replace(new RegExp('(?:from |at )?' + restaurant.name.toLowerCase() + '\\b'), '')
  } else if (from) {
    missing = message.match(/\bfrom ([a-z ]+ \d+)\b/i)?.[1] || from
    text = text.replace(from, '')
  }
  const quantity = text.match(
    /\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten|ek|do|teen|chaar)\b(?! (?:i|you|not|we)\b)/,
  )?.[1]
  const qty = quantity ? quantities[quantity] || Number(quantity) : undefined
  const swap =
    /\b(swap|replace|instead|change .* to)\b/.test(text) ||
    /^(?:make (?:it|that) )?(?:less spicy|milder|kam spicy)[.! ]*$/.test(text)
  const destination = swap ? text.split(/ for | with | instead of | to /).at(-1) : text
  const term = destination.match(terms)?.[1]
  const cuisine =
    cuisines.find((c) => destination.includes(c.toLowerCase())) ||
    (/\b(sweet|dessert|meetha|mithai)\b/.test(destination) ? 'Desserts' : undefined)
  if (cuisine) filters.cuisine = cuisine
  if (
    /\b(lunch|dinner|breakfast|meal|food)\b/.test(destination) &&
    cuisine !== 'Desserts' &&
    cuisine !== 'Street Food'
  )
    filters.meal_only = true
  if (term && !(swap && text === destination && /less spicy|milder/.test(text))) {
    filters.query = term
    filters.dish_only = true
  }
  const multiple =
    term &&
    destination.replace(term, '').match(terms) &&
    /(?:\band\b|\bor\b|,|\+|&)/.test(destination)
  const broad =
    /\b(meal|breakfast|lunch|dinner|food|snack|surprise|hungry|bhook|kuch bhi|something|kuch|anything)\b/.test(
      text,
    )
  const uncertain = !missing && uncertainWords(destination, term, cuisine)
  if (uncertain && !swap && !names.includes(term)) {
    delete filters.query
    delete filters.dish_only
  }
  const allergyOnly = exclude.length > 0 && !unverified &&
    /^(?:i am|i'm|i have an?|please)?[.! ]*$/i.test(food.trim())
  return { qty, filters, cap, strict, swap, missing, unverified, multiple, uncertain, broad, allergyOnly }
}

// The interpreter can only narrow a search. The caller always presents inferred
// dishes as choices and never treats an inference as consent to edit a cart.
export function refine(req, hints) {
  if (!hints || (!hints.query && !hints.cuisine && !hints.meal_only)) return false
  if (hints.query && !names.some((name) => name.includes(hints.query.toLowerCase()))) return false
  if (hints.cuisine && !cuisines.some((c) => c.toLowerCase() === hints.cuisine.toLowerCase()))
    return false
  const { filters } = req
  if (!filters.query && hints.query) {
    filters.query = hints.query
    filters.dish_only = true
  }
  if (filters.min_spice === undefined && filters.max_spice === undefined) {
    if (hints.min_spice != null) filters.min_spice = hints.min_spice
    if (hints.max_spice != null) filters.max_spice = hints.max_spice
  }
  for (const field of ['cuisine', 'max_eta_minutes', 'meal_only', 'diet']) {
    if (filters[field] === undefined && hints[field] != null) filters[field] = hints[field]
  }
  if (hints.exclude_allergens?.length)
    filters.exclude_allergens = normalize([
      ...(filters.exclude_allergens || []),
      ...hints.exclude_allergens,
    ])
  req.cap ??= hints.max_price
  req.qty ??= hints.quantity
  return true
}
