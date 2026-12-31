const rupees = (n) => '₹' + n.toLocaleString('en-IN')
const spokenNumber = { one: 0, two: 1, three: 2, first: 0, second: 1, third: 2, 1: 0, 2: 1, 3: 2 }

export function optionIndex(text) {
  const match = text.match(
    /^(?:(?:choose|select|pick|go with|take|i'll have) )?(?:the )?(?:option (one|two|three|[1-3])|(first|second|third)(?: one| option)?)(?: please)?[.!]?$/,
  )
  return match ? spokenNumber[match[1] || match[2]] : -1
}

export function comparison(text, offer) {
  const query = text.replace(/[?.!]+$/, '')
  const metric = query.match(
    /^(?:which (?:one )?is (?:the )?|show (?:me )?(?:the )?)(cheapest|fastest|least spicy)(?: one| option)?$/,
  )?.[1]
  if (
    !metric &&
    !/^(?:what are (?:my|the) options|read (?:my |the )?options|compare (?:them|options)|repeat|yes|haan|हाँ)$/.test(
      query,
    )
  )
    return
  const { options, match_count, min_price } = offer
  const value = ({ dish, quantity }) =>
    metric === 'cheapest'
      ? dish.price * quantity
      : metric === 'fastest'
        ? dish.eta_minutes
        : dish.spice_level
  const best = Math.min(...options.map(value))
  const highlighted = []
  const lines = options.flatMap((option, index) => {
    if (metric && value(option) !== best) return []
    highlighted.push(index)
    const { dish, quantity, restaurant } = option
    return [
      'Option ' +
        (index + 1) +
        ', ' +
        quantity +
        ' × ' +
        dish.name +
        ' from ' +
        restaurant.name +
        ', ' +
        rupees(dish.price * quantity) +
        ', ' +
        dish.eta_minutes +
        ' min' +
        (metric === 'least spicy' ? ', spice ' + dish.spice_level + ' of 5' : '') +
        '.',
    ]
  })
  return {
    kind: 'options',
    highlighted,
    options,
    match_count,
    min_price,
    text:
      (metric ? 'The ' + metric + ' of these options. ' : '') +
      lines.join(' ') +
      ' Which option would you like?',
  }
}

// Speech is less reliable than a deliberate click. Require an amount and a distinct
// second phrase. The commerce service independently binds the preview to its owner.
export function spokenApproval(text, pending, second) {
  const match = text.match(
    /^yes,? (place (?:the )?order|confirm again) for (?:₹\s*|rs\.?\s*)?(\d+|\d{1,2}(?:,\d{2})*,\d{3})(?: rupees)?[.!]?$/,
  )
  return (
    !!match &&
    !!pending &&
    (match[1] === 'confirm again') === !!second &&
    Number(match[2].replaceAll(',', '')) === pending.total
  )
}

export const quoteQuestion =
  /^(?:how (?:much(?: is (?:left|it|the total))?|long(?: will it take)?)|what(?:'s| is) (?:in my cart|the total|the eta|left)|when will it arrive|kitna hua|kitna bacha|kitna time lagega)[.!?]*$/

export function quoteSummary(cart) {
  const items = cart.items.map((item) => item.quantity + ' × ' + item.name).join(', ')
  return (
    items +
    ' from ' +
    cart.restaurant +
    ' totals ' +
    rupees(cart.total) +
    '. You have ' +
    rupees(cart.budget - cart.total) +
    ' left within your limit. Delivery in about ' +
    cart.eta_minutes +
    ' min.'
  )
}

export async function revisit(state, pending, second, call, retry) {
  const cart = await call('view_cart')
  if (!pending) {
    return {
      kind: 'clarify',
      text: cart.items.length
        ? quoteSummary(cart) + ' Say “review cart” to see a new preview.'
        : 'Your cart is empty. What would you like?',
    }
  }
  if (cart.revision !== pending.revision || Date.parse(pending.expires_at) <= Date.now())
    return {
      kind: 'clarify',
      text: 'That quote changed or expired. Say “review cart” to see the current total.',
    }
  state.preview = pending
  state.second = second
  const next = retry
    ? ' Please say the full confirmation with the amount, or use the button.'
    : second
      ? ' Confirm this order a second time?'
      : ' Place this order?'
  return {
    kind: second ? 'second' : 'preview',
    expires_at: pending.expires_at,
    text: quoteSummary(cart) + next,
  }
}
