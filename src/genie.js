import { kitchens } from './demo.js'
import { comparison, optionIndex, spokenApproval, quoteQuestion, revisit } from './dialogue.js'
import { Problem, normalize } from './db.js'
import { inventory as dishes, venues as restaurants, restriction, listings } from './catalogue.js'
import { mealRequest, commonMeal } from './meal.js'
import { listedFoods } from './spoken-food.js'
import { keywords, parse, refine } from './food-request.js'

const rupees = (n) => '₹' + n.toLocaleString('en-IN')
const yes =
  /^(yes( please)?|yes[, ]+place (the )?order|confirm|place (it|order|the order)|haan( ji)?|ha|han|हाँ|जी हाँ)[. !]*$/i
const ask = (text) => ({ kind: 'clarify', text })
const refuse = (text) => ({ kind: 'unavailable', text })
async function review(state, call, cart, lead) {
  if (cart.checkout_blocked) return blockedCart(state, call, cart)
  const quote = await call('preview_order', { expected_revision: cart.revision })
  return preview(state, quote, lead)
}
function preview(state, p, lead = '') {
  state.preview = {
    revision: p.revision,
    id: p.confirmation_id,
    expires_at: p.expires_at,
    total: p.total,
  }
  const lines = p.items.map((i) => i.quantity + ' × ' + i.name).join(', ')
  const warning = p.requires_double_confirmation ? ' Above ₹2,000, I’ll ask twice.' : ''
  return {
    kind: 'preview',
    text:
      lead +
      lines +
      ' from ' +
      p.restaurant +
      ' for ' +
      rupees(p.total) +
      '. Delivery to ' +
      p.address +
      ' in about ' +
      p.eta_minutes +
      ' min.' +
      warning +
      ' Place this order?',
    expires_at: p.expires_at,
  }
}

function ranked(result, replacing, sortBy) {
  const original = replacing?.name.split(' (')[0]
  return result.restaurants
    .flatMap(({ matches, ...restaurant }) =>
      matches.map((dish) => ({
        dish,
        restaurant,
        sameDish: dish.name.split(' (')[0] === original,
        score: dish.rating + restaurant.rating / 3 - dish.eta_minutes / 100,
      })),
    )
    .filter(({ dish }) => dish.id !== replacing?.id)
    .sort((a, b) =>
      (sortBy === 'price' ? a.dish.price - b.dish.price :
        sortBy === 'eta' ? a.dish.eta_minutes - b.dish.eta_minutes : 0) ||
      Number(b.sameDish) - Number(a.sameDish) || b.score - a.score,
    )
}

const inspiration = [
  [0, 'Spicy paneer', 'Under ₹300', 'Order spicy paneer under ₹300'],
  [2, 'Dosa in a hurry', 'Within 30 min', 'Order a dosa within 30 minutes'],
  [3, 'Noodle craving', 'Under ₹350', 'Get me noodles under ₹350'],
  [4, 'Street food', 'Under ₹200', 'Order street food under ₹200'],
  [1, 'Biryani time', 'Under ₹400', 'Order biryani under ₹400'],
  [5, 'Something sweet', 'Dessert under ₹180', 'Order dessert under ₹180'],
  [6, 'Light Jain meal', 'Jain-friendly', 'Get me a light Jain meal'],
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
    .flatMap((idea) => {
      const { filters, cap } = parse(idea[3])
      const [match] = ranked(listings(profile, { ...filters, max_price: cap }))
      return match ? [[...idea, { dish: match.dish, restaurant: match.restaurant }]] : []
    })
    .sort(([a], [b]) => rank(a) - rank(b))
}

function tileFor(dish, restaurant) {
  if (/biryani/i.test(dish.name)) return 1
  if (/dosa/i.test(dish.name)) return 2
  if (/noodles/i.test(dish.name)) return 3
  if (/paneer/i.test(dish.name)) return 0
  return { 'Street Food': 4, Desserts: 5, Healthy: 6, Seafood: 7 }[restaurant.cuisine] ?? 8
}

