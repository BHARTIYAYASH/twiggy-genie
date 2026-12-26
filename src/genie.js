import { Problem, normalize, strictestDiet, boundedRequestExclusions } from './db.js'
import { interpretation } from './interpreter.js'
import { cuisines, dishes, restaurants, restriction, listings } from './catalogue.js'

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
const names = [...new Set([...dishes.values()].map((d) => d.name.toLowerCase().split(' (')[0]))].sort(
  (a, b) => b.length - a.length,
)
const keywords = [
  'chicken biryani',
  'paneer',
  'dosa',
  'chicken',
  'biryani',
  'idli',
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
  'biryani',
  'rice',
  'manchurian',
  'fish',
  'roll',
  'upma',
  'chaat',
]
const yes =
  /^(yes( please)?|yes[, ]+place (the )?order|confirm|place (it|order|the order)|haan( ji)?|ha|han|हाँ|जी हाँ)[. !]*$/i
const ask = (text) => ({ kind: 'clarify', text })
const refuse = (text) => ({ kind: 'unavailable', text })
function preview(state, p, lead = '') {
  state.preview = p.confirmation_id
  state.previewExpires = p.expires_at
  const lines = p.items.map((i) => i.quantity + ' × ' + i.name).join(', ')
  const warning = p.requires_double_confirmation ? ' Above ₹2,000, I’ll ask twice.' : ''
  return {
    kind: 'preview',
    text:
      lead +
      lines +
      ' from ' +
      p.restaurant +
      ' for ₹' +
      p.total +
      '. Delivery to ' +
      p.address +
      ' in about ' +
      p.eta_minutes +
      ' min.' +
      warning +
      ' Place this order?',
    expires_at: p.expires_at,
    requires_double_confirmation: p.requires_double_confirmation,
  }
}
function hardRules(...sources) {
  return sources.reduce((rules, item) => ({
    diet: strictestDiet(rules.diet, item?.diet),
    exclude_allergens: boundedRequestExclusions([...rules.exclude_allergens, ...(item?.exclude_allergens || [])]),
  }), { exclude_allergens: [] })
}
function resetRequest(state) {
  delete state.filters
  delete state.cap
  delete state.unverifiedRestriction
}
function rememberHardRules(state, cart, filters, cap) {
  state.filters = { ...state.filters, ...hardRules(cart.request_restrictions, state.filters, filters) }
  if (cap !== undefined) state.cap = Math.min(state.cap ?? Infinity, cap)
}
async function persistExplicit(state, cart, filters, cap, call) {
  const saved = hardRules(cart.request_restrictions)
  const rules = hardRules(saved, filters)
  if (saved.diet !== rules.diet ||
      rules.exclude_allergens.some((key) => !saved.exclude_allergens.includes(key)) ||
      (cap !== undefined && cap < cart.budget)) {
    cart = await call('add_to_cart', {
      operation: 'restrict', expected_revision: cart.revision, ...rules,
      max_total: cap !== undefined && cap < cart.budget ? cap : undefined,
    })
    state.cartRevision = cart.revision
  }
  return cart
}
async function reviewCart(state, cart, p, call, lead = '') {
  if (state.unverifiedRestriction || cart.request_restrictions?.exclude_allergens.some((key) => key.startsWith('unverified_')))
    return refuse('I can’t verify an excluded ingredient. Clear the cart to start a new request.')
  if (!cart.items.length) return ask('Your cart is empty. What would you like to eat?')
  const rules = hardRules(cart.request_restrictions, state.filters)
  if (cart.items.some((i) => restriction(i, { diet: rules.diet, allergens: rules.exclude_allergens })))
    return refuse('The current cart conflicts with your restriction. Remove the affected item or clear the cart.')
  const limit = Math.min(p.budget, state.cap ?? Infinity, cart.budget)
  if (cart.total > limit)
    return refuse('The current cart exceeds your ₹' + limit + ' limit. Reduce it before reviewing.')
  // A compatible cart can acquire a new request constraint without changing
  // quantities. The transactional write also revokes a stale preview.
  const saved = hardRules(cart.request_restrictions)
  if (saved.diet !== rules.diet ||
      rules.exclude_allergens.some((key) => !saved.exclude_allergens.includes(key)) ||
      limit < cart.budget) {
    cart = await call('add_to_cart', {
      operation: 'restrict',
      expected_revision: cart.revision, ...rules,
      max_total: limit < p.budget ? limit : undefined,
    })
  }
  state.cartRevision = cart.revision
  return preview(state, await call('preview_order'), lead)
}
function constraints(text) {
  const f = {}
  if (/\bjain\b/.test(text)) f.diet = 'jain'
  else if (/\b(eggetarian|ovo[ -]?vegetarian)\b/.test(text)) f.diet = 'eggetarian'
  else if (/\b(vegetarian|veg|shakahari)\b/.test(text) && !/\bnon[ -]?veg/.test(text)) f.diet = 'veg'
  if (/\b(mild|less spicy|not spicy|no spice|kam (teekha|mirch|spicy))\b/.test(text)) f.max_spice = 2
  else if (/\b(spicy|hot|teekha|tikha|chatpata|teekhi|teekhe|mirchi)\b/.test(text)) f.min_spice = 4
  const time = text.match(/(\d+)\s*(?:minutes?|mins?|minute mein)\b/)
  if (time) f.max_eta_minutes = Number(time[1])
  const exclusions = [
    'tree nuts?',
    'peanuts?',
    'nuts?',
    'groundnuts?',
    'milk',
    'lactose',
    'soya beans?',
    'soybeans?',
    'prawns?',
    'shrimp',
    'dairy',
    'eggs?',
    'soy',
    'soya',
    'gluten',
    'wheat',
    'shellfish',
    'fish',
    'seafood',
    'paneer',
    'chicken',
    'cheese',
    'onion',
    'garlic',
    'sesame',
    'cashews?',
    'almonds?',
  ]
  const remove = []
  for (const key of exclusions) {
    const match = text.match(
      new RegExp(
        '\\b(?:without|no|avoid|allergic to|allergy to|bina|excluding) (?:any )?(' +
          key +
          ')\\b|\\b(' +
          key +
          ')(?:[- ]free| nahi| mat| allergy)\\b',
      ),
    )
    if (match) remove.push(match[1] || match[2])
  }
  const list = text.match(
    /(?:without|no|avoid|allergic to|allergy to|bina|excluding) (?:any )?((?:[a-z]+(?:, | and | or | & ))+[a-z]+)/,
  )
  if (list)
    for (const phrase of list[1].split(/, | and | or | & /))
      if (exclusions.some((k) => new RegExp('^' + k + '$').test(phrase))) remove.push(phrase)
  // Parse the whole list, not just the known members: "no peanuts and
  // mustard" must not become merely "no peanuts". Unknown restrictions
  // are a clarification/refusal, never permission to offer an item.
  const ingredient = new RegExp('^(' + exclusions.join('|') + ')\\b')
  for (const lead of text.matchAll(/\b(?:without|no|avoid|allergic to|allergy to|bina|excluding) (?:any )?/g)) {
    let rest = text.slice(lead.index + lead[0].length)
    if (/^(?:spice\b|(?:more|later) than \d)/.test(rest)) continue
    while (true) {
      const known = rest.match(ingredient)
      if (!known) {
        f.unknownRestriction = true
        break
      }
      remove.push(known[1])
      rest = rest.slice(known[0].length)
      const sep = rest.match(/^\s*(?:,\s*(?:and |or )?|and |or |&\s*)/)
      if (!sep) break
      rest = rest.slice(sep[0].length).trim()
      if (!rest || /^(?:i\b|i['’]m\b|under\b|below\b|within\b|in \d|please\b|with\b|vegetarian\b|vegan\b|veg\b|jain\b|for\b|make\b|arrive\b|\d+\s*(?:rupees|rupaye|ke andar|se kam|minutes?|mins?)\b|₹\s*\d)/.test(rest)) break
    }
  }
  for (const suffix of text.matchAll(/\b([a-z]+)(?:[- ]free| allergy)\b/g))
    if (!ingredient.test(suffix[1])) f.unknownRestriction = true
  if (remove.length) f.exclude_allergens = normalize(remove.map((x) => (x === 'cheese' ? 'dairy' : x)))
  return f
}
function parse(text) {
  text = text
    .toLowerCase()
    .replace(/(\d),(\d{3})/g, '$1$2')
    .replace(/\bbiryanis\b/g, 'biryani')
    .replace(/\bdosas\b/g, 'dosa')
    .replace(/\bdesert\b/g, 'dessert')
    .replace(/\s+/g, ' ')
  const filters = constraints(text)
  const unknownRestriction = filters.unknownRestriction
  delete filters.unknownRestriction
  const money =
    text.match(
      /(?:under|below|less than|within|budget(?: of)?|up to|max(?:imum)?|at most|no more than|₹|rs\.?)\s*(?:rs\.?|₹)?\s*(\d+)(?!\d|\s*(?:min|people|person))/,
    ) || text.match(/(\d+)\s*(?:rupees|rupaye|ke andar|se kam)/)
  const cap = money
    ? Math.max(0, Number(money[1]) - (/^(under|below|less than)|se kam/.test(money[0]) ? 1 : 0))
    : undefined
  if (money) text = text.replace(money[0], ' ')
  text = text.replace(/\d+\s*(?:minutes?|mins?)\b/g, ' ')
  const restaurant = [...restaurants.values()].find(
    (r) =>
      text.includes(r.name.toLowerCase()) &&
      !text.includes(r.name.toLowerCase() + '0') &&
      new RegExp(r.name.toLowerCase() + '\\b').test(text),
  )
  const from = text.match(/\bfrom ([a-z ]+ \d+)\b/)?.[1]
  if (restaurant) {
    filters.restaurant_id = restaurant.id
    text = text.replace(restaurant.name.toLowerCase(), '')
  } else if (from) return { missing: from, filters, cap, unknownRestriction }
  const quantity =
    text.match(
      /\b(?:for |make (?:it |that )?|order |get |add |x |^)(\d+|one|two|three|four|five|six|seven|eight|nine|ten|ek|do|teen|chaar)\b/,
    )?.[1] ||
    text.match(
      /\b(\d+|two|three|four|five|ek|do|teen) (?=portions|plates|people|servings|paneer|chicken|dosa|biryani)/,
    )?.[1]
  const qty = quantity ? quantities[quantity] || Number(quantity) : undefined
  const swap = /\b(swap|replace|instead|change .* to|less spicy|milder|kam spicy)\b/.test(text)
  const destination = swap ? text.split(/ for | with | instead of | to /).at(-1) : text
  const food = destination
    .replace(
      /\b(?:no|without|avoid|allergic to|bina) (?:peanuts?|nuts?|dairy|eggs?|soy|gluten|shellfish|fish|chicken)\b/g,
      '',
    )
    .replace(/\begg[- ]free\b/g, '')
  const term = [...names, ...keywords].find((n) => new RegExp('\\b' + n + '\\b').test(food))
  const cuisine =
    cuisines.find((c) => food.includes(c.toLowerCase())) ||
    (/\b(sweet|dessert|meetha|mithai)\b/.test(food) ? 'Desserts' : undefined)
  if (cuisine) filters.cuisine = cuisine
  if (/\b(lunch|dinner|breakfast|meal|food)\b/.test(food) && !cuisine && !term) filters.meal_only = true
  if (term && !(swap && text === destination && /less spicy|milder/.test(text))) filters.query = term
  if (/\b(healthy|light|halka)\b/.test(text) && !term && !cuisine) filters.max_spice = 2
  if (filters.query) filters.dish_only = true
  return { qty, filters, cap, swap, text, unknownRestriction }
}
const inspiration = [
  [0, 'Spicy paneer', 'Under ₹300', 'Order spicy paneer under ₹300'],
  [2, 'Dosa in a hurry', 'Within 30 min', 'Order a dosa within 30 minutes'],
  [3, 'Noodle craving', 'Under ₹350', 'Get me noodles under ₹350'],
  [4, 'Street food', 'Under ₹200', 'Order street food under ₹200'],
  [1, 'Biryani time', 'Under ₹400', 'Order biryani under ₹400'],
  [5, 'Something sweet', 'Dessert under ₹180', 'Order dessert under ₹180'],
  [6, 'Light lunch', 'Jain-friendly', 'Get me a light Jain lunch'],
  [8, 'A little milder', 'Low on spice', 'Order a mild meal'],
  [7, 'Coastal flavours', 'Fish fry', 'Order fish fry'],
]
export function suggestions(profile, hour = new Date(Date.now() + 19800000).getUTCHours()) {
  const priority =
    hour >= 6 && hour < 11
      ? [2, 8]
      : hour >= 11 && hour < 15
        ? [6, 1]
        : hour >= 15 && hour < 18
          ? [4, 3]
          : hour >= 18 && hour < 23
            ? [1, 8]
            : [0, 2]
  const rank = (id) => (priority.includes(id) ? priority.indexOf(id) : 2)
  return inspiration
    .filter(([id, , , message]) => {
      if (hour >= 6 && hour < 11 && id === 6) return false
      const { filters, cap } = parse(message)
      return listings(profile, { ...filters, max_price: cap }).restaurants.length > 0
    })
    .sort(([a], [b]) => rank(a) - rank(b))
}
async function turn(message, state, p, call, interpreter) {
  const text = message.toLowerCase().trim()
  const offered = state.offered
  delete state.offered
  const pending = state.preview,
    second = state.second,
    expires = state.previewExpires
  delete state.preview
  delete state.second
  delete state.previewExpires
  if (yes.test(text)) {
    if (!pending)
      return ask('I need to show you a current preview first. What would you like to review?')
    try {
      const order = await call('place_order', { confirmation_id: pending, confirm_high_value: !!second })
      resetRequest(state)
      return {
        kind: 'ordered',
        text:
          'Order placed with ' +
          order.restaurant +
          ' for ₹' +
          order.total +
          '. I’ll follow the delivery here.',
        order,
      }
    } catch (e) {
      if (e.code !== 'SECOND_CONFIRMATION') throw e
      state.preview = pending
      state.second = true
      state.previewExpires = expires
      return {
        kind: 'second',
        expires_at: expires,
        requires_double_confirmation: true,
        text:
          'This order is above ₹2,000. ' +
          e.message.split(' exceeds')[0] +
          ' in total. Please say yes again to confirm.',
      }
    }
  }
  if (/^(no|no thanks|stop|nah|nahi|cancel)[.! ]*$/.test(text))
    return { kind: 'paused', text: 'I haven’t placed anything. You can edit your cart or clear it.' }
  if (/\b(?:do not|don['’]?t|dont|never|no need to|mat)\s+(?:order|buy|add|get|place|confirm)\b/.test(text))
    return { kind: 'paused', text: 'I haven’t changed your cart. Tell me what you would like instead.' }
  if (/\b(track|status|where is|kahan hai|cancel (my |the )?order)\b/.test(text)) {
    const current = await call('track_order')
    const order = /^(please )?cancel (my |the )?(last )?order( please)?[.! ]*$/.test(text)
      ? await call('cancel_order', { order_id: current.order_id })
      : current
    return {
      kind: 'tracking',
      order,
      text: order.restaurant + ' · ' + order.status.toLowerCase().replaceAll('_', ' '),
    }
  }
  let cart = await call('view_cart')
  if (!cart.items.length && state.cartRevision !== undefined && state.cartRevision !== cart.revision)
    resetRequest(state)
  state.cartRevision = cart.revision
  if (/^(clear|empty|remove everything)/.test(text)) {
    const cleared = await call('add_to_cart', { operation: 'clear', expected_revision: cart.revision })
    state.cartRevision = cleared.revision
    resetRequest(state)
    return { kind: 'cleared', text: 'Cart cleared. What are you in the mood for?' }
  }
  if (/^(?:(?:review|preview)(?: (?:my |the )?cart)?|check ?out|show (?:my |the )?cart|cart)(?: please)?[.! ]*$/.test(text))
    return reviewCart(state, cart, p, call)
  const selection = text.match(/^(?:choose|select|pick) (d\d{4})$/i)
  const ordinal = ['first', 'second', 'third'].findIndex((word) =>
    new RegExp('^(?:the )?' + word + '(?: one)?$').test(text),
  )
  if (selection || ordinal >= 0) {
    const id = selection?.[1].toUpperCase() ?? offered?.ids[ordinal]
    if (!offered?.ids.includes(id) || offered.revision !== cart.revision)
      return ask('Those choices have changed. What should I look for?')
    const next = await call('add_to_cart', { ...offered.edit, dish_id: id })
    state.filters = offered.filters
    state.cap = offered.edit.max_total ?? p.budget
    return reviewCart(state, next, p, call)
  }
  if (/\bvegan\b/.test(text)) {
    state.unverifiedRestriction = true
    await persistExplicit(state, cart, { exclude_allergens: ['unverified_vegan'] }, undefined, call)
    return refuse('The menus do not verify vegan ingredients. I won’t add this item.')
  }
  const req = parse(text)
  if (req.unknownRestriction) {
    state.unverifiedRestriction = true
    await persistExplicit(state, cart, { ...req.filters, exclude_allergens: [...(req.filters.exclude_allergens || []), 'unverified_ingredient'] }, req.cap, call)
    return refuse('I can’t verify every excluded ingredient from these menus. Clear the cart to start a new request.')
  }
  const { filters, swap } = req
  let { qty, cap } = req
  cart = await persistExplicit(state, cart, filters, cap, call)
  rememberHardRules(state, cart, filters, cap)
  if (req.missing)
    return refuse('I couldn’t find ' + req.missing.replace(/\b[a-z]/g, (letter) => letter.toUpperCase()) + ' in ' + p.city + '. Try a different restaurant, or tell me a type of food so I can look for open venues.')
  if ((state.unverifiedRestriction || cart.request_restrictions?.exclude_allergens.some((key) => key.startsWith('unverified_'))) && !/^(remove|delete)\b/.test(text))
    return refuse('I can’t verify an excluded ingredient. Clear the cart to start a new request.')
  const usual = /\b(usual|order again|reorder|last meal|same as last time)\b/.test(text)
  if (
    usual &&
    !/^(?:(?:get|order|repeat) )?(?:my |the )?(usual|reorder|order again|last meal|same as last time)( please)?[.! ]*$/.test(
      text,
    )
  )
    return ask('I won’t repeat an order with changed requirements. Which dish should I check again?')
  if (usual) {
    if (cart.items.length)
      return ask('Your cart already has food. Would you like to clear it before reordering?')
    const next = await call('add_to_cart', {
      operation: 'repeat',
      expected_revision: cart.revision,
      ...hardRules(cart.request_restrictions, state.filters),
      max_total: Number.isFinite(state.cap) ? state.cap : undefined,
    })
    return reviewCart(state, next, p, call, 'Your last order was ')
  }
  // Interpret unfamiliar food descriptions only. All ordering control,
  // review and consent paths above remain deterministic.
  let assisted = false
  if (interpreter && !swap && !filters.query && !filters.cuisine &&
      !filters.meal_only && !filters.min_spice && filters.max_spice === undefined &&
      /\b(?:fancy|crav(?:e|ing)|want|order|get me|find|suggest|recommend|chahiye)\b/.test(text) &&
      !/^(?:make|change|set|double|remove|delete|clear|empty)\b/.test(text)) {
    let inferred
    try { inferred = interpretation.safeParse(await interpreter(message)) } catch { /* local fallback */ }
    if (inferred?.success) {
      const hint = inferred.data
      // Hints can only narrow limits; original parsed constraints take priority.
      if (hint.query) {
        const query = hint.query.toLowerCase()
        if ([...names, ...keywords].some((name) => name.includes(query))) {
          filters.query = query
          filters.dish_only = true
        }
      }
      if (hint.cuisine) {
        const cuisine = cuisines.find((name) => name.toLowerCase() === hint.cuisine.toLowerCase())
        if (cuisine) filters.cuisine = cuisine
      }
      if (filters.query || filters.cuisine) {
        assisted = true
        qty ??= hint.quantity
        if (hint.max_total !== undefined) cap = Math.min(cap ?? Infinity, hint.max_total)
        for (const k of ['max_eta_minutes', 'max_spice'])
          if (hint[k] !== undefined) filters[k] = Math.min(filters[k] ?? Infinity, hint[k])
        if (hint.min_spice !== undefined) filters.min_spice = Math.max(filters.min_spice ?? 0, hint.min_spice)
        if (hint.diet) {
          filters.diet = strictestDiet(filters.diet, hint.diet)
        }
        if (hint.exclude_allergens) filters.exclude_allergens = normalize([
          ...(filters.exclude_allergens || []), ...hint.exclude_allergens,
        ])
      }
    }
  }
  if (qty !== undefined && (qty < 1 || qty > 50))
    return ask('How many portions would you like, from 1 to 50?')
  if (/(?:vegan|allerg(?:y|ic)|without |\bavoid )/.test(text) && !filters.exclude_allergens)
    return refuse(
      'I can’t verify that restriction from these menus. Which ingredients should I exclude?',
    )
  const costLimit = Math.min(p.budget, cart.budget, cap ?? Infinity, state.cap ?? Infinity)
  const implicit =
    /\b(it|that|this|everything|quantity|do kar do)\b/.test(text) ||
    /^(less spicy|milder|kam spicy)$/.test(text)
  const subject = swap ? text.split(/ for | with | to /)[0] : text
  const byName = cart.items.filter(
    (i) => subject.includes(i.id.toLowerCase()) || subject.includes(i.name.toLowerCase().split(' (')[0]),
  )
  const matches = byName.length
    ? byName
    : cart.items.filter((i) =>
        keywords.some((k) => subject.includes(k) && i.name.toLowerCase().includes(k)),
      )
  const target =
    matches.length === 1
      ? matches[0]
      : !matches.length && implicit && cart.items.length === 1
        ? cart.items[0]
        : null
  const change = /^(make (it|that)|change quantity|set quantity|double it|remove|delete|do kar do)/.test(
    text,
  )
  const requestRules = hardRules(cart.request_restrictions, state.filters, filters)
  const conflicts = cart.items.some(
    (i) =>
      !(swap && i.id === target?.id) &&
      restriction(i, { diet: requestRules.diet, allergens: requestRules.exclude_allergens }),
  )
  if (conflicts && !swap && !/^(remove|delete)/.test(text))
    return refuse(
      'Your current cart conflicts with this restriction. Remove that item or clear the cart first.',
    )
  if (change && !swap) {
    if (!target) return ask(cart.items.length ? 'Which dish should I change?' : 'Your cart is empty. What would you like to eat first?')
    const remove = /^(remove|delete)/.test(text)
    const quantity = qty ?? (text.startsWith('double') ? target.quantity * 2 : undefined)
    if (!remove && !quantity) return ask('How many portions would you like?')
    const next = await call('add_to_cart', {
      operation: remove ? 'remove' : 'set',
      dish_id: target.id,
      quantity,
      expected_revision: cart.revision,
      ...(remove ? {} : { ...requestRules, max_total: costLimit < p.budget ? costLimit : undefined }),
    })
    if (!next.items.length) { resetRequest(state); state.cartRevision = next.revision; return { kind: 'cleared', text: 'Removed. Your cart is empty.' } }
    return reviewCart(state, next, p, call)
  }
  if (swap && !target) return ask('Which dish should I swap?')
  const mealRequest = /\b(lunch|dinner|breakfast|meal|snack|surprise|suggest|recommend|hungry|bhook|kuch bhi)\b/.test(text)
  const constrainedRequest =
    /\b(order|want|food|something|get me|find me|chahiye)\b/.test(text) &&
    (Object.keys(filters).length > 0 || cap !== undefined || qty !== undefined)
  if (!filters.query && !filters.cuisine && !filters.restaurant_id && !filters.meal_only &&
      !swap && !mealRequest && !constrainedRequest)
    return ask('What would you like to eat, a dosa, paneer or something else?')
  const query = { ...state.filters, ...filters, ...requestRules }
  if (swap && /less spicy|milder|kam spicy/.test(text)) {
    delete query.min_spice
    if (target.spice_level <= 0) return refuse('That dish is already at the mildest spice level.')
    query.max_spice = target.spice_level - 1
  }
  const quantity = qty ?? (swap ? target.quantity : 1)
  const left = costLimit - cart.total + (swap ? target.subtotal : 0)
  if (left < quantity)
    return refuse(
      'That won’t fit within your ₹' + costLimit + ' limit. Would you like to change the quantity?',
    )
  query.max_price = Math.floor(left / quantity)
  if (cart.items.length > (swap ? 1 : 0)) {
    if (query.restaurant_id && query.restaurant_id !== cart.items[0].restaurant_id)
      return ask('Your cart is from ' + cart.restaurant + '. Would you like to clear it first?')
    query.restaurant_id = cart.items[0].restaurant_id
  }
  const result = await call('search_restaurants', query)
  const choices = result.restaurants
    .flatMap((r) =>
      r.matches.map((d) => ({
        ...d,
        distance_km: r.distance_km, open_hours: r.open_hours, price_band: r.price_band,
        restaurant_rating: r.rating, match_count: r.match_count, min_price: r.min_price,
        score:
          d.rating +
          r.rating / 3 -
          d.eta_minutes / 100 -
          (swap && target.name.includes('Paneer') && d.name.includes('Paneer') ? 1 : 0),
      })),
    )
    .filter((d) => !swap || d.id !== target.id)
    .sort((a, b) => a.score - b.score)
  const chosen = choices.at(-1)
  if (!chosen) {
    const term = filters.query || filters.cuisine || 'a matching dish'
    const risks = normalize([...p.allergens, ...(query.exclude_allergens || [])])
    const explanation = risks.length ? ' I excluded ' + risks.join(', ').replaceAll('_', ' ') + '.' : ''
    const lock = query.restaurant_id && cart.items.length ? ' Your cart is locked to ' + cart.restaurant + '; you can clear it to check other venues.' : ''
    return refuse(
      'I couldn’t find ' +
        term +
        ' in ' +
        p.city +
        ' that fits your preferences and ₹' +
        costLimit +
        ' limit.' +
        explanation +
        lock +
        ' Try another dish, or a smaller quantity if you requested several portions.',
    )
  }
  const menu = await call('get_menu', { restaurant_id: chosen.restaurant_id })
  if (!menu.is_open || !menu.dishes.some((d) => d.id === chosen.id))
    return refuse('That dish is no longer available. Try a different restaurant?')
  const { diet, exclude_allergens, min_spice, max_spice, max_eta_minutes } = query
  const nextFilters = { diet, exclude_allergens, min_spice, max_spice, max_eta_minutes }
  const edit = {
    operation: swap ? 'swap' : 'add',
    replace_dish_id: swap ? target.id : undefined,
    quantity,
    max_total: costLimit < p.budget ? costLimit : undefined,
    expected_revision: cart.revision,
    ...requestRules,
  }
  if (
    assisted || (/\b(show|browse|find|list|suggest|recommendations|options)\b/.test(text) &&
    !/\b(order|add|get me)\b/.test(text))
  ) {
    const top = choices.slice(-3).reverse()
    state.offered = { ids: top.map((d) => d.id), revision: cart.revision, edit, filters: nextFilters }
    return {
      kind: 'options',
      text: assisted ? 'I interpreted your request as ' + (filters.query || filters.cuisine) + '. Which option would you like to review?' : 'Here are my top matches. Which one would you like?',
      options: top.map((d) => ({ ...d, quantity, restaurant: restaurants.get(d.restaurant_id).name })),
    }
  }
  const next = await call('add_to_cart', { ...edit, dish_id: chosen.id })
  state.filters = nextFilters
  state.cap = costLimit
  return reviewCart(state, next, p, call)
}
export async function respond(message, state, profile, call, interpreter) {
  try {
    return await turn(message, state, profile, call, interpreter)
  } catch (error) {
    if (!(error instanceof Problem)) throw error
    return refuse(
      error.code === 'ORDER' ? 'No recent order found. What would you like to eat?' : error.message,
    )
  }
}
