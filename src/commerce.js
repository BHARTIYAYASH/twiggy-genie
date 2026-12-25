import { randomUUID } from 'node:crypto'
import { restaurants, dishes, restriction, eta, listings } from './catalogue.js'
import { secret, digest, check, Problem } from './db.js'

const stages = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED']
export const reviewMs = 5 * 60 * 1000
export function commerce(db, { stepMs = 15000, now = Date.now } = {}) {
  function cartRow(owner) {
    const { lines, revision } = db.get('SELECT lines,revision FROM carts WHERE owner=?', owner)
    return { lines: JSON.parse(lines), revision }
  }
  function quote(profile, lines, revision) {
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
      check(!reason, 'RESTRICTED', reason)
      check(quantity > 0 && quantity <= 50, 'QUANTITY', 'Choose 1 to 50 of a dish.')
      restaurant = r
      total += quantity * dish.price
      const minutes = eta(r, profile, dish.prep_minutes)
      eta_minutes = Math.max(eta_minutes, minutes)
      return { ...dish, quantity, subtotal: dish.price * quantity, eta_minutes: minutes }
    })
    check(
      total <= profile.budget,
      'BUDGET',
      '₹' +
        total +
        ' exceeds your ₹' +
        profile.budget +
        ' budget. Reduce the quantity or change your budget in your profile.',
    )
    return {
      revision,
      items,
      total,
      eta_minutes,
      restaurant: restaurant?.name ?? null,
      city: profile.city,
      address: profile.address,
      budget: profile.budget,
      requires_double_confirmation: total > 2000,
    }
  }
  function capFor(owner) {
    return db.get('SELECT amount FROM cart_limits WHERE owner=?', owner)?.amount ?? Infinity
  }
  function cart(owner) {
    const { lines, revision } = cartRow(owner)
    const profile = db.profile(owner)
    profile.budget = Math.min(profile.budget, capFor(owner))
    return quote(profile, lines, revision)
  }
  function write(owner, lines) {
    db.run('UPDATE carts SET lines=?,revision=revision+1 WHERE owner=?', JSON.stringify(lines), owner)
    db.run('DELETE FROM previews WHERE owner=?', owner)
    if (!lines.length) db.run('DELETE FROM cart_limits WHERE owner=?', owner)
    db.run(
      'DELETE FROM invitations WHERE owner=? AND venue<>?',
      owner,
      lines.length ? dishes.get(lines[0].dish_id).restaurant_id : '',
    )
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
      write(owner, keep ? lines : [])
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
    let next = operation === 'clear' ? [] : lines
    if (operation !== 'clear') {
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
    const result = quote(db.profile(owner), next, revision + 1)
    const cap = Math.min(args.max_total ?? Infinity, capFor(owner))
    if (Number.isFinite(cap) && next.length) {
      check(
        result.total <= cap,
        'BUDGET',
        'The cart would exceed ₹' + cap + '. Clear it to start a new request.',
      )
      db.run('INSERT OR REPLACE INTO cart_limits VALUES(?,?)', owner, cap)
      result.budget = Math.min(result.budget, cap)
    }
    write(owner, next)
    return result
  }
  function preview(owner) {
    const snapshot = cart(owner)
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
    const snapshot = cart(owner)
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
        const current = cart(user)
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
      const host = db.profile(owner),
        guest = db.profile(user)
      check(
        host.city === guest.city,
        'LOCATION',
        'Change your city to ' + host.city + ' to join this group.',
      )
      const current = cart(owner)
      const menu = listings(host, {}, venue)
      const permitted = menu.dishes.filter(
        (d) =>
          !restriction(d, guest) && d.price <= guest.budget && d.price + current.total <= current.budget,
      )
      if (action === 'menu')
        return {
          restaurant: menu.name,
          dishes: permitted.map(
            ({ id, name, price, allergens, spice_level, veg_type, jain_friendly }) => ({
              id,
              name,
              price,
              allergens,
              spice_level,
              veg_type,
              jain_friendly,
            }),
          ),
        }
      check(
        action === 'add' && permitted.some((d) => d.id === dish_id),
        'RESTRICTED',
        'Unavailable under your group’s diet and spending limits.',
      )
      edit(owner, { dish_id })
      return { added: true }
    })
  }
  const handlers = {
    search_restaurants: (owner, args) => listings(db.profile(owner), args),
    get_menu: (owner, args) => listings(db.profile(owner), {}, args.restaurant_id),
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
  return { invoke, cart, history, changeProfile, group }
}