export function ideas(profile, lastOrder, hour) {
  const items = suggestions(profile, hour).map(([tile, title, subtitle, message, match]) => ({
    tile,
    title,
    subtitle,
    message,
    ...match,
  }))
  if (lastOrder?.can_repeat) {
    const [dish] = lastOrder.items
    const restaurant = lastOrder.venue ?? restaurants.get(dish.restaurant_id)
    items.unshift({
      tile: tileFor(dish, restaurant),
      title: dish.name + (lastOrder.items.length > 1 ? ' + ' + (lastOrder.items.length - 1) : ''),
      subtitle: lastOrder.restaurant,
      message: 'Order my usual',
      dish: {
        ...dish,
        allergens: [...new Set(lastOrder.items.flatMap((x) => x.allergens))],
        veg_type: ['nonveg', 'egg', 'veg'].find((type) =>
          lastOrder.items.some((x) => x.veg_type === type),
        ),
        jain_friendly: lastOrder.items.every((x) => x.jain_friendly),
        spice_level: Math.max(...lastOrder.items.map((x) => x.spice_level)),
      },
      restaurant,
      order: lastOrder,
    })
  }
  return items.filter((item, i) => items.findIndex((x) => x.dish.id === item.dish.id) === i)
}

function offer(state, result, edit, filters, response) {
  const previous = dishes.get(edit.replace_dish_id)
  const options = ranked(result, previous, filters?.sort_by)
    .slice(0, 3)
    .map(({ dish, restaurant }) => ({ id: dish.id, dish, restaurant, quantity: edit.quantity }))
  if (!options.length) return response
  const summary = {
    options,
    match_count: result.restaurants.reduce((n, r) => n + r.match_count, 0),
    min_price: Math.min(...result.restaurants.map((r) => r.min_price)),
  }
  state.offered = { ...summary, edit, filters }
  return { ...response, ...summary }
}

async function currentPrice(call, dish) {
  const menu = await call('get_menu', { restaurant_id: dish.restaurant_id })
  return menu.is_open && menu.dishes.some((d) => d.id === dish.id && d.price === dish.price)
}

// Read one menu before speaking a concrete quote. Recheck on explicit selection.
async function alternativeOffer(state, call, result, edit, filters, response) {
  const [first] = ranked(result, dishes.get(edit.replace_dish_id), filters?.sort_by)
  if (!first || !(await currentPrice(call, first.dish))) {
    response.text += ' What other dish would you like?'
    return response
  }
  const { dish, restaurant } = first
  const total = rupees(dish.price * edit.quantity)
  response.text +=
    ' One alternative is ' +
    edit.quantity +
    ' × ' +
    dish.name +
    ' from ' +
    restaurant.name +
    ' for ' +
    total +
    ' total, arriving in about ' +
    dish.eta_minutes +
    ' min. Which option would you like?'
  return offer(state, result, edit, filters, response)
}

async function select(state, call, dish, edit, filters) {
  if (!(await currentPrice(call, dish)))
    return refuse('That dish is no longer available at this price. Try a different restaurant?')
  const updated = await call('add_to_cart', {
    ...edit,
    diet: filters?.diet,
    exclude_allergens: filters?.exclude_allergens,
    dish_id: dish.id,
  })
  state.filters = filters
  return review(state, call, updated)
}

const resetAction = { label: 'Reset chat cap', message: 'Reset budget' }

// Only offer a destructive switch when another restaurant has an eligible result.
// Store the request and revision, never a command supplied by the user or model.
async function switchOffer(state, call, cart, query, edit, filters) {
  const result = await call('search_restaurants', query)
  const alternative = result.restaurants.find((r) => r.id !== cart.items[0].restaurant_id)
  if (!alternative) return
  state.switch = { query: { ...query, restaurant_id: alternative.id }, edit, filters }
  return {
    ...ask(
      'Your cart is from ' +
        cart.restaurant +
        '. One restaurant per order. Clear the cart to see choices from ' +
        alternative.name +
        '?',
    ),
    suggestions: [{ label: 'Clear & switch', message: 'Clear & switch' }],
  }
}

// Read only item names, venue availability and allergen labels here. Prices
// and recommendations always come from profile-filtered commerce searches.
function menuReason(city, query, risks, demo) {
  const listed = []
  const cities = new Set()
  for (const dish of dishes.values()) {
    const venue = restaurants.get(dish.restaurant_id)
    if (!demo && kitchens.has(venue.id)) continue
    if (query.restaurant_id && venue.id !== query.restaurant_id) continue
    if (query.cuisine && !venue.cuisine.toLowerCase().includes(query.cuisine.toLowerCase()))
      continue
    if (query.query && !dish.name.toLowerCase().includes(query.query.toLowerCase())) continue
    cities.add(venue.city)
    if (!venue.is_open || venue.city !== city) continue
    listed.push(dish)
  }
  if (!listed.length) {
    if (query.restaurant_id) return 'No open menu there lists it.'
    if (cities.has(city)) return 'Only closed restaurants in this city list it.'
    if (!cities.size) return 'No menu in the catalogue matches that search.'
    return 'No local menu lists it. It’s listed in ' + cities.size +
      (cities.size === 1 ? ' other city.' : ' other cities.')
  }
  const risk = risks.find((key) => listed.every((d) => d.allergens.includes(key)))
  if (risk) return 'All listed matches contain ' + risk.replaceAll('_', ' ') + '.'
}

