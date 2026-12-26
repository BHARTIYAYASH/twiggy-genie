import { randomUUID } from 'node:crypto'
import { restaurants, dishes, restriction, eta, distance, listings } from './catalogue.js'
import { secret, digest, check, Problem, normalize, strictestDiet, boundedRequestExclusions } from './db.js'

const stages = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED']
export const reviewMs = 5 * 60 * 1000
export function commerce(db, { stepMs = 15000, now = Date.now } = {}) {
  function cartRow(owner) {
    const { lines, revision } = db.get('SELECT lines,revision FROM carts WHERE owner=?', owner)
    return { lines: JSON.parse(lines), revision }
  }
  function requestRestrictions(owner) {
    const row = db.get('SELECT diet,exclude_allergens FROM cart_restrictions WHERE owner=?', owner)
    return row
      ? { ...(row.diet ? { diet: row.diet } : {}), exclude_allergens: JSON.parse(row.exclude_allergens) }
      : { exclude_allergens: [] }
  }
  function combineRestrictions(previous, { diet, exclude_allergens }) {
    const stricter = strictestDiet(previous.diet, diet)
    return {
      ...(stricter ? { diet: stricter } : {}),
      exclude_allergens: boundedRequestExclusions([...previous.exclude_allergens, ...(exclude_allergens || [])]),
    }
  }
  function hasRestrictions(rules) {
    return !!rules.diet || rules.exclude_allergens.length > 0
  }
  function restrictedProfile(profile, rules) {
    return {
      ...profile,
      diet: strictestDiet(profile.diet, rules.diet),
      allergens: normalize([...profile.allergens, ...rules.exclude_allergens]),
    }
  }
  function searchProfile(owner) {
    const profile = restrictedProfile(db.profile(owner), requestRestrictions(owner))
    profile.budget = Math.min(profile.budget, capFor(owner))
    return profile
  }
  function quote(profile, lines, revision, rules = { exclude_allergens: [] }, allowConflicts = false, profileBudget = profile.budget) {
    profile = restrictedProfile(profile, rules)
    const conflicts = []
    function conflict(code, message, dish_id) {
      check(allowConflicts, code, message)
      conflicts.push({ code, message, ...(dish_id ? { dish_id } : {}) })
    }
    let total = 0,
      restaurant,
      eta_minutes = 0
    const items = lines.map(({ dish_id, quantity }) => {
      const dish = dishes.get(dish_id)
      check(dish, 'DISH', 'Unknown dish.', 404)
      const r = restaurants.get(dish.restaurant_id)
      check(r.is_open, 'CLOSED', r.name + ' is closed.')
      check(r.city === profile.city, 'LOCATION', 'Outside your delivery city.')
      check(
        !restaurant || r.id === restaurant.id,
        'MIXED_CART',
        'Choose dishes from one restaurant per order.',
      )
      const reason = restriction(dish, profile)
      if (reason) conflict('RESTRICTED', reason, dish.id)
      check(quantity > 0 && quantity <= 50, 'QUANTITY', 'Choose 1 to 50 of a dish.')
      restaurant = r
      total += quantity * dish.price
      const minutes = eta(r, profile, dish.prep_minutes)
      eta_minutes = Math.max(eta_minutes, minutes)
      return { ...dish, quantity, subtotal: dish.price * quantity, eta_minutes: minutes }
    })
    if (total > profile.budget)
      conflict(
        'BUDGET',
        '₹' + total + ' exceeds your ₹' + profile.budget +
          ' budget. Reduce the quantity or clear the cart to start a new request.',
      )
    return {
      revision,
      items,
      total,
      eta_minutes,
      restaurant: restaurant?.name ?? null,
      restaurant_details: restaurant ? {
        rating: restaurant.rating, cuisine: restaurant.cuisine, open_hours: restaurant.open_hours,
        price_band: restaurant.price_band, distance_km: +distance(restaurant, profile).toFixed(2),
      } : null,
      profile_budget: profileBudget,
      city: profile.city,
      address: profile.address,
      budget: profile.budget,
      requires_double_confirmation: total > 2000,
      ...(hasRestrictions(rules) ? { request_restrictions: rules } : {}),
      ...(conflicts.length ? { restriction_conflicts: conflicts } : {}),
    }
  }
  function capFor(owner) {
    return db.get('SELECT amount FROM cart_limits WHERE owner=?', owner)?.amount ?? Infinity
  }
  // Views must remain readable while an existing cart is being corrected.
  // Checkout always requests a strict, validated quote instead.
  function cart(owner, strict = false) {
    const { lines, revision } = cartRow(owner)
    const profile = db.profile(owner)
    const profileBudget = profile.budget
    profile.budget = Math.min(profileBudget, capFor(owner))
    return quote(profile, lines, revision, requestRestrictions(owner), !strict, profileBudget)
  }
  function write(owner, lines, preserveEmptyRestrictions = false) {
    db.run('UPDATE carts SET lines=?,revision=revision+1 WHERE owner=?', JSON.stringify(lines), owner)
    db.run('DELETE FROM previews WHERE owner=?', owner)
    if (!lines.length && !preserveEmptyRestrictions) {
      db.run('DELETE FROM cart_limits WHERE owner=?', owner)
      db.run('DELETE FROM cart_restrictions WHERE owner=?', owner)
    }
    db.run(
      'DELETE FROM invitations WHERE owner=? AND venue<>?',
      owner,
      lines.length ? dishes.get(lines[0].dish_id).restaurant_id : '',
    )
  }
  // Reset is explicit user intent. A home reset invalidates checkout even
  // for external clients, without relaxing persisted restrictions or budget.
  function reset(owner, action, expectedRevision) {
    return db.atomic(() => {
      const { lines, revision } = cartRow(owner)
      check(expectedRevision === undefined || revision === expectedRevision,
        'STALE', 'Your cart changed. Review it again.', 409)
      if (action === 'clear') return edit(owner, { operation: 'clear', expected_revision: revision })
      if (action === 'reset-cap') db.run('DELETE FROM cart_limits WHERE owner=?', owner)
      write(owner, lines, true)
      return cart(owner)
    })
  }
  function repeatLines(owner) {
    const last = db.get('SELECT snapshot,cancelled FROM orders WHERE owner=? ORDER BY created DESC,rowid DESC LIMIT 1', owner)
    check(last && last.cancelled === null, 'ORDER', 'No recent order is available to repeat.', 404)
    return JSON.parse(last.snapshot).items.map((item) => ({ dish_id: item.id, quantity: item.quantity }))
  }
  function usual(owner) {
    const current = cart(owner)
    if (current.items.length) return null
    try {
      const result = quote(searchProfile(owner), repeatLines(owner), current.revision)
      const { restaurant, items, total, eta_minutes } = result
      return { restaurant, items, total, eta_minutes }
    } catch (e) {
      if (!(e instanceof Problem)) throw e
      return null
    }
  }
  function changeProfile(owner, profile) {
    return db.atomic(() => {
      const before = db.profile(owner)
      db.run('UPDATE users SET profile=? WHERE id=?', JSON.stringify(profile), owner)
      const { lines } = cartRow(owner)
      let keep = before.city === profile.city
      if (keep)
        try {
          quote(profile, lines, 0)
        } catch (e) {
          if (!(e instanceof Problem)) throw e
          keep = false
        }
      db.run('DELETE FROM invitations WHERE owner=?', owner)
      // Automatic profile-driven clearing is not consent to relax request restrictions.
      write(owner, keep ? lines : [], true)
      return { profile, cleared: !keep && lines.length > 0 }
    })
  }
  function edit(owner, args) {
    const { dish_id, quantity = 1, operation = 'add', replace_dish_id, expected_revision } = args
    const { lines, revision } = cartRow(owner)
    check(
      expected_revision === undefined || revision === expected_revision,
      'STALE',
      'Your cart changed. Review it again.',
      409,
    )
    const restrictOnly = operation === 'restrict'
    if (restrictOnly) {
      check(!dish_id && args.quantity === undefined && !replace_dish_id, 'RESTRICTED', 'Do not specify a dish when changing restrictions.')
      check(
        args.diet || args.exclude_allergens?.length || args.max_total !== undefined,
        'RESTRICTED',
        'Provide a diet, allergen exclusion or spending limit.',
      )
    }
    let next = operation === 'clear' ? [] : lines
    if (operation === 'repeat') {
      check(!lines.length, 'REPEAT', 'Clear your current cart before repeating your last order.')
      check(!dish_id && args.quantity === undefined && !replace_dish_id,
        'REPEAT', 'Do not specify individual dishes when repeating an order.')
      next = repeatLines(owner)
    } else if (operation !== 'clear' && !restrictOnly) {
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
        next.push({ dish_id, quantity: quantity + (operation === 'set' ? 0 : (old?.quantity ?? 0)) })
    }
    // A standalone restriction records explicit constraints even on an empty
    // cart. Only intentional emptying or checkout resets the current request.
    const resets = operation === 'clear'
    const rules = resets ? { exclude_allergens: [] } : combineRestrictions(requestRestrictions(owner), args)
    const cap = resets ? Infinity : Math.min(args.max_total ?? Infinity, capFor(owner))
    const profile = db.profile(owner)
    const profileBudget = profile.budget
    profile.budget = Math.min(profileBudget, cap)
    const result = quote(profile, next, revision + 1, rules, true, profileBudget)
    const conflicts = result.restriction_conflicts || []
    if (conflicts.length && !restrictOnly && operation !== 'remove') {
      // Corrective edits may leave another existing conflict for the user to
      // resolve, but cannot introduce a new restricted dish or worsen the bill.
      const before = quote(profile, lines, revision, rules, true)
      const oldConflicts = before.restriction_conflicts || []
      const oldDishConflicts = new Set(oldConflicts.filter((c) => c.dish_id).map((c) => c.dish_id))
      const newDishConflicts = conflicts.filter((c) => c.dish_id)
      const noNewConflicts = newDishConflicts.every((c) => oldDishConflicts.has(c.dish_id))
      const noWorseBudget = !conflicts.some((c) => c.code === 'BUDGET') ||
        (before.total > profile.budget && result.total <= before.total)
      const loweredQuantity = operation === 'set' &&
        quantity < (lines.find((l) => l.dish_id === dish_id)?.quantity ?? 0)
      const correctiveSwap = operation === 'swap' &&
        !newDishConflicts.some((c) => c.dish_id === dish_id) &&
        (newDishConflicts.length < oldDishConflicts.size || result.total < before.total)
      check(
        noNewConflicts && noWorseBudget && (loweredQuantity || correctiveSwap),
        conflicts[0].code,
        conflicts[0].message,
      )
    }
    if (Number.isFinite(cap))
      db.run('INSERT OR REPLACE INTO cart_limits VALUES(?,?)', owner, cap)
    if (hasRestrictions(rules))
      db.run(
        'INSERT OR REPLACE INTO cart_restrictions VALUES(?,?,?)',
        owner,
        rules.diet ?? null,
        JSON.stringify(rules.exclude_allergens),
      )
    write(owner, next, !resets)
    return result
  }
  function preview(owner) {
    const snapshot = cart(owner, true)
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
    const snapshot = cart(owner, true)
    check(
      snapshot.revision === review.revision && snapshot.total === review.total && snapshot.items.length,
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
  function describe(row) {
    check(row, 'ORDER', 'Order not found.', 404)
    const status =
      row.cancelled !== null
        ? 'CANCELLED'
        : stages[Math.max(0, Math.min(stages.length - 1, Math.floor((now() - row.created) / stepMs)))]
    return {
      ...JSON.parse(row.snapshot),
      order_id: row.id,
      status,
      created_at: new Date(row.created).toISOString(),
      cancel_until: row.cancelled === null ? new Date(row.created + stepMs * 2).toISOString() : null,
      simulator_step_ms: stepMs,
    }
  }
  function order(owner, id) {
    return describe(
      id
        ? db.get('SELECT * FROM orders WHERE owner=? AND id=?', owner, id)
        : db.get('SELECT * FROM orders WHERE owner=? ORDER BY created DESC,rowid DESC LIMIT 1', owner),
    )
  }
  function history(owner) {
    return db
      .all('SELECT * FROM orders WHERE owner=? ORDER BY created DESC,rowid DESC LIMIT 30', owner)
      .map(describe)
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
  function group(user, action, { invite, dish_id }) {
    return db.atomic(() => {
      if (action === 'revoke') {
        db.run('DELETE FROM invitations WHERE owner=?', user)
        return { revoked: true }
      }
      if (action === 'create') {
        const current = cart(user, true)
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
        db.get('SELECT owner,venue FROM invitations WHERE hash=? AND expires>?', digest(invite), now())
      check(invitation, 'INVITE', 'This invite has expired or has been revoked.', 404)
      const { owner, venue } = invitation
      const host = searchProfile(owner),
        guest = db.profile(user)
      check(
        host.city === guest.city,
        'LOCATION',
        'Change your city to ' + host.city + ' to join this group.',
      )
      const current = cart(owner, true)
      const menu = listings(host, {}, venue)
      const permitted = menu.dishes.filter(
        (d) =>
          !restriction(d, guest) && d.price <= guest.budget && d.price + current.total <= current.budget,
      )
      if (action === 'menu')
        return {
          restaurant: menu.name,
          restaurant_details: { rating: menu.rating, open_hours: menu.open_hours, price_band: menu.price_band, cuisine: menu.cuisine },
          remaining_budget: current.budget - current.total,
          dishes: permitted,
        }
      check(
        action === 'add' && permitted.some((d) => d.id === dish_id),
        'RESTRICTED',
        'Unavailable under your group’s diet and spending limits.',
      )
      const changed = edit(owner, { dish_id })
      return { added: true, remaining_budget: changed.budget - changed.total }
    })
  }
  const handlers = {
    search_restaurants: (owner, args) => listings(searchProfile(owner), args),
    get_menu: (owner, args) => listings(searchProfile(owner), {}, args.restaurant_id),
    add_to_cart: edit,
    view_cart: (owner) => cart(owner),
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
  return { invoke, cart, history, changeProfile, group, reset, usual }
}
