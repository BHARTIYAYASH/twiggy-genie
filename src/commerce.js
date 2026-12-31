import { kitchens } from './demo.js'
import { randomUUID } from 'node:crypto'
import {
  venues as restaurants,
  inventory as dishes,
  restriction,
  eta,
  listings,
  discover,
} from './catalogue.js'
import { secret, digest, check, cities, Problem, normalize } from './db.js'

const stages = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED']
export const reviewMs = 5 * 60 * 1000
export function commerce(db, { stepMs = 15000, now = Date.now } = {}) {
  function cartRow(owner) {
    const { lines, revision } = db.get('SELECT lines,revision FROM carts WHERE owner=?', owner)
    return { lines: JSON.parse(lines), revision }
  }
  function bill(profile, lines, cap = Infinity, conflicts) {
    let total = 0,
      restaurant,
      eta_minutes = 0
    const items = lines.map(({ dish_id, quantity }) => {
      const dish = dishes.get(dish_id)
      check(
        dish && (profile.demo || !kitchens.has(dish.restaurant_id)),
        'DISH',
        'Unknown dish.',
        404,
      )
      const r = restaurants.get(dish.restaurant_id)
      check(r.is_open, 'CLOSED', r.name + ' is closed.')
      check(r.city === profile.city, 'LOCATION', 'Outside your delivery city.')
      check(
        !restaurant || r.id === restaurant.id,
        'MIXED_CART',
        'Choose dishes from one restaurant per order.',
      )
      const reason = restriction(dish, profile)
      if (reason && conflicts) conflicts.push(dish.name + ' — ' + reason)
      else check(!reason, 'RESTRICTED', reason)
      check(
        Number.isInteger(quantity) && quantity > 0 && quantity <= 50,
        'QUANTITY',
        'Choose 1 to 50 of a dish.',
      )
      restaurant = r
      total += quantity * dish.price
      const minutes = eta(r, profile, dish.prep_minutes)
      eta_minutes = Math.max(eta_minutes, minutes)
      return { ...dish, quantity, subtotal: dish.price * quantity, eta_minutes: minutes }
    })
    if (cap < profile.budget)
      check(
        total <= cap,
        'BUDGET',
        'The cart would exceed your ₹' +
          cap +
          ' request limit. Reduce the quantity or reset the limit.',
      )
    else
      check(
        total <= profile.budget,
        'BUDGET',
        '₹' + total + ' exceeds your ₹' + profile.budget + ' profile budget. Try fewer portions.',
      )
    return { items, restaurant, total, eta_minutes }
  }
  function quote(profile, lines, revision, cap = Infinity, conflicts) {
    const { items, restaurant, total, eta_minutes } = bill(profile, lines, cap, conflicts)
    let venue = null
    if (restaurant) {
      const { dishes: menu, ...details } = listings(profile, {}, restaurant.id)
      venue = details
    }
    return {
      revision,
      items,
      total,
      eta_minutes,
      restaurant: restaurant?.name ?? null,
      venue,
      city: profile.city,
      address: profile.address,
      profile_budget: profile.budget,
      max_total: Number.isFinite(cap) ? cap : null,
      budget: Math.min(profile.budget, cap),
      requires_double_confirmation: total > 2000,
    }
  }
  function capFor(owner) {
    return db.get('SELECT amount FROM cart_limits WHERE owner=?', owner)?.amount ?? Infinity
  }
  // Cart rules survive browser resets, group contributions and unrelated profile edits.
  function rulesFor(owner, extra = {}) {
    const saved = JSON.parse(
      db.get('SELECT rules FROM cart_rules WHERE owner=?', owner)?.rules || '{}',
    )
    const diet = ['jain', 'veg', 'eggetarian', 'nonveg'].find(
      (d) => d === saved.diet || d === extra.diet,
    )
    return {
      diet,
      allergens: normalize([...(saved.allergens || []), ...(extra.exclude_allergens || [])]),
    }
  }
  function scoped(owner, rules = rulesFor(owner)) {
    const profile = db.profile(owner)
    return {
      ...profile,
      diet: ['jain', 'veg', 'eggetarian', 'nonveg'].find(
        (d) => d === profile.diet || d === rules.diet,
      ),
      allergens: normalize([...profile.allergens, ...rules.allergens]),
    }
  }
  function checkedQuote(owner, lines, revision, cap, rules, inspect = false) {
    // Only inspection, tightening restrictions and removal can return blocked lines.
    const conflicts = inspect ? [] : undefined
    const snapshot = quote(scoped(owner, rules), lines, revision, cap, conflicts)
    return {
      ...snapshot,
      ...(conflicts?.length ? { checkout_blocked: conflicts.join(' ') } : {}),
      request_allergens: rules.allergens,
      request_diet: rules.diet ?? null,
    }
  }
  function readCart(owner, inspect) {
    const { lines, revision } = cartRow(owner)
    return checkedQuote(owner, lines, revision, capFor(owner), rulesFor(owner), inspect)
  }
  const cart = owner => readCart(owner, true)
  const eligibleCart = owner => readCart(owner, false)
  function write(owner, lines, keepRules = false) {
    db.run(
      'UPDATE carts SET lines=?,revision=revision+1 WHERE owner=?',
      JSON.stringify(lines),
      owner,
    )
    db.run('DELETE FROM previews WHERE owner=?', owner)
    if (!lines.length) {
      db.run('DELETE FROM group_portions WHERE owner=?', owner)
      db.run('DELETE FROM cart_limits WHERE owner=?', owner)
      if (!keepRules) db.run('DELETE FROM cart_rules WHERE owner=?', owner)
    }
    db.run(
      'DELETE FROM invitations WHERE owner=? AND venue<>?',
      owner,
      lines.length ? dishes.get(lines[0].dish_id).restaurant_id : '',
    )
  }
  function changeProfile(owner, profile) {
    return db.atomic(() => {
      const before = db.profile(owner)
      if (before.city !== profile.city && profile.address === before.city + ' city centre')
        profile = { ...profile, address: profile.city + ' city centre' }
      if (
        (before.city !== profile.city || before.address !== profile.address) &&
        before.lat === profile.lat &&
        before.lng === profile.lng
      ) {
        const [lat, lng] = cities[profile.city]
        profile = { ...profile, lat, lng }
      }
      db.run('UPDATE users SET profile=? WHERE id=?', JSON.stringify(profile), owner)
      const { lines } = cartRow(owner)
      if (before.demo && !profile.demo)
        check(
          !lines.some((l) => kitchens.has(dishes.get(l.dish_id).restaurant_id)),
          'DEMO_CART',
          'Clear demo items before returning to the original menu.',
        )
      let keep = before.city === profile.city
      if (keep)
        try {
          bill(profile, lines)
        } catch (e) {
          if (!(e instanceof Problem)) throw e
          keep = false
        }
      db.run('DELETE FROM invitations WHERE owner=?', owner)
      write(owner, keep ? lines : [], keep)
      return { profile, cleared: !keep && lines.length > 0 }
    })
  }
  // Stage an entire meal in memory. The same bill gate validates every line
  // before the transaction changes a revision, cap or existing preview.
  function bundle(lines, incoming) {
    check(incoming?.length && incoming.length <= 25, 'INPUT', 'Choose 1 to 25 dishes.')
    const counts = new Map(lines.map((x) => [x.dish_id, x.quantity]))
    const seen = new Set()
    for (const { dish_id, quantity } of incoming) {
      check(!seen.has(dish_id), 'INPUT', 'Combine quantities for duplicate dishes.')
      check(
        Number.isInteger(quantity) && quantity >= 1 && quantity <= 50,
        'QUANTITY',
        'Choose 1 to 50 portions.',
      )
      seen.add(dish_id)
      counts.set(dish_id, (counts.get(dish_id) || 0) + quantity)
    }
    return Array.from(counts, ([dish_id, quantity]) => ({ dish_id, quantity }))
  }
  function edit(owner, args) {
    const { dish_id, quantity = 1, operation = 'add', replace_dish_id, expected_revision } = args
    const { lines, revision } = cartRow(owner)
    check(!args.lines || operation === 'bundle', 'INPUT', 'Use bundle to supply multiple lines.')
    const needsRevision =
      ['bundle', 'reset_budget', 'repeat', 'restrict'].includes(operation)
    check(
      revision === expected_revision || (expected_revision === undefined && !needsRevision),
      'STALE',
      'Your cart changed. Review it again.',
      409,
    )
    if (needsRevision)
      check(
        !dish_id && !replace_dish_id && args.quantity === undefined,
        'INPUT',
        'Edit individual dishes separately.',
      )
    if (operation !== 'repeat')
      check(!args.order_id, 'INPUT', 'Use order_id only to repeat an order.')
    let next = operation === 'clear' ? [] : lines
    if (operation === 'restrict') {
      check(args.exclude_allergens?.length && !args.diet && args.max_total === undefined,
        'INPUT', 'Supply only allergen exclusions and the current revision.')
    } else if (operation === 'bundle') next = bundle(lines, args.lines)
    else if (operation === 'reset_budget') {
      check(
        args.max_total === undefined,
        'INPUT',
        'Reset the budget or set a limit, one at a time.',
      )
      db.run('DELETE FROM cart_limits WHERE owner=?', owner)
    } else if (operation === 'repeat') {
      check(!lines.length, 'NOT_EMPTY', 'Clear your cart before repeating an order.', 409)
      check(args.order_id, 'ORDER', 'Choose an order to repeat.')
      next = repeatLines(order(owner, args.order_id))
    } else if (operation !== 'clear') {
      check(dish_id, 'DISH', 'Provide a dish_id.')
      if (operation === 'swap') {
        check(
          lines.some((l) => l.dish_id === replace_dish_id),
          'SWAP',
          'Choose an existing dish to swap.',
        )
        next = lines.filter((l) => l.dish_id !== replace_dish_id)
      }
      const old = next.find((l) => l.dish_id === dish_id)
      if (operation === 'remove') check(old, 'DISH', 'This item is not in your cart.')
      next = next.filter((l) => l.dish_id !== dish_id)
      if (operation !== 'remove')
        next.push({
          dish_id,
          quantity: quantity + (operation === 'set' ? 0 : (old?.quantity ?? 0)),
        })
    }
    const cap = next.length ? Math.min(args.max_total ?? Infinity, capFor(owner)) : Infinity
    const keepRules = next.length > 0 || operation === 'restrict' || operation === 'reset_budget'
    const rules = keepRules ? rulesFor(owner, args) : { allergens: [] }
    check(rules.allergens.length <= 20, 'INPUT', 'Too many cart exclusions.')
    const result = checkedQuote(owner, next, revision + 1, cap, rules,
      operation === 'restrict' || operation === 'remove')
    if (keepRules)
      db.run('INSERT OR REPLACE INTO cart_rules VALUES(?,?)', owner, JSON.stringify(rules))
    if (Number.isFinite(cap)) db.run('INSERT OR REPLACE INTO cart_limits VALUES(?,?)', owner, cap)
    if (next.length && ['set', 'remove', 'swap'].includes(operation)) {
      const id = operation === 'swap' ? replace_dish_id : dish_id
      const count = (rows) => rows.find((line) => line.dish_id === id)?.quantity ?? 0
      releasePortions(owner, id, count(lines) - count(next))
    }
    write(owner, next, keepRules)
    return result
  }
  function preview(owner, { expected_revision } = {}) {
    const snapshot = eligibleCart(owner)
    check(
      expected_revision === undefined || expected_revision === snapshot.revision,
      'STALE',
      'Your cart changed. Review it again.',
      409,
    )
    check(snapshot.items.length, 'EMPTY', 'Add something first.')
    const confirmation_id = secret(),
      expires = now() + reviewMs
    db.run(
      'INSERT OR REPLACE INTO previews VALUES(?,?,?,?,?,0)',
      owner,
      digest(confirmation_id),
      snapshot.revision,
      snapshot.total,
      expires,
    )
    return { ...snapshot, confirmation_id, expires_at: new Date(expires).toISOString() }
  }
  function place(owner, { confirmation_id, confirm_high_value }) {
    const review = db.get(
      'SELECT * FROM previews WHERE owner=? AND hash=?',
      owner,
      digest(confirmation_id),
    )
    check(
      review && review.expires > now(),
      'CONFIRMATION',
      'Missing, changed or expired preview. Preview the cart again.',
      409,
    )
    const snapshot = eligibleCart(owner)
    check(
      snapshot.revision === review.revision &&
        snapshot.total === review.total &&
        snapshot.items.length,
      'STALE',
      'Preview the new total.',
      409,
    )
    if (snapshot.requires_double_confirmation && (!review.challenged || !confirm_high_value)) {
      db.run('UPDATE previews SET challenged=1 WHERE owner=?', owner)
      return new Problem(
        'SECOND_CONFIRMATION',
        '₹' +
          snapshot.total +
          ' exceeds ₹2,000. Ask again and only after a second yes send confirm_high_value=true.',
        409,
      )
    }
    const id = 'TG-' + randomUUID()
    db.run('INSERT INTO orders VALUES(?,?,?,?,NULL)', id, owner, JSON.stringify(snapshot), now())
    write(owner, [])
    return order(owner, id)
  }
  function repeatLines(previous) {
    check(previous.status !== 'CANCELLED', 'CANCELLED', 'That order was cancelled.')
    check(previous.items.length, 'EMPTY', 'There are no items to repeat.')
    return previous.items.map(({ id, restaurant_id, name, quantity }) => {
      const current = dishes.get(id)
      check(
        current && current.restaurant_id === restaurant_id && current.name === name,
        'DISH',
        'An item from that order is no longer available.',
      )
      return { dish_id: id, quantity }
    })
  }
  function repeatable(profile, previous) {
    try {
      bill(profile, repeatLines(previous))
      return true
    } catch (e) {
      if (!(e instanceof Problem)) throw e
      return false
    }
  }
  function canRepeat(owner, previous) {
    if (!previous?.order_id) return false
    const row = db.get('SELECT * FROM orders WHERE owner=? AND id=?', owner, previous.order_id)
    return !!row && describe(row, db.profile(owner)).can_repeat
  }
  function describe(row, profile) {
    check(row, 'ORDER', 'Order not found.', 404)
    const status =
      row.cancelled !== null
        ? 'CANCELLED'
        : stages[
            Math.max(0, Math.min(stages.length - 1, Math.floor((now() - row.created) / stepMs)))
          ]
    const snapshot = JSON.parse(row.snapshot)
    // Older bills recorded only the effective budget, with no venue or separate cap.
    const previous = {
      request_diet: null,
      request_allergens: [],
      profile_budget: snapshot.budget,
      max_total: null,
      venue: null,
      ...snapshot,
      order_id: row.id,
      status,
      created_at: new Date(row.created).toISOString(),
      cancel_until: new Date(row.created + 2 * stepMs).toISOString(),
      step_ms: stepMs,
    }
    return { ...previous, can_repeat: repeatable(profile, previous) }
  }
  function order(owner, id) {
    return describe(
      id
        ? db.get('SELECT * FROM orders WHERE owner=? AND id=?', owner, id)
        : db.get(
            'SELECT * FROM orders WHERE owner=? ORDER BY created DESC,rowid DESC LIMIT 1',
            owner,
          ),
      db.profile(owner),
    )
  }
  function history(owner) {
    const profile = db.profile(owner)
    return db
      .all('SELECT * FROM orders WHERE owner=? ORDER BY created DESC,rowid DESC LIMIT 30', owner)
      .map((row) => describe(row, profile))
  }
  function cancel(owner, id) {
    const o = order(owner, id)
    if (o.status === 'CANCELLED') return o
    check(
      ['PLACED', 'ACCEPTED'].includes(o.status),
      'TOO_LATE',
      'Preparation has started. Cancellation is no longer available.',
      409,
    )
    db.run('UPDATE orders SET cancelled=? WHERE id=? AND owner=?', now(), id, owner)
    return order(owner, id)
  }
  // Shared dishes merge into one cart line. Host reductions release the newest
  // guest contributions first. Changing an invite alone never resets spending.
  function releasePortions(owner, dish, removed) {
    if (removed <= 0) return
    const rows = db.all(
      'SELECT id,quantity FROM group_portions WHERE owner=? AND dish_id=? ORDER BY id DESC',
      owner, dish,
    )
    for (const { id, quantity } of rows) {
      if (quantity > removed)
        return db.run('UPDATE group_portions SET quantity=? WHERE id=?', quantity - removed, id)
      db.run('DELETE FROM group_portions WHERE id=?', id)
      removed -= quantity
      if (!removed) break
    }
  }
  function group(user, action, { invite, dish_id, quantity }) {
    return db.atomic(() => {
      if (action === 'revoke') {
        db.run('DELETE FROM invitations WHERE owner=?', user)
        return { revoked: true }
      }
      if (action === 'create') {
        const current = eligibleCart(user)
        check(current.items.length, 'EMPTY', 'Start a cart first.')
        const token = secret()
        db.run(
          'INSERT OR REPLACE INTO invitations VALUES(?,?,?,?)',
          user,
          digest(token),
          current.items[0].restaurant_id,
          now() + 900000,
        )
        return { invite: token }
      }
      const invitation =
        invite &&
        db.get(
          'SELECT owner,venue FROM invitations WHERE hash=? AND expires>?',
          digest(invite),
          now(),
        )
      check(invitation, 'INVITE', 'This invite has expired or has been revoked.', 404)
      const { owner, venue } = invitation
      const host = scoped(owner),
        guest = db.profile(user)
      check(guest.demo || !kitchens.has(venue), 'RESTAURANT', 'Unknown restaurant.', 404)
      check(
        host.city === guest.city,
        'LOCATION',
        'Change your city to ' + host.city + ' to join this group.',
      )
      const current = eligibleCart(owner)
      const menu = listings(host, {}, venue)
      const remaining_budget = current.budget - current.total
      const portions = db.all(
        'SELECT dish_id,quantity FROM group_portions WHERE owner=? AND guest=?',
        owner, user,
      )
      const spent = portions.reduce((sum, p) => sum + dishes.get(p.dish_id).price * p.quantity, 0)
      const available = Math.min(remaining_budget, guest.budget - spent)
      // Never expose the host's address, distance, ETA or cart contents through a join link.
      const permitted = []
      for (const { eta_minutes, ...dish } of menu.dishes) {
        if (restriction(dish, guest)) continue
        const inCart = current.items.find((item) => item.id === dish.id)?.quantity ?? 0
        const max_quantity = Math.min(
          50 - inCart,
          Math.floor(available / dish.price),
        )
        if (max_quantity > 0) permitted.push({ ...dish, max_quantity })
      }
      if (action === 'menu')
        return {
          restaurant: menu.name,
          venue: restaurants.get(venue),
          budget: current.budget,
          remaining_budget,
          dishes: permitted,
        }
      const count = quantity === undefined ? 1 : quantity
      check(
        Number.isInteger(count) && count >= 1 && count <= 50,
        'QUANTITY',
        'Choose 1 to 50 portions.',
      )
      check(
        action === 'add' && permitted.some((d) => d.id === dish_id && d.max_quantity >= count),
        'RESTRICTED',
        'Unavailable under your group’s diet and spending limits.',
      )
      const updated = edit(owner, { dish_id, quantity: count })
      db.run(
        'INSERT INTO group_portions(owner,guest,dish_id,quantity) VALUES(?,?,?,?)',
        owner, user, dish_id, count,
      )
      if (quantity === undefined) return { added: true }
      return { added: true, quantity, remaining_budget: updated.budget - updated.total }
    })
  }
  function compare(owner, { dish_ids, quantity = 1 }) {
    const profile = scoped(owner)
    const cap = capFor(owner)
    const options = dish_ids.map((dish_id) => {
      const { items, restaurant } = bill(profile, [{ dish_id, quantity }], cap)
      return { ...items[0], restaurant: restaurant.name }
    })
    const cheapest = Math.min(...options.map((item) => item.subtotal))
    const fastest = Math.min(...options.map((item) => item.eta_minutes))
    return {
      options: options.map((item) => ({
        ...item,
        extra_rupees: item.subtotal - cheapest,
        extra_minutes: item.eta_minutes - fastest,
      })),
    }
  }
  const handlers = {
    compare_dishes: compare,
    search_restaurants: (owner, args) => listings(scoped(owner), args),
    get_menu: (owner, args) => listings(scoped(owner), {}, args.restaurant_id),
    add_to_cart: edit,
    view_cart: cart,
    preview_order: preview,
    place_order: place,
    track_order: (owner, args) => order(owner, args.order_id),
    cancel_order: (owner, args) => cancel(owner, args.order_id),
  }
  function invoke(owner, name, args) {
    const result = db.atomic(() => handlers[name](owner, args))
    if (result instanceof Problem) throw result
    return result
  }
  function version(owner) {
    const { revision } = db.get('SELECT revision FROM carts WHERE owner=?', owner)
    // Order insertion always bumps the cart. Cancellations and time transitions
    // are independent. Never parse stored order payloads on an unchanged tick.
    const active = db.all(
      'SELECT id,created,cancelled FROM orders WHERE owner=? ORDER BY created DESC,rowid DESC LIMIT 30',
      owner,
    )
    const at = now()
    return (
      revision +
      '|' +
      active
        .map((o) =>
          o.cancelled != null ? 'X' : Math.min(4, Math.floor((at - o.created) / stepMs)),
        )
        .join('')
    )
  }
  function browse(owner) {
    const { revision } = cartRow(owner)
    return { ...discover(scoped(owner)), revision }
  }
  return { invoke, cart, history, canRepeat, changeProfile, group, version, browse }
}