// Prefer handheld street food for fast-food requests. Keep the original
// eligible set if the city has no such option under the active constraints.
function relatedMenu(result, terms) {
  if (!terms.some((term) => /^(burger|pizza)$/i.test(term))) return result
  for (const filter of [(r) => r.cuisine === 'Street Food', (r) => r.cuisine !== 'Desserts']) {
    const restaurants = result.restaurants.filter(filter)
    if (restaurants.length) return { ...result, restaurants }
  }
  return result
}

async function unavailable(state, call, p, cart, query, edit, filters, req, left) {
  const term =
    query.query || (query.cuisine === 'Desserts' ? 'a dessert' : query.cuisine) || 'a matching dish'
  const risks = normalize([...p.allergens, ...(query.exclude_allergens || [])])
  const excluded = risks.length ? ' I excluded ' + risks.join(', ').replaceAll('_', ' ') + '.' : ''
  const limit = Math.min(cart.budget, req.cap ?? Infinity)
  const budget =
    req.strict && req.cap === limit ? 'under ' + rupees(limit + 1) : 'within ' + rupees(limit)
  const location = query.restaurant_id ? ' at ' + restaurants.get(query.restaurant_id)?.name : ''
  const lead = 'I couldn’t find ' + term + location + ' in ' + p.city
  const suggestions = cart.budget < p.budget ? [resetAction] : []
  // Check prices with the requested cap removed. The service always enforces
  // the profile budget, diet, allergens, open status and city.
  const { max_price, ...withoutPrice } = query
  const reason = menuReason(p.city, query, risks, p.demo)
  const priced = reason ? [] : (await call('search_restaurants', withoutPrice)).restaurants
  const minimum = Math.min(...priced.map((r) => r.min_price))
  if (Number.isFinite(minimum) && minimum > max_price) {
    const count = edit.quantity
    const detail =
      count > 1
        ? count +
          ' portions start at ' +
          rupees(minimum * count) +
          ' (' +
          rupees(minimum) +
          ' each).'
        : 'The lowest matching price is ' + rupees(minimum) + '.'
    const response = { ...refuse(lead + ' ' + budget + '. ' + detail + excluded), suggestions }
    if (count > 1 && minimum <= left) {
      const single = await call('search_restaurants', { ...query, max_price: left })
      response.text += ' Would you like one portion instead?'
      return offer(state, single, { ...edit, quantity: 1 }, filters, response)
    }
    return response
  }
  const suffix = req.cap !== undefined ? ' ' + budget : ''
  const detail = reason || 'No match fits the current preferences and delivery limits.'
  const explanation = risks.length === 1 && detail.includes('contain ') ? '' : excluded
  const response = { ...refuse(lead + suffix + '. ' + detail + explanation), suggestions }
  if (edit.quantity > 1 && left >= 0)
    response.text +=
      ' For ' +
      edit.quantity +
      ' portions, ' +
      rupees(left) +
      ' allows up to ' +
      rupees(Math.floor(left / edit.quantity)) +
      ' per portion.'
  if (query.query || query.cuisine) {
    const { query: name, cuisine, dish_only, ...other } = query
    // Prefer a close alternative, such as fried rice when egg is excluded.
    const words = name?.toLowerCase().split(' ') || []
    const related = words.filter((word) => !risks.includes(word)).join(' ')
    let alternatives
    if (words.length > 1 && related)
      alternatives = await call('search_restaurants', {
        ...other,
        query: related === name ? words[0] : related,
        dish_only: true,
      })
    if (!alternatives?.restaurants.length) alternatives = await call('search_restaurants', other)
    if (alternatives.restaurants.length) {
      alternatives = relatedMenu(alternatives, [name])
      const from = Math.min(...alternatives.restaurants.map((r) => r.min_price))
      response.text +=
        ' Alternatives start at ' +
        rupees(from * edit.quantity) +
        (edit.quantity > 1 ? ' for ' + edit.quantity + ' portions.' : '.')
      return alternativeOffer(state, call, alternatives, edit, filters, response)
    }
    if (edit.quantity > 1 && !cart.items.length && left > 0) {
      const smaller = await call('search_restaurants', { ...other, max_price: left })
      const from = Math.min(...smaller.restaurants.map((r) => r.min_price))
      if (Number.isFinite(from) && from > 0) {
        const count = Math.floor(left / from)
        response.text +=
          ' Other dishes start at ' +
          rupees(from) +
          ' each, so this budget covers at most ' +
          count +
          (count === 1 ? ' portion.' : ' portions.')
      }
    } else if (req.cap !== undefined && edit.quantity === 1 && !cart.items.length) {
      const open = await call('search_restaurants', { ...other, max_price: p.budget })
      const from = Math.min(...open.restaurants.map((r) => r.min_price))
      if (Number.isFinite(from)) response.text += ' Other dishes start at ' + rupees(from) + '.'
    }
  }
  response.text += ' What other dish would you like?'
  return response
}

async function stageMeal(state, call, meal) {
  const updated = await call('add_to_cart', meal.args)
  state.filters = meal.filters
  return review(state, call, updated)
}

async function blockedCart(state, call, cart) {
  const warning = 'Checkout blocked. ' + cart.checkout_blocked
  if (cart.items.length !== 1) return refuse(warning + ' Remove the conflicting items before review.')
  return replacements(state, call, cart, cart.items[0].quantity, cart.budget, warning,
    'These replacements fit the listed exclusions. Menu labels cannot rule out cross-contact.')
}

async function replacements(state, call, cart, quantity, limit, warning, detail) {
  const [item] = cart.items
  const result = await call('search_restaurants', {
    max_price: Math.floor(limit / quantity),
    sort_by: 'price',
  })
  if (!result.restaurants.length) return refuse(warning + ' No replacement fits this budget.')
  return offer(state, result, {
    operation: 'swap', replace_dish_id: item.id, quantity, max_total: limit,
    expected_revision: cart.revision,
  }, { exclude_allergens: cart.request_allergens, sort_by: 'price' }, {
    kind: 'unavailable',
    text: warning + ' ' + detail + ' Which would you like?',
  })
}

async function quantityCheck(state, call, cart, item, quantity, limit, readOnly) {
  const total = cart.total - item.subtotal + quantity * item.price
  const calculation = quantity + ' × ' + rupees(item.price) +
    (cart.items.length > 1 ? ' plus ' + rupees(cart.total - item.subtotal) + ' for the other items' : '') +
    ' would bring your total to ' + rupees(total)
  if (total > limit) {
    const warning = calculation + ', ' + rupees(total - limit) + ' over your ' + rupees(limit) +
      ' cap. Your cart is unchanged.'
    if (cart.items.length > 1) return refuse(warning + ' Try fewer portions or remove another item.')
    return replacements(state, call, cart, quantity, limit, warning,
      'These alternatives fit the budget for ' + quantity + ' portions.')
  }
  if (readOnly) return ask(calculation + '. Your cart is unchanged. Should I change the quantity?')
}

async function turn(message, state, p, call, interpret, voice) {
  const text = message.toLowerCase().trim()
  const req = parse(message)
  const meal = state.meal
  delete state.meal
  if (meal && (/^(add meal|add both)$/.test(text) || (!voice && yes.test(text))))
    return stageMeal(state, call, meal)
  const { offered, preview: pending, second, switch: switching } = state
  delete state.offered
  delete state.preview
  delete state.second
  delete state.switch
  // Handle a disclosure before any pending choice, clarification or approval.
  // Persist against the cart revision, including when no dish was named.
  let inspected
  const excluded = req.filters.exclude_allergens
  if (excluded?.length && !/\b(?:not|never)\s+allergic\b/.test(text)) {
    inspected = await call('view_cart')
    if (inspected.items.length || req.allergyOnly) {
      if (excluded.some(key => !inspected.request_allergens.includes(key)))
        inspected = await call('add_to_cart', {
          operation: 'restrict', exclude_allergens: excluded,
          expected_revision: inspected.revision,
        })
      if (!inspected.items.length)
        return ask('This cart now excludes ' + inspected.request_allergens.join(', ') +
          '. Cross-contact is unknown. What would you like to order?')
      if (inspected.checkout_blocked && !req.swap && !/^(remove|delete)/.test(text))
        return blockedCart(state, call, inspected)
      if (!req.unverified && !req.swap && !req.filters.query && !req.filters.cuisine &&
          !/^(remove|delete|make|set|change|double)\b/.test(text))
        return ask('This cart now excludes ' + inspected.request_allergens.join(', ') +
          '. No conflict found on the menu labels. Cross-contact is unknown. Review the cart again before ordering.')
    }
  }
  if (offered) {
    const answer = comparison(text, offered)
    if (answer) {
      const current = await call('view_cart')
      if (current.revision !== offered.edit.expected_revision)
        return ask('Your cart changed. What should I look for now?')
      state.offered = offered
      return answer
    }
  }
  if (voice && /^(?:please )?cancel (?:my |the )?(?:last )?order\b/.test(text))
    return ask('To cancel a placed order, use the Orders panel. Would you like its status?')
  const approval = voice ? spokenApproval(text, pending, second) : yes.test(text)
  if (voice && !approval && (yes.test(text) || /^yes,? (?:place|confirm)\b/.test(text))) {
    return revisit(state, pending, second, call, true)
  }
  if (quoteQuestion.test(text)) return revisit(state, pending, second, call, false)
  if (approval) {
    if (!pending)
      return ask('I need to show you a current preview first. What would you like to review?')
    try {
      const order = await call('place_order', {
        confirmation_id: pending.id,
        confirm_high_value: !!second,
      })
      delete state.filters
      return {
        kind: 'ordered',
        text:
          'Order placed with ' +
          order.restaurant +
          ' for ' +
          rupees(order.total) +
          '. I’ll follow the delivery here.',
        order,
      }
    } catch (e) {
      if (e.code !== 'SECOND_CONFIRMATION') throw e
      state.preview = pending
      state.second = true
      return {
        kind: 'second',
        expires_at: pending.expires_at,
        text:
          'Your total is ' +
          rupees(pending.total) +
          '. Orders above ₹2,000 require a second yes. Confirm this order?',
      }
    }
  }
  if (/^(no|no thanks|stop|nah|nahi|cancel)[.! ]*$/.test(text))
    return {
      kind: 'paused',
      text: 'I haven’t placed anything. You can edit your cart or clear it.',
    }
  if (/\b(track|status|where is|kahan hai|cancel (my |the )?(last )?order)\b/.test(text)) {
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
  const cart = inspected ?? await call('view_cart')
  if (!cart.items.length) delete state.filters
  if (/^clear (?:&|and) switch[.! ]*$/.test(text)) {
    if (!switching || switching.edit.expected_revision !== cart.revision)
      return ask('Your cart or choices changed. Which dish should I check again?')
    const { query, edit, filters } = switching
    const matches = await call('search_restaurants', query)
    if (!matches.restaurants.length)
      return refuse('Those dishes are no longer available. I kept your cart.')
    const empty = await call('add_to_cart', {
      operation: 'clear',
      expected_revision: cart.revision,
    })
    delete state.filters
    return offer(state, matches, { ...edit, expected_revision: empty.revision }, filters, {
      kind: 'options',
      text: 'Cart cleared. Which dish should I add?',
    })
  }
  if (/^reset (?:chat cap|budget)[.! ]*$/.test(text)) {
    const next = await call('add_to_cart', {
      operation: 'reset_budget',
      expected_revision: cart.revision,
    })
    return {
      kind: 'reset',
      text: 'Your cart now uses your profile budget of ' + rupees(next.budget) + '.',
    }
  }
  if (/^(?:clear|empty)(?: (?:my |the )?cart)?[.! ]*$|^remove everything[.! ]*$/.test(text)) {
    await call('add_to_cart', { operation: 'clear', expected_revision: cart.revision })
    delete state.filters
    return { kind: 'cleared', text: 'Cart cleared. What are you in the mood for?' }
  }
  if (
    /^(?:(?:review|preview)(?: (?:my |the )?(?:order|cart))?|refresh preview|check ?out|show (?:my )?cart|cart)[.! ]*$/.test(
      text,
    )
  ) {
    if (!cart.items.length) return ask('Your cart is empty. What would you like to eat?')
    return review(state, call, cart)
  }
  if (/^(review|preview|refresh preview|check ?out|show (my )?cart|cart)\b/.test(text))
    return ask(
      'Please make any changes first, then ask to review your cart. Which item should I check?',
    )
  const selection = text.match(/^(?:choose|select|pick) (d\d{4})$/i)
  const ordinal = optionIndex(text)
  if (selection || ordinal >= 0) {
    const option = selection
      ? offered?.options.find((o) => o.id === selection[1].toUpperCase())
      : offered?.options[ordinal]
    if (!option || offered.edit.expected_revision !== cart.revision)
      return ask('Those choices have changed. What should I look for?')
    return select(state, call, option.dish, offered.edit, offered.filters)
  }
  const negative = /\b(?:do not|don['’]t|never|not to|no thanks)\b/.test(text)
  const estimate = negative || /\b(?:just checking|how much|would it cost|price only)\b/.test(text)
  if (negative && !/^(?:make (?:it|that)|double it|set quantity|change quantity)\b/.test(text))
    return ask('I left your cart as it was. What would you like to eat?')
  if (/\bvegan\b/.test(text))
    return refuse('The menus do not verify vegan ingredients. I won’t add this item.')
  const usual = /\b(usual|order again|reorder|last meal|same as last time)\b/.test(text)
  if (
    usual &&
    !/^(?:(?:get|order|repeat) )?(?:my |the )?(usual|reorder|order again|last meal|same as last time)( please)?[.! ]*$/.test(
      text,
    )
  )
    return ask(
      'I won’t repeat an order with changed requirements. Which dish should I check again?',
    )
  if (usual) {
    if (cart.items.length)
      return ask('Your cart already has food. Would you like to clear it before reordering?')
    const last = await call('track_order')
    if (last.status === 'CANCELLED')
      return ask('Your last order was cancelled. What would you like to eat instead?')
    if (last.can_repeat === false)
      return refuse(
        'Your last order is unavailable with today’s menu and current preferences. Which dish should I check?',
      )
    const updated = await call('add_to_cart', {
      operation: 'repeat',
      order_id: last.order_id,
      expected_revision: cart.revision,
      max_total: cart.budget < p.budget ? cart.budget : undefined,
    })
    return review(state, call, updated, 'Your usual is ')
  }
  if (req.conflictingRank) return ask('Should I prioritize the lowest price or fastest delivery?')
  const change =
    /^(make (it|that)|change quantity|set quantity|double it|remove|delete|do kar do)/.test(text)
  if (req.unverified)
    return refuse(
      'I can’t verify every restriction from these menus. Which ingredients should I exclude?',
    )
  const bundle = req.multiple && !req.swap && !change ? listedFoods(text) : []
  const group = bundle.length ? mealRequest(text, bundle) : null
  if (bundle.length && !group) return ask('Which dish should I check first?')
  if (group) {
    Object.assign(req, group.request)
    if (req.filters.sort_by === 'eta')
      return ask('For a combined meal, how many minutes do you have for delivery?')
    // At most three distinct dishes per kitchen. Each term can lose at most
    // two cheaper choices to the other terms in a complete combination.
    req.filters.sort_by = 'price'
  }
  let inferred = false
  if (req.uncertain && req.swap) return ask('Which dish would you like to swap in?')
  if (req.uncertain && !req.swap && !change) {
    const hints = await interpret?.(message)
    if (!refine(req, hints)) return ask('Which dish or cuisine should I look for?')
    inferred = true
  }
  const { filters, qty, cap } = req
  const swap = req.swap && !/^change quantity\b/.test(text)
  if (negative && swap) return ask('I left your cart unchanged. Which edit should I check?')
  if (qty !== undefined && (qty < 1 || qty > 50))
    return ask('How many portions would you like, from 1 to 50?')
  if (filters.max_eta_minutes !== undefined && !Number.isSafeInteger(filters.max_eta_minutes))
    return ask('How many minutes do you have for delivery?')
  const costLimit = Math.min(p.budget, cart.budget, cap ?? Infinity)
  if (costLimit < 1)
    return refuse('I can’t find an item at that price. What budget should I check?')
  const implicit =
    /\b(it|that|this|everything|quantity|do kar do)\b/.test(text) ||
    /^(less spicy|milder|kam spicy)$/.test(text)
  const subject = swap ? text.split(/ for | with | to /)[0] : text
  const byName = cart.items.filter(
    (i) =>
      subject.includes(i.id.toLowerCase()) || subject.includes(i.name.toLowerCase().split(' (')[0]),
  )
  const matches = byName.length
    ? byName
    : cart.items.filter((i) =>
        keywords.some((k) => subject.includes(k) && i.name.toLowerCase().includes(k)),
      )
  const target =
    matches.length === 1
      ? matches[0]
      : !matches.length &&
          implicit &&
          (swap || (!filters.query && (!req.uncertain || (change && estimate)))) &&
          cart.items.length === 1
        ? cart.items[0]
        : null
  const conflicts = cart.items.some(
    (i) =>
      !(swap && i.id === target?.id) &&
      restriction(i, { diet: filters.diet, allergens: filters.exclude_allergens || [] }),
  )
  if (conflicts && !/^(remove|delete)/.test(text))
    return refuse(
      'Your current cart conflicts with this restriction. Remove that item or clear the cart first.',
    )
  if (change && !swap) {
    if (!cart.items.length) return ask('Your cart is empty. Which dish would you like to add?')
    if (!target) return ask('Which dish should I change?')
    const remove = /^(remove|delete)/.test(text)
    const quantity = qty ?? (text.startsWith('double') ? target.quantity * 2 : undefined)
    if (!remove && !quantity) return ask('How many portions would you like?')
    if (quantity > 50) return ask('How many portions would you like, from 1 to 50?')
    if (!remove) {
      const explanation = await quantityCheck(state, call, cart, target, quantity, costLimit, estimate)
      if (explanation) return explanation
    }
    const next = await call('add_to_cart', {
      operation: remove ? 'remove' : 'set',
      dish_id: target.id,
      quantity,
      expected_revision: cart.revision,
      max_total: req.cap,
      diet: filters.diet,
      exclude_allergens: filters.exclude_allergens,
    })
    if (!next.items.length) return { kind: 'cleared', text: 'Removed. Your cart is empty.' }
    return review(state, call, next)
  }
  if (swap && !target) return ask('Which dish should I swap?')
  if (
    !swap &&
    !req.missing &&
    !filters.query &&
    !filters.cuisine &&
    !filters.restaurant_id &&
    !(
      req.broad &&
      (filters.meal_only ||
        filters.min_spice ||
        filters.max_spice !== undefined ||
        /\b(snack|hungry|bhook|surprise|kuch bhi)\b/.test(text))
    )
  )
    return ask('What would you like to eat, a dosa, paneer or something else?')
  if (filters.max_eta_minutes < 1) return refuse('No delivery can meet that deadline.')
  const query = { ...state.filters, ...filters, sort_by: filters.sort_by }
  const diets = ['jain', 'veg', 'eggetarian', 'nonveg']
  query.diet = diets.find((d) => d === state.filters?.diet || d === filters.diet)
  if (state.filters?.exclude_allergens || filters.exclude_allergens)
    query.exclude_allergens = [
      ...new Set([
        ...(state.filters?.exclude_allergens || []),
        ...(filters.exclude_allergens || []),
      ]),
    ]
  let keepFood
  if (swap && /less spicy|milder|kam spicy/.test(text)) {
    delete query.min_spice
    if (target.spice_level <= 0) return refuse('That dish is already at the mildest spice level.')
    query.max_spice = target.spice_level - 1
    // A change in heat alone is not permission to pick an unrelated food.
    if (!filters.query && !filters.cuisine) {
      const name = target.name.toLowerCase().split(' (')[0]
      keepFood = keywords.find((term) => (' ' + name + ' ').includes(' ' + term + ' ')) || name
      query.query = keepFood
      query.dish_only = true
    }
  }
  const quantity = qty ?? (swap ? target.quantity : 1)
  const left = costLimit - cart.total + (swap ? target.subtotal : 0)
  const { diet, exclude_allergens, min_spice, max_spice, max_eta_minutes } = query
  const nextFilters = { diet, exclude_allergens, min_spice, max_spice, max_eta_minutes, sort_by: filters.sort_by }
  const edit = {
    operation: swap ? 'swap' : 'add',
    replace_dish_id: swap ? target.id : undefined,
    quantity,
    max_total:
      req.cap !== undefined || cart.max_total != null
        ? Math.min(req.cap ?? Infinity, cart.max_total ?? Infinity)
        : undefined,
    expected_revision: cart.revision,
  }
  const locked = cart.items.length > (swap ? 1 : 0)
  const otherVenue =
    locked && query.restaurant_id && query.restaurant_id !== cart.items[0].restaurant_id
  const fresh = { ...query, max_price: Math.floor(costLimit / quantity) }
  if (locked) query.restaurant_id = cart.items[0].restaurant_id
  query.max_price = Math.max(0, Math.floor(left / quantity))
  const result = otherVenue ? { restaurants: [] } : await call('search_restaurants', query)
  if (req.missing) {
    const reply = refuse('I couldn’t find ' + req.missing + ' in ' + p.city + '.')
    return alternativeOffer(state, call, result, edit, nextFilters, reply)
  }
  if (bundle.length && !otherVenue) {
    const results = [result]
    let available = result
    const found = result.restaurants.length ? [bundle[0]] : []
    for (const term of bundle.slice(1)) {
      const matches = await call('search_restaurants', { ...query, query: term })
      results.push(matches)
      if (matches.restaurants.length) {
        available = matches
        found.push(term)
      }
    }
    if (found.length) {
      const missing = bundle.filter((term) => !found.includes(term))
      if (!missing.length) {
        const choice = commonMeal(results, group.counts, left)
        if (!choice) {
          const note = ask(
            'I found the dishes individually, but no single kitchen fits this meal within ' +
              rupees(left) +
              '. Which dish should I keep?',
          )
          return { ...note, safePrompt: note.text }
        }
        const planned = {
          filters: nextFilters,
          args: {
            operation: 'bundle',
            lines: choice.items.map(({ dish_id, quantity }) => ({ dish_id, quantity })),
            expected_revision: cart.revision,
            max_total: edit.max_total,
            diet: query.diet,
            exclude_allergens: query.exclude_allergens,
          },
        }
        if (/^(order|add) /.test(text)) return stageMeal(state, call, planned)
        state.meal = planned
        const mealSummary =
          choice.items.map((item) => item.quantity + ' × ' + item.name).join(' + ') +
          ' from ' +
          choice.venue +
          ' for ' +
          rupees(choice.total)
        const note = ask(mealSummary + '. Add this meal to your cart?')
        return {
          ...note,
          mealSummary,
          safePrompt: note.text,
          suggestions: [{ label: 'Add meal', message: 'add meal' }],
        }
      }
      if (found.length === 1 && missing.length) {
        edit.quantity = group.counts[bundle.indexOf(found[0])]
        return offer(state, available, edit, nextFilters, {
          ...refuse(
            'No matching ' +
              missing.join(' or ') +
              ' in ' +
              p.city +
              '. Which ' +
              found[0] +
              ' would you like?',
          ),
          missingFoods: missing,
          searchCity: p.city,
        })
      }
      const selection = ask(
        (missing.length ? 'No matching ' + missing.join(' or ') + ' in ' + p.city + '. ' : '') +
          'I found ' +
          found.join(' and ') +
          '. Which dish should I check first?',
      )
      return { ...selection, safePrompt: selection.text }
    }
    const { query: ignored, dish_only, ...fallback } = query
    const alternatives = relatedMenu(await call('search_restaurants', fallback), bundle)
    const reply = {
      ...refuse(
        'I couldn’t find ' + bundle.join(' or ') + ' in ' + p.city + ' within your preferences.',
      ),
      missingFoods: bundle,
      searchCity: p.city,
    }
    return alternativeOffer(state, call, alternatives, edit, nextFilters, reply)
  }
  const [chosen] = ranked(result, swap ? target : undefined, query.sort_by)
  if (!chosen) {
    if (keepFood)
      return ask("I couldn't find a milder " + keepFood + " that fits. Which other dish should I try?")
    if (locked && !swap) {
      const switchReply = await switchOffer(state, call, cart, fresh, edit, nextFilters)
      if (switchReply) return switchReply
      if (otherVenue)
        return refuse(
          'Your cart is from ' +
            cart.restaurant +
            '. I couldn’t find that request at the other restaurant.',
        )
    }
    const response = await unavailable(state, call, p, cart, query, edit, nextFilters, req, left)
    if (query.query && response.kind === 'unavailable')
      Object.assign(response, { missingFoods: [query.query], searchCity: p.city })
    return response
  }
  if (
    inferred ||
    (/\b(show|browse|find|list|suggest|recommend|recommendations|options)\b/.test(text) &&
      !/\b(order|add|get me)\b/.test(text))
  ) {
    return offer(state, result, edit, nextFilters, {
      kind: 'options',
      text: inferred
        ? 'These dishes may fit your request. Which one would you like?'
        : 'Here are my top matches. Which one would you like?',
    })
  }
  return select(state, call, chosen.dish, edit, nextFilters)
}

export async function respond(message, state, profile, call, interpret, voice = false) {
  try {
    return await turn(message, state, profile, call, interpret, voice)
  } catch (error) {
    if (!(error instanceof Problem)) throw error
    if (error.code === 'CONFIRMATION' || error.code === 'STALE')
      return {
        ...refuse(
          'That preview expired or the cart changed. Review the current total before confirming.',
        ),
        suggestions: [{ label: 'Refresh preview', message: 'Review cart' }],
      }
    const response = refuse(
      error.code === 'ORDER' ? 'No recent order found. What would you like to eat?' : error.message,
    )
    if (error.code === 'BUDGET' && (await call('view_cart')).budget < profile.budget)
      response.suggestions = [resetAction]
    return response
  }
}
