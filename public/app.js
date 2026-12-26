const $ = (s) => document.querySelector(s)
const paths = {
  brand: 'M11 2c0 7-3 10-10 10 7 0 10 3 10 10 0-7 3-10 10-10-7 0-10-3-10-10Z M20 1v6m-3-3h6',
  pin: 'M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0Z M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  down: 'm6 9 6 6 6-6',
  history: 'M3 11a9 9 0 1 1 2.3 7M3 5v6h6m3-4v5l3 2',
  bag: 'M5 7h14l2 14H3L5 7Zm3 2V6a4 4 0 0 1 8 0v3',
  user: 'M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M5 21v-2a7 5 0 0 1 14 0v2',
  wallet: 'M19 7V4L5 5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h16V8H5a2 2 0 0 1-2-2m18 6h-5v4h5',
  sliders:
    'M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0Zm6 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z',
  mic: 'M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0ZM5 10v1a7 7 0 1 0 14 0v-1m-7 8v4m-4 0h8',
  up: 'M12 20V4m-7 7 7-7 7 7',
  arrow: 'M5 19 19 5M6 5h13v13',
  spark: 'M9 3c0 7-2 9-8 9 6 0 8 2 8 9 0-7 2-9 8-9-6 0-8-2-8-9ZM19 1v6m-3-3h6m-3 12v5m-2.5-2.5h5',
  shuffle: 'M3 6h2c6 0 8 12 14 12h2m-3-3 3 3-3 3M3 18h2c2 0 4-2 5-4m4-5c2-2 3-3 5-3h2m-3-3 3 3-3 3',
  shield: 'M12 2 4 5v6c0 6 8 11 8 11s8-5 8-11V5Zm-4 9 3 3 5-5',
  close: 'm6 6 12 12M6 18 18 6',
  sound: 'M3 9h4l5-5v16l-5-5H3Zm13-1a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14',
}
const icon = (n) =>
  '<svg aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.85" fill="' +
  (n === 'brand' ? 'currentColor' : 'none') +
  '"><path d="' +
  paths[n] +
  '"/></svg>'
document.querySelectorAll('[data-icon]').forEach((i) => (i.innerHTML = icon(i.dataset.icon)))
const escape = (value) =>
  String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
const labels = { veg: 'Veg', jain: 'Jain', eggetarian: 'Eggetarian', nonveg: 'Non-veg' }
const cities = ['Pune', 'Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai']
const allergies = ['peanut', 'tree_nut', 'dairy', 'gluten', 'shellfish', 'soy', 'egg', 'fish']
const dialog = $('#dialog'),
  messages = $('#messages'),
  panel = $('#panel'),
  prompt = $('#prompt')
let me,
  mode,
  source,
  working = false,
  cartWorking = false,
  timer,
  voice = false
let panelReturnFocus,
  dialogReturnFocus,
  groupInvite,
  groupBusy = false
const fmt = (amount) => '₹' + Number(amount).toLocaleString('en-IN')
const readable = (value) =>
  String(value)
    .toLowerCase()
    .replaceAll('_', ' ')
    .replace(/^./, (v) => v.toUpperCase())
const safeLabel = (value) => escape(readable(value))
const statusClass = (value) =>
  ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED'].includes(value)
    ? value.toLowerCase()
    : ''
const dietary = (d) => {
  const key =
    d.veg_type === 'egg'
      ? 'eggetarian'
      : ['veg', 'nonveg', 'jain'].includes(d.veg_type)
        ? d.veg_type
        : null
  return (
    '<span class="badges">' +
    (key
      ? '<span class="badge ' +
        (key === 'nonveg' ? 'meat' : key === 'eggetarian' ? 'egg' : '') +
        '"><span class="veg ' +
        key +
        '"></span>' +
        escape(key === 'eggetarian' ? 'Contains egg' : labels[key]) +
        '</span>'
      : '') +
    (d.jain_friendly ? '<span class="badge jain">Jain-friendly</span>' : '') +
    '</span>'
  )
}
const allergensFor = (d) =>
  '<span class="badges">' +
  ((d.allergens || []).length
    ? d.allergens.map((a) => '<span class="badge allergen">' + safeLabel(a) + '</span>').join('')
    : '<span class="badge">No listed allergens</span>') +
  '</span>'
const spice = (n) => {
  if (!Number.isFinite(n)) return ''
  const level = Math.min(5, Math.max(0, n))
  return (
    '<span class="spice" aria-label="Spice level ' +
    level +
    ' of 5">' +
    Array.from({ length: 5 }, (_, i) => '<i class="' + (i < level ? 'hot' : '') + '"></i>').join(
      '',
    ) +
    '<span>' +
    (level <= 1 ? 'Mild' : level <= 3 ? 'Medium' : 'Fiery') +
    '</span></span>'
  )
}
function toast(text) {
  const n = dialog.open ? dialog.querySelector('.dialog-notice') : $('#notice')
  if (!n) return
  n.textContent = text
  n.classList.add('visible')
  clearTimeout(timer)
  timer = setTimeout(() => {
    n.classList.remove('visible')
    n.textContent = ''
  }, 4200)
}
async function responseJson(r) {
  let data
  try {
    data = await r.json()
  } catch {
    throw Object.assign(
      new Error('Unexpected server response. Please check your cart and try again.'),
      { status: r.status },
    )
  }
  if (!r.ok)
    throw Object.assign(new Error(data.message || 'Please try again.'), {
      status: r.status,
      code: data.code,
    })
  return data
}
async function api(route, body) {
  const r = await fetch(
    '/api/' + route,
    body !== undefined
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
      : {},
  )
  return responseJson(r)
}
// These stylized category illustrations are not photographs or ingredient claims.
function plateArt(photo) {
  const common =
    '<circle cx="60" cy="52" r="43" fill="#fffaf0"/><circle cx="60" cy="52" r="34" fill="#e9d9b9" stroke="#d0b990" stroke-width="1.5"/>'
  const food = [
    '<g fill="#c16d30"><rect x="35" y="35" width="19" height="19" rx="5"/><rect x="56" y="32" width="19" height="19" rx="5"/><rect x="49" y="55" width="19" height="19" rx="5"/><rect x="71" y="53" width="12" height="16" rx="4"/></g><g fill="#459160"><path d="M48 28q-10-7-13 2 6 7 13-2M76 44q10-8 14 1-7 8-14-1M60 76q-12 8-16 0 6-8 16 0"/></g>',
    '<g fill="#dc9a42"><ellipse cx="60" cy="42" rx="29" ry="14" transform="rotate(-15 60 42)"/><ellipse cx="57" cy="61" rx="29" ry="14" transform="rotate(13 57 61)"/></g><path d="M35 46q20-12 46-8M31 60q28-6 53 8" fill="none" stroke="#ad672c" stroke-width="3"/><circle cx="84" cy="73" r="8" fill="#67975c"/>',
    '<g fill="#faf6e9" stroke="#b5a784" stroke-width="1.4"><ellipse cx="46" cy="48" rx="17" ry="12"/><ellipse cx="72" cy="45" rx="17" ry="12"/><ellipse cx="61" cy="66" rx="17" ry="12"/></g><circle cx="85" cy="72" r="9" fill="#b9662e"/><circle cx="35" cy="29" r="6" fill="#67975c"/>',
    '<circle cx="60" cy="52" r="30" fill="#deb05f" stroke="#ad7434" stroke-width="4"/><circle cx="60" cy="52" r="23" fill="#f1cf84"/><g fill="#b85636"><circle cx="48" cy="41" r="6"/><circle cx="71" cy="48" r="6"/><circle cx="57" cy="65" r="6"/></g><g fill="#57965b"><path d="M60 32l6 8-9-1ZM38 55l9 1-4 8ZM75 64l4 8-8-2Z"/></g>',
    '<path d="M31 55q0-25 29-25t29 25Z" fill="#dca452"/><path d="M29 55q31-10 62 2l-4 7H32Z" fill="#57965b"/><path d="M33 64h54l-6 9H39Z" fill="#a66638"/><path d="M36 73h48q-2 9-24 9t-24-9" fill="#dca452"/><g fill="#f8e2b5"><circle cx="46" cy="41" r="2"/><circle cx="64" cy="36" r="2"/><circle cx="76" cy="44" r="2"/></g>',
    '<g fill="none" stroke="#ad753d" stroke-width="4" stroke-linecap="round"><path d="M37 38q45-12 43 8T37 69q-8-15 35-16M41 30q45 10 42 31T42 76M34 54q15-15 51 8"/></g><g fill="#58945e"><circle cx="48" cy="37" r="5"/><circle cx="79" cy="65" r="5"/><circle cx="43" cy="69" r="5"/></g>',
    '<circle cx="60" cy="52" r="28" fill="#bad69f"/><g fill="#569359"><path d="M39 46q-5-18 12-14 15 9 4 20ZM62 32q15-8 19 7 3 13-14 15ZM40 61q17-12 22 2 1 13-17 14ZM63 68q12-15 20-7 6 14-13 20Z"/></g><g fill="#dfa44a"><circle cx="54" cy="44" r="7"/><circle cx="72" cy="56" r="6"/><circle cx="52" cy="65" r="6"/></g>',
    '<g fill="#e6ac59"><circle cx="44" cy="45" r="13"/><circle cx="74" cy="49" r="13"/><circle cx="58" cy="69" r="13"/></g><g stroke="#b87933" stroke-width="2" fill="none"><path d="M40 38l9 13M70 42l9 13M54 62l9 13"/></g>',
    '<g stroke="#bca477" stroke-width="1.3"><circle cx="46" cy="40" r="12" fill="#bb783d"/><circle cx="74" cy="40" r="12" fill="#e5b85e"/><circle cx="46" cy="68" r="12" fill="#a8bf82"/><ellipse cx="73" cy="67" rx="13" ry="11" fill="#fff1ce"/></g>',
  ]
  return (
    '<svg viewBox="0 0 120 104" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">' +
    common +
    (food[photo] || food[8]) +
    '</svg>'
  )
}
let offset = 0
function suggestions() {
  $('#suggestions').replaceChildren()
  const available = me.ideas.slice()
  if (me.usual)
    available.unshift([
      8,
      'My usual',
      me.usual.items.map((i) => i.quantity + ' × ' + i.name).join(', ') +
        ' · ' +
        fmt(me.usual.total),
      'my usual',
    ])
  $('#ideas').hidden = false
  $('#shuffle').hidden = available.length <= 4
  if (!available.length) {
    $('#suggestions').innerHTML =
      '<p class="empty-ideas">No featured ideas fit your current limits. Try asking for a specific dish, or update your preferences.</p>'
    return
  }
  for (let j = 0; j < Math.min(4, available.length); j++) {
    const [photo, title, sub, request] = available[(j + offset) % available.length]
    const b = document.createElement('button')
    b.className = 'idea'
    b.innerHTML =
      '<span class="photo f' +
      Number(photo) +
      '">' +
      plateArt({ 0: 0, 1: 8, 2: 1, 3: 5, 4: 4, 5: 7, 6: 6, 7: 8, 8: 8 }[photo] ?? 8) +
      '</span><i class="arrow-icon">' +
      icon('arrow') +
      '</i><strong>' +
      escape(title) +
      '</strong><small>' +
      escape(sub) +
      '</small>'
    b.onclick = () => chat(request)
    $('#suggestions').append(b)
  }
}
$('#shuffle').onclick = () => {
  offset += 4
  suggestions()
}
function preferences() {
  const p = me.profile
  $('#assisted-option').hidden = !me.assisted_planner
  if (!me.assisted_planner) $('#assisted').checked = false
  $('#city').textContent = p.city
  $('#budget span').textContent = fmt(p.budget)
  $('#diet span:last-child').textContent = labels[p.diet]
  $('#diet .veg').className = 'veg ' + p.diet
  $('#prefs span').textContent = p.allergens.length ? p.allergens.length + ' excluded' : 'Allergens'
  $('#prefs').setAttribute(
    'aria-label',
    'Food preferences, ' + p.allergens.length + ' allergens excluded',
  )
  $('#account').innerHTML = me.email ? escape(me.email[0].toUpperCase()) : icon('user')
  suggestions()
}
const closeButton =
  '<button type="button" class="close" aria-label="Close">' + icon('close') + '</button>'
const drawerMedia = matchMedia('(max-width:1050px)')
function drawerState() {
  const active = !!mode && drawerMedia.matches
  $('header').inert = active
  $('#stage').inert = active
  document.body.classList.toggle('drawer-open', active)
  panel.setAttribute('role', active ? 'dialog' : 'complementary')
  if (active) panel.setAttribute('aria-modal', 'true')
  else panel.removeAttribute('aria-modal')
  $('#shade').hidden = !active
}
drawerMedia.addEventListener('change', drawerState)
function showPanel(name) {
  const was = mode
  if (name && !was) panelReturnFocus = document.activeElement
  mode = name
  panel.hidden = !name
  $('#bag').setAttribute('aria-expanded', String(name === 'cart'))
  $('#orders').setAttribute('aria-expanded', String(name === 'orders'))
  drawerState()
  if (name) {
    drawPanel()
    if (drawerMedia.matches && name !== was) panel.querySelector('.close')?.focus()
  } else if (was && panelReturnFocus?.isConnected && drawerMedia.matches && !dialog.open)
    panelReturnFocus.focus()
}
function restaurantDetails(details) {
  if (!details) return ''
  return (
    '<div class="badges">' +
    (details.rating != null
      ? '<span class="badge rating">★ ' + escape(details.rating) + '</span>'
      : '') +
    (details.cuisine ? '<span class="badge">' + escape(details.cuisine) + '</span>' : '') +
    (details.distance_km != null
      ? '<span class="badge">' + escape(details.distance_km) + ' km</span>'
      : '') +
    (details.price_band
      ? '<span class="badge">' +
        '₹'.repeat(Math.min(4, Math.max(1, Number(details.price_band)))) +
        '</span>'
      : '') +
    '</div>' +
    (details.open_hours
      ? '<p>Open ' +
        escape(
          typeof details.open_hours === 'object'
            ? Object.values(details.open_hours).join('–')
            : details.open_hours,
        ) +
        '</p>'
      : '')
  )
}
function budgetMeter(cart) {
  const cap = cart.budget
  const profile = cart.profile_budget ?? me.profile.budget
  const hasCap = cap < profile
  return (
    '<div class="budget-meter"><div class="row"><strong>Cart budget</strong><b>' +
    fmt(cart.total) +
    ' / ' +
    fmt(cap) +
    '</b></div><progress aria-label="Cart budget used" value="' +
    Math.min(cart.total, cap) +
    '" max="' +
    Math.max(1, cap) +
    '"></progress><p>' +
    fmt(Math.max(0, cap - cart.total)) +
    ' left' +
    (hasCap ? ' · Profile ' + fmt(profile) : '') +
    '</p>' +
    (hasCap
      ? '<p>Your current chat request has a tighter limit than your default budget.</p><button class="secondary wide" id="resetCap">Reset chat cap</button>'
      : '') +
    '</div>'
  )
}
async function editCart(route, cart, body = {}) {
  if (working || cartWorking) return
  cartWorking = true
  panel.querySelectorAll('button:not(.close)').forEach((b) => (b.disabled = true))
  try {
    const changed = await api(route, { expected_revision: cart.revision, ...body })
    invalidate()
    const refreshed = await api('me')
    Object.assign(me, { ideas: refreshed.ideas, usual: refreshed.usual })
    update({ ...refreshed, cart: refreshed.cart ?? changed })
    suggestions()
  } catch (e) {
    toast(e.message)
    try {
      update(await api('me'))
    } catch {}
  } finally {
    cartWorking = false
    if (mode) drawPanel()
  }
}
function drawPanel() {
  const { cart, orders } = me
  const isCart = mode === 'cart'
  const active = document.activeElement
  const focusId = panel.contains(active) ? active.id : ''
  const focusDish = panel.contains(active) ? active.dataset.dish : null
  const focusAction = panel.contains(active) ? active.dataset.action : null
  panel.innerHTML =
    '<div class="section-head"><h2 id="panel-title">' +
    (isCart ? 'Your cart' : 'Your orders') +
    '</h2>' +
    closeButton +
    '</div>'
  panel.setAttribute('aria-labelledby', 'panel-title')
  panel.querySelector('.close').onclick = () => showPanel(null)
  if (isCart) {
    const constraints = cart.request_restrictions || { exclude_allergens: [] }
    if (!cart.items.length) {
      panel.insertAdjacentHTML(
        'beforeend',
        '<div class="empty-state"><img src="/genie.svg" alt=""><h3>Nothing in your cart yet</h3><p>Ask Genie for a meal or explore an idea.</p></div>',
      )
    } else {
      panel.insertAdjacentHTML(
        'beforeend',
        '<div class="restaurant-box"><span class="eyebrow">YOUR RESTAURANT</span><h3>' +
          escape(cart.restaurant) +
          '</h3>' +
          restaurantDetails(cart.restaurant_details) +
          '<p>' +
          escape(cart.eta_minutes) +
          ' min ETA · ' +
          escape(cart.address) +
          '</p></div>',
      )
      const lines = cart.items
        .map(
          (i) =>
            '<div class="line"><div><strong>' +
            escape(i.name) +
            '</strong><div class="badges">' +
            dietary(i) +
            spice(i.spice_level) +
            '</div><p>' +
            fmt(i.price) +
            ' each</p>' +
            allergensFor(i) +
            '</div><div><b>' +
            fmt(i.subtotal) +
            '</b><div class="stepper"><button aria-label="Decrease ' +
            escape(i.name) +
            ' quantity" data-action="minus" data-dish="' +
            escape(i.id) +
            '" data-n="' +
            (i.quantity - 1) +
            '">−</button><span>' +
            i.quantity +
            '</span><button aria-label="Increase ' +
            escape(i.name) +
            ' quantity" data-action="plus" data-dish="' +
            escape(i.id) +
            '" data-n="' +
            (i.quantity + 1) +
            '">+</button></div></div></div>',
        )
        .join('')
      panel.insertAdjacentHTML('beforeend', lines)
    }
    if (cart.request_restrictions) {
      panel.insertAdjacentHTML(
        'beforeend',
        '<div class="safety-card">' +
          icon('shield') +
          '<div><strong>Active request protections</strong>' +
          escape(
            [
              constraints.diet && labels[constraints.diet],
              ...(constraints.exclude_allergens || []).map((a) => 'No ' + a.replaceAll('_', ' ')),
            ]
              .filter(Boolean)
              .join(' · '),
          ) +
          '<p>Based on menu labels; cross-contact is unknown.</p></div></div>',
      )
    }
    if (cart.restriction_conflicts?.length)
      panel.insertAdjacentHTML(
        'beforeend',
        '<div class="warning" role="alert">' +
          escape(cart.restriction_conflicts.map((c) => c.message).join(' · ')) +
          ' Remove affected items before reviewing.</div>',
      )
    panel.insertAdjacentHTML('beforeend', budgetMeter(cart))
    if (cart.items.length) {
      panel.insertAdjacentHTML(
        'beforeend',
        '<div class="bill row"><b>Total</b><b>' +
          fmt(cart.total) +
          '</b></div>' +
          (cart.requires_double_confirmation
            ? '<div class="warning">Above ₹2,000 · Genie will ask you to confirm twice.</div>'
            : '') +
          '<button class="primary wide" id="review">Review order (5-min lock)</button><button class="secondary wide" id="invite">Invite friends to add food</button>',
      )
      $('#review').disabled = !!cart.restriction_conflicts?.length || cartWorking
      $('#review').onclick = () => chat('Review my cart')
      $('#invite').onclick = shareCart
    }
    if (cart.items.length || cart.request_restrictions || cart.budget < me.profile.budget) {
      panel.insertAdjacentHTML(
        'beforeend',
        '<button class="secondary wide danger" id="clear">' +
          (cart.items.length ? 'Clear cart' : 'Clear request limits') +
          '</button>',
      )
      $('#clear').onclick = () =>
        confirmAction(
          'Clear cart and request limits?',
          'This removes all items and request-specific limits. Your saved food preferences stay in place.',
          'Clear cart',
          () => editCart('cart/clear', cart),
        )
    }
    if ($('#resetCap'))
      $('#resetCap').onclick = () =>
        confirmAction(
          'Reset chat budget?',
          'Your default budget will apply. Diet and allergen exclusions will stay active.',
          'Reset chat cap',
          () => editCart('cart/reset-cap', cart),
        )
    panel.querySelectorAll('[data-dish]').forEach((b) => {
      b.disabled = cartWorking
      b.onclick = () => {
        let n = Number(b.dataset.n)
        editCart('add_to_cart', cart, {
          operation: n ? 'set' : 'remove',
          quantity: n || 1,
          dish_id: b.dataset.dish,
        })
      }
    })
  } else {
    if (!orders.length)
      panel.insertAdjacentHTML(
        'beforeend',
        '<div class="empty-state"><img src="/genie.svg" alt=""><h3>No orders yet</h3><p>Your confirmed orders will appear here.</p></div>',
      )
    for (const o of orders) {
      const node = document.createElement('article')
      const stages = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED']
      const index = stages.indexOf(o.status)
      const date = new Date(o.created_at)
      node.className = 'order'
      node.innerHTML =
        '<div class="row"><strong>' +
        escape(o.restaurant) +
        '</strong><b>' +
        fmt(o.total) +
        '</b></div><div class="status ' +
        statusClass(o.status) +
        '">' +
        safeLabel(o.status) +
        '</div><p>' +
        escape(date.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })) +
        '</p><p>Order ' +
        escape(o.order_id) +
        '</p>' +
        (o.address ? '<p>' + escape(o.address) + '</p>' : '') +
        (o.eta_minutes != null
          ? '<p>Quoted delivery ETA: ' + escape(o.eta_minutes) + ' min</p>'
          : '') +
        o.items
          .map(
            (i) =>
              '<div class="line"><div><strong>' +
              escape(i.quantity + ' × ' + i.name) +
              '</strong>' +
              dietary(i) +
              allergensFor(i) +
              '</div><b>' +
              fmt(i.subtotal ?? i.price * i.quantity) +
              '</b></div>',
          )
          .join('') +
        (index >= 0
          ? '<ol class="progress-track" aria-label="Order progress">' +
            stages
              .map(
                (v, j) =>
                  '<li class="' +
                  (j <= index ? 'reached ' : '') +
                  (j === index ? 'current' : '') +
                  '"' +
                  (j === index ? ' aria-current="step"' : '') +
                  '>' +
                  safeLabel(v) +
                  '</li>',
              )
              .join('') +
            '</ol><p>Demo tracking advances in ' +
            (o.simulator_step_ms || 15000) / 1000 +
            '-second stages; quoted delivery ETA is separate.</p>'
          : '')
      if (['PLACED', 'ACCEPTED'].includes(o.status) && o.cancel_until) {
        const b = document.createElement('button')
        b.className = 'secondary wide danger'
        b.dataset.cancelUntil = o.cancel_until
        b.onclick = () =>
          confirmAction(
            'Cancel this order?',
            'You can only cancel while the order is placed or accepted.',
            'Cancel order',
            async () => {
              try {
                await api('cancel_order', { order_id: o.order_id })
                update(await api('me'))
                toast('Order cancelled')
              } catch (e) {
                toast(e.message)
              }
            },
          )
        node.append(b)
      }
      panel.append(node)
    }
    if (me.usual) {
      panel.insertAdjacentHTML(
        'beforeend',
        '<button id="repeat" class="primary wide">Order my usual · ' +
          fmt(me.usual.total) +
          '</button>',
      )
      $('#repeat').onclick = () => chat('my usual')
    }
  }
  if (
    focusId &&
    document.getElementById(focusId) &&
    panel.contains(document.getElementById(focusId))
  )
    document.getElementById(focusId).focus({ preventScroll: true })
  else if (focusDish)
    Array.from(panel.querySelectorAll('[data-dish]'))
      .find((b) => b.dataset.dish === focusDish && b.dataset.action === focusAction)
      ?.focus({ preventScroll: true })
  else if (active?.classList?.contains('close') && drawerMedia.matches)
    panel.querySelector('.close')?.focus({ preventScroll: true })
  updateTimers()
}
function confirmAction(title, message, label, action) {
  showDialog(
    title,
    '<p>' +
      escape(message) +
      '</p><button class="primary wide" id="confirmAction">' +
      escape(label) +
      '</button><button class="secondary wide" id="cancelAction">Keep as is</button>',
  )
  $('#confirmAction').onclick = () => {
    dialog.close()
    action()
  }
  $('#cancelAction').onclick = () => dialog.close()
}
function update({ cart, orders, usual }) {
  if (!me || !cart || !orders) return
  if (me.cart.revision !== cart.revision && !working) invalidate()
  const previous = me.orders
  const changed =
    JSON.stringify(me.cart) !== JSON.stringify(cart) ||
    JSON.stringify(previous) !== JSON.stringify(orders) ||
    (usual !== undefined && JSON.stringify(me.usual) !== JSON.stringify(usual))
  Object.assign(me, { cart, orders })
  if (usual !== undefined) me.usual = usual
  $('#count').textContent = cart.items.reduce((a, i) => a + i.quantity, 0)
  $('#bag').setAttribute('aria-label', 'Your cart, ' + $('#count').textContent + ' items')
  if (mode && changed) drawPanel()
  if (changed && usual !== undefined && !document.body.classList.contains('chat')) suggestions()
  for (const order of orders) {
    const before = previous.find((o) => o.order_id === order.order_id)
    if (before && before.status !== order.status) {
      const note = document.createElement('div')
      note.className = 'status ' + statusClass(order.status)
      note.textContent = order.restaurant + ' · ' + readable(order.status)
      if (document.body.classList.contains('chat')) {
        messages.append(note)
        scrollEnd()
      }
      $('#announcer').textContent = note.textContent
      toast(note.textContent)
    }
  }
}
async function shareCart() {
  try {
    const { invite } = await api('group/create', {})
    const link = location.origin + '/#join=' + invite
    showDialog(
      'Group order',
      '<p>Anyone with this link can add to your cart for 15 minutes. Only you can confirm checkout. Creating a link replaces the old one.</p><label>Invite link<input readonly value="' +
        escape(link) +
        '"></label><button id="copyInvite" class="primary wide">Copy link</button><button id="revoke" class="secondary wide">Stop sharing</button>',
    )
    $('#copyInvite').onclick = async () => {
      try {
        await navigator.clipboard.writeText(link)
        $('#copyInvite').textContent = 'Copied'
      } catch {
        dialog.querySelector('input').select()
        $('#copyInvite').textContent = 'Select and copy the link above'
      }
    }
    $('#revoke').onclick = async () => {
      await api('group/revoke', {})
      dialog.close()
      toast('Sharing stopped')
    }
  } catch (e) {
    toast(e.message)
  }
}
async function joinGroup(inviteFromPrefs) {
  const hashInvite = new URLSearchParams(location.hash.slice(1)).get('join')
  const invite = typeof inviteFromPrefs === 'string' ? inviteFromPrefs : hashInvite
  if (!invite) return
  if (hashInvite) history.replaceState(null, '', location.pathname + location.search)
  groupInvite = invite
  try {
    await drawGroup(invite)
  } catch (e) {
    showDialog(
      'Group order',
      '<p>' +
        escape(e.message) +
        '</p><button class="secondary wide" id="jointPrefs">Change preferences</button>',
    )
    $('#jointPrefs').onclick = () => profile(true)
  }
}
async function drawGroup(invite) {
  const menu = await api('group/menu', { invite })
  showDialog(
    'Join ' + escape(menu.restaurant),
    '<p>Your preferences and the host’s limits apply. Only the host confirms checkout.</p><div class="group-meta">' +
      restaurantDetails(menu.restaurant_details) +
      '<strong>Host budget left: ' +
      fmt(menu.remaining_budget ?? 0) +
      '</strong></div><button class="secondary wide" id="jointPrefs">Change preferences</button>',
  )
  $('#jointPrefs').onclick = () => profile(true)
  if (!menu.dishes.length)
    dialog.insertAdjacentHTML('beforeend', '<p>No eligible dishes fit the remaining budget.</p>')
  for (const d of menu.dishes) {
    const line = document.createElement('div')
    line.className = 'line'
    line.innerHTML =
      '<div><strong>' +
      escape(d.name) +
      '</strong>' +
      dietary(d) +
      spice(d.spice_level) +
      allergensFor(d) +
      '<p>' +
      fmt(d.price) +
      '</p></div><button class="secondary">Add</button>'
    const add = line.querySelector('button')
    add.setAttribute('aria-label', 'Add ' + d.name)
    add.onclick = async () => {
      if (groupBusy) return
      groupBusy = true
      dialog.querySelectorAll('button').forEach((b) => (b.disabled = true))
      try {
        await api('group/add', { invite, dish_id: d.id })
        await drawGroup(invite)
        toast('Added ' + d.name + '. You can add another if budget allows.')
      } catch (e) {
        dialog.querySelector('.error').textContent = e.message
      } finally {
        groupBusy = false
        dialog.querySelectorAll('button').forEach((b) => (b.disabled = false))
      }
    }
    dialog.append(line)
  }
}
dialog.addEventListener('close', () => {
  if (!dialog.open) {
    dialog.replaceChildren()
    groupInvite = null
    dialog.classList.remove('popover')
    if (dialogReturnFocus?.isConnected) dialogReturnFocus.focus({ preventScroll: true })
    else if (mode && drawerMedia.matches)
      panel.querySelector('.close')?.focus({ preventScroll: true })
  }
})
function showDialog(title, html, compact = false) {
  const wasOpen = dialog.open
  if (!wasOpen) dialogReturnFocus = document.activeElement
  dialog.classList.toggle('popover', compact)
  dialog.innerHTML =
    '<div class="section-head"><h2 id="dialog-title">' +
    title +
    '</h2>' +
    closeButton +
    '</div>' +
    html +
    '<div class="error" role="alert"></div><div class="dialog-notice" role="status" aria-live="polite"></div>'
  dialog.querySelector('.close').onclick = () => dialog.close()
  if (!wasOpen) dialog.showModal()
  dialog.querySelector('.close').focus({ preventScroll: true })
}
async function copyText(value, button) {
  try {
    await navigator.clipboard.writeText(value)
    button.textContent = 'Copied'
  } catch {
    toast('Clipboard unavailable. Select and copy the text manually.')
  }
}

function mcpDialog() {
  showDialog(
    'Connect an assistant',
    '<div class="safety-card">' +
      icon('shield') +
      '<div><strong id="connectionStatus">' +
      (me.mcp_connected ? 'Active connection' : 'No active connection') +
      '</strong>Access lasts 24 hours. Only share a token with an assistant you trust.</div></div><p>Creating a new token revokes the previous one. Copy your token now; it won’t be shown again.</p><label>Streamable HTTP URL<input id="mcpUrl" readonly></label><button class="secondary wide" id="copyUrl">Copy endpoint</button><button class="primary wide" id="generate">Create token</button><div id="tokenDetails"></div><button class="secondary wide danger" id="disconnect">Revoke token</button>',
  )
  const url = location.origin + '/mcp'
  $('#mcpUrl').value = url
  $('#copyUrl').onclick = () => copyText(url, $('#copyUrl'))
  $('#generate').onclick = async () => {
    if (me.mcp_connected && !window.confirm('Create a new token and revoke the current one?'))
      return
    $('#generate').disabled = true
    try {
      const { token } = await api('mcp/token', {})
      me.mcp_connected = true
      $('#connectionStatus').textContent = 'Active connection'
      const detail = $('#tokenDetails')
      detail.innerHTML =
        '<label>Private bearer token<input id="privateToken" readonly autocomplete="off"></label><button class="secondary wide" id="copyToken">Copy token</button><p>Example configuration for a compatible Streamable HTTP MCP client. Keep this snippet private.</p><pre class="copy-box" id="mcpSnippet"></pre><button class="secondary wide" id="copyConfig">Copy JSON config</button>'
      $('#privateToken').value = token
      const json = JSON.stringify(
        { mcpServers: { twiggy: { url, headers: { Authorization: 'Bearer ' + token } } } },
        null,
        2,
      )
      $('#mcpSnippet').textContent = json
      $('#copyToken').onclick = () => copyText(token, $('#copyToken'))
      $('#copyConfig').onclick = () => copyText(json, $('#copyConfig'))
      $('#generate').textContent = 'Create another token'
      toast('Token created. Copy it before closing.')
    } catch (e) {
      dialog.querySelector('.error').textContent = e.message
    } finally {
      $('#generate').disabled = false
    }
  }
  $('#disconnect').onclick = () =>
    confirmAction(
      'Disconnect assistant?',
      'This immediately revokes the existing MCP token.',
      'Revoke token',
      async () => {
        try {
          await api('mcp/revoke', {})
          me.mcp_connected = false
          toast('Assistant disconnected')
        } catch (e) {
          toast(e.message)
        }
      },
    )
}
function account(register = false) {
  if (!me) return
  if (me.email) {
    showDialog(
      'Your account',
      '<p>' +
        escape(me.email) +
        '</p><button class="primary wide" id="editProfile">Edit preferences</button><button class="secondary wide" id="linkMcp">Connect an assistant</button><button class="secondary wide" id="logout">Sign out</button>',
    )
    $('#editProfile').onclick = () => profile()
    $('#linkMcp').onclick = mcpDialog
    $('#logout').onclick = async () => {
      try {
        source?.close()
        await api('logout', {})
        location.reload()
      } catch (e) {
        toast(e.message)
      }
    }
    return
  }
  showDialog(
    register ? 'Create account' : 'Sign in',
    '<p>Save your preferences and order history.</p>' +
      (me.cart.items.length
        ? '<div class="warning">Your guest cart (' +
          fmt(me.cart.total) +
          ') won’t carry over when you sign in.</div>'
        : '<p>Your guest cart and chat stay separate.</p>') +
      '<form id="auth"><label>Email<input name="email" type="email" autocomplete="email" required></label><label>Password<input name="password" type="password" autocomplete="' +
      (register ? 'new' : 'current') +
      '-password" placeholder="At least 10 characters" minlength="10" maxlength="128" required></label><button class="primary wide">' +
      (register ? 'Create account' : 'Sign in') +
      '</button></form><button class="secondary wide" id="switch">' +
      (register ? 'I already have an account' : 'Create an account') +
      '</button>',
  )
  $('#switch').onclick = () => account(!register)
  $('#auth').onsubmit = async (e) => {
    e.preventDefault()
    const form = e.target,
      button = form.querySelector('button')
    if (button.disabled) return
    button.disabled = true
    try {
      const data = Object.fromEntries(new FormData(form))
      await api(register ? 'signup' : 'login', register ? { ...data, profile: me.profile } : data)
      location.reload()
    } catch (e) {
      dialog.querySelector('.error').textContent = e.message
      button.disabled = false
    }
  }
}
const optionTags = (values, selected, dict = {}) =>
  values
    .map(
      (v) =>
        '<option value="' +
        escape(v) +
        '"' +
        (v === selected ? ' selected' : '') +
        '>' +
        escape(dict[v] || v) +
        '</option>',
    )
    .join('')
async function saveProfile(v, returnToGroup = false) {
  if (working || cartWorking) throw new Error('Wait for the current request to finish.')
  const result = await api('profile', v)
  const refreshed = await api('me')
  Object.assign(me, { profile: refreshed.profile, ideas: refreshed.ideas, usual: refreshed.usual })
  invalidate()
  preferences()
  update(refreshed)
  const invite = returnToGroup ? groupInvite : null
  if (invite) {
    await drawGroup(invite)
    toast('Preferences saved')
  } else {
    dialog.close()
    toast(result.cleared ? 'Preferences saved. Your old cart was cleared.' : 'Preferences saved')
  }
}
function quickPreference(kind) {
  if (!me) return
  const p = me.profile
  const field =
    kind === 'city'
      ? '<label>Delivery city<select name="city">' +
        optionTags(cities, p.city) +
        '</select></label><p>Changing city uses its centre for ETA. You can add a precise address in Food preferences.</p>'
      : kind === 'diet'
        ? '<label>Diet<select name="diet">' +
          optionTags(Object.keys(labels), p.diet, labels) +
          '</select></label><p>Jain-friendly tags follow menu data; ingredient and cross-contact details may be incomplete.</p>'
        : '<label>Default budget (₹)<input name="budget" type="number" min="1" max="100000" value="' +
          p.budget +
          '" required></label><p>Chat-specific limits may be lower. Review those in your cart.</p>'
  showDialog(
    { city: 'Delivery city', diet: 'Your diet', budget: 'Default budget' }[kind],
    '<p>Changes invalidate checkout and may clear incompatible cart items.</p><form id="quickProfile">' +
      field +
      '<button class="primary wide">Apply</button></form><button class="secondary wide" id="fullPrefs">All food preferences</button>',
    true,
  )
  $('#fullPrefs').onclick = () => profile()
  $('#quickProfile').onsubmit = async (e) => {
    e.preventDefault()
    const f = e.target,
      button = f.querySelector('button'),
      value = new FormData(f).get(kind)
    const next = { ...p, [kind]: kind === 'budget' ? Number(value) : value }
    if (kind === 'city' && value !== p.city) {
      next.address = value + ' city centre'
      delete next.lat
      delete next.lng
    }
    button.disabled = true
    try {
      await saveProfile(next)
    } catch (e) {
      dialog.querySelector('.error').textContent = e.message
      button.disabled = false
    }
  }
}
function profile(returnToGroup = false, onboarding = false) {
  if (!me) return
  returnToGroup = returnToGroup === true
  const p = me.profile
  showDialog(
    onboarding ? 'Welcome to Twiggy Genie' : 'Food preferences',
    (onboarding
      ? '<p>Before we find food, confirm your delivery city, diet and budget. You can change them any time.</p>'
      : '<p>Changes invalidate checkout. Incompatible items may clear the cart.</p>') +
      '<form id="profile"><label>Delivery city<select name="city">' +
      optionTags(cities, p.city) +
      '</select></label><label>Delivery address<input name="address" value="' +
      escape(p.address) +
      '" maxlength="240" required></label><button type="button" class="secondary wide" id="gps">Use GPS for ETA</button><p id="gpsStatus">Approximate city-centre ETA unless precise coordinates are set.</p><details><summary>Delivery coordinates (optional)</summary><div class="grid"><label>Latitude<input type="number" min="-90" max="90" step="any" name="lat" value="' +
      escape(p.lat ?? '') +
      '"></label><label>Longitude<input type="number" min="-180" max="180" step="any" name="lng" value="' +
      escape(p.lng ?? '') +
      '"></label></div></details><div class="grid"><label>Diet<select name="diet">' +
      optionTags(Object.keys(labels), p.diet, labels) +
      '</select></label><label>Budget in ₹<input name="budget" type="number" min="1" max="100000" value="' +
      p.budget +
      '" required></label></div><fieldset><legend>Exclude allergens</legend><div class="grid">' +
      allergies
        .map(
          (k) =>
            '<label class="check"><input name="allergens" type="checkbox" value="' +
            k +
            '"' +
            (p.allergens.includes(k) ? ' checked' : '') +
            '>' +
            readable(k) +
            '</label>',
        )
        .join('') +
      '</div></fieldset><p>Based on menu labels. Cross-contact is unknown.</p><button class="primary wide">Save preferences</button></form>',
  )
  const f = $('#profile')
  const clearCoords = () => {
    f.elements.lat.value = ''
    f.elements.lng.value = ''
    $('#gpsStatus').textContent = 'Using city-centre ETA until you set precise coordinates.'
  }
  f.elements.city.onchange = () => {
    if (
      f.elements.address.value === p.address ||
      cities.some((c) => f.elements.address.value === c + ' city centre')
    )
      f.elements.address.value = f.elements.city.value + ' city centre'
    else {
      clearCoords()
      $('#gpsStatus').textContent =
        'Check that your address matches the new city; ETA uses the city centre.'
      return
    }
    clearCoords()
  }
  f.elements.address.oninput = clearCoords
  $('#gps').onclick = () => {
    if (!navigator.geolocation) return toast('Location access is unavailable in this browser.')
    const b = $('#gps')
    b.disabled = true
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (!f.isConnected) return
        f.elements.lat.value = pos.coords.latitude
        f.elements.lng.value = pos.coords.longitude
        $('#gpsStatus').textContent = 'GPS set. Confirm your selected city matches your location.'
        b.disabled = false
      },
      () => {
        if (f.isConnected) {
          $('#gpsStatus').textContent = 'Unable to access GPS. You can enter coordinates manually.'
          b.disabled = false
        }
      },
      { timeout: 10000, maximumAge: 60000 },
    )
  }
  f.onsubmit = async (e) => {
    e.preventDefault()
    const d = new FormData(f),
      v = Object.fromEntries(d),
      button = f.querySelector('button.primary')
    v.allergens = d.getAll('allergens')
    v.budget = Number(v.budget)
    for (const k of ['lat', 'lng']) {
      if (v[k] === '') delete v[k]
      else v[k] = Number(v[k])
    }
    button.disabled = true
    try {
      await saveProfile(v, returnToGroup)
    } catch (e) {
      dialog.querySelector('.error').textContent = e.message
      button.disabled = false
    }
  }
}
function invalidate() {
  document
    .querySelectorAll('#messages .choices,#messages .checkout-card')
    .forEach((n) => n.remove())
}
function scrollEnd(force = false) {
  if (force || messages.scrollHeight - messages.scrollTop - messages.clientHeight < 140)
    messages.scrollTop = messages.scrollHeight
}
function updateTimers() {
  const now = Date.now()
  for (const node of document.querySelectorAll('[data-expires]')) {
    const remaining = Math.max(0, Math.ceil((Date.parse(node.dataset.expires) - now) / 1000))
    if (!Number.isFinite(remaining)) continue
    node.querySelector('.lock-time').textContent = remaining
      ? Math.floor(remaining / 60) + ':' + String(remaining % 60).padStart(2, '0')
      : 'Expired'
    if (!remaining && !node.classList.contains('expired')) {
      node.classList.add('expired')
      node.querySelector('.confirm-order').disabled = true
      node.querySelector('.refresh-preview').hidden = false
      node.querySelector('.lock-caption').textContent =
        'Quote expired. Refresh the order review before confirming.'
    }
  }
  for (const b of document.querySelectorAll('[data-cancel-until]')) {
    const seconds = Math.max(0, Math.ceil((Date.parse(b.dataset.cancelUntil) - now) / 1000))
    b.disabled = !seconds
    b.textContent = seconds ? 'Cancel order · ' + seconds + 's left' : 'Cancellation window closed'
  }
}
setInterval(updateTimers, 1000)
function speak(text) {
  if (!window.speechSynthesis) return toast('Speech playback is unavailable here.')
  speechSynthesis.cancel()
  const utter = new SpeechSynthesisUtterance(text)
  utter.lang = 'en-IN'
  speechSynthesis.speak(utter)
}
function choice(node, label, action, primary = false, cls = '') {
  const b = document.createElement('button')
  b.textContent = label
  b.className = (primary ? 'primary ' : '') + cls
  b.onclick = action
  node.append(b)
  return b
}
function safetyCard(data, entry) {
  const cart = data.cart
  const failed = data.kind === 'unavailable' || !!cart?.restriction_conflicts?.length
  const reviewed = ['preview', 'second'].includes(data.kind)
  const ordered = data.kind === 'ordered'
  const card = document.createElement('div')
  card.className = 'safety-card' + (failed ? ' caution' : '')
  let title = failed
    ? 'Genie safety check · review needed'
    : reviewed
      ? 'Genie safety check · cart validated'
      : ordered
        ? 'Genie safety check · order confirmed'
        : 'Genie safety check'
  let detail
  if (failed) detail = 'No unsafe checkout confirmation was issued. Adjust the request or cart.'
  else if (reviewed && cart) {
    const rules = cart.request_restrictions || {}
    detail =
      [
        labels[
          ['nonveg', 'eggetarian', 'veg', 'jain'].indexOf(rules.diet) >
          ['nonveg', 'eggetarian', 'veg', 'jain'].indexOf(me.profile.diet)
            ? rules.diet
            : me.profile.diet
        ],
        ...new Set([...me.profile.allergens, ...(rules.exclude_allergens || [])]),
      ]
        .filter(Boolean)
        .map((v, i) => (i ? 'No ' + v.replaceAll('_', ' ') : v))
        .join(' · ') +
      ' · ' +
      fmt(cart.total) +
      ' / ' +
      fmt(cart.budget) +
      ' · ' +
      cart.eta_minutes +
      ' min ETA. Menu labels only; cross-contact unknown.'
  } else if (ordered)
    detail = 'Confirmation accepted by the server. Track your simulated order below.'
  else
    detail =
      'Diet, allergen and spending limits are applied by the commerce engine. No order is placed until you confirm.'
  card.innerHTML =
    icon('shield') + '<div><strong>' + escape(title) + '</strong>' + escape(detail) + '</div>'
  const trace = entry.querySelector('.trace')
  if (trace) trace.before(card)
  else entry.prepend(card)
}
function done(data, entry) {
  update(data)
  safetyCard(data, entry)
  const options = document.createElement('div')
  options.className = 'choices'
  if (['preview', 'second'].includes(data.kind)) {
    const second = data.kind === 'second'
    const card = document.createElement('div')
    card.className = 'checkout-card' + (second ? ' second' : '')
    if (data.expires_at && Number.isFinite(Date.parse(data.expires_at)))
      card.dataset.expires = data.expires_at
    card.innerHTML =
      '<div class="row"><h3>' +
      (second ? 'Final confirmation · over ₹2,000' : 'Order review') +
      '</h3><span class="lock-time" aria-label="Quote lock remaining">5:00</span></div><p class="lock-caption">' +
      (second
        ? 'Your first confirmation is recorded. Confirm again only if the total is correct.'
        : 'Price and cart locked for up to five minutes. Any change requires a new review.') +
      '</p><div class="choices"></div>'
    const actions = card.querySelector('.choices')
    choice(
      actions,
      second ? 'Yes, confirm final order' : 'Yes, place order',
      () => chat('Yes', second ? 'Yes, confirm again' : 'Yes, place order'),
      true,
      'confirm-order',
    )
    choice(actions, 'No, keep editing', () => chat('No'))
    const refresh = choice(
      actions,
      'Refresh preview',
      () => chat('Review my cart'),
      false,
      'refresh-preview',
    )
    refresh.hidden = true
    if (!card.dataset.expires) {
      card.querySelector('.confirm-order').disabled = true
      refresh.hidden = false
      card.querySelector('.lock-time').textContent = 'Unavailable'
    }
    entry.append(card)
    if (!drawerMedia.matches) showPanel('cart')
  }
  if (data.kind === 'ordered') {
    choice(options, 'Track order', () => showPanel('orders'), true)
    if (!drawerMedia.matches) showPanel('orders')
  }
  if (
    data.kind === 'clarify' &&
    data.cart?.items?.length &&
    /cart is from|clear it first/i.test(data.text)
  ) {
    choice(
      options,
      'Clear cart to switch restaurant',
      () =>
        confirmAction(
          'Clear cart and request limits?',
          'This removes your current cart and request-specific limits. Your saved diet and allergens remain in place.',
          'Clear cart',
          () => editCart('cart/clear', me.cart),
        ),
      false,
    )
  }
  for (const item of data.options || []) {
    const b = document.createElement('button')
    b.className = 'option-card'
    b.innerHTML =
      '<div class="row"><strong>' +
      escape(item.quantity + ' × ' + item.name) +
      '</strong><b>' +
      fmt(item.price * item.quantity) +
      '</b></div><small>' +
      escape(item.restaurant) +
      '</small><span class="badges">' +
      dietary(item) +
      (item.rating != null
        ? '<span class="badge rating">★ ' + escape(item.rating) + '</span>'
        : '') +
      spice(item.spice_level) +
      '</span><small>' +
      [
        item.eta_minutes != null ? item.eta_minutes + ' min ETA' : null,
        item.prep_minutes != null ? item.prep_minutes + ' min prep' : null,
        item.distance_km != null ? item.distance_km + ' km away' : null,
        item.eta_minutes != null && item.prep_minutes != null
          ? item.eta_minutes - item.prep_minutes + ' min travel'
          : null,
      ]
        .filter(Boolean)
        .map(escape)
        .join(' · ') +
      '</small>' +
      (item.match_count != null
        ? '<small>' +
          escape(item.match_count) +
          ' matches at this venue · from ' +
          fmt(item.min_price) +
          '</small>'
        : '') +
      restaurantDetails({
        rating: item.restaurant_rating,
        price_band: item.price_band,
        open_hours: item.open_hours,
      }) +
      allergensFor(item)
    b.onclick = () => chat('Choose ' + item.id, item.name)
    options.append(b)
  }
  if (options.childNodes.length) entry.append(options)
  updateTimers()
  $('#announcer').textContent = data.text
  if (voice) speak(data.text)
  voice = false
}
async function chat(text, label = text) {
  if (working || cartWorking || !String(text).trim() || !me) return
  working = true
  $('#send').disabled = true
  $('#home').disabled = true
  $('#new-chat').disabled = true
  invalidate()
  if (drawerMedia.matches) showPanel(null)
  document.body.classList.add('chat')
  $('#chat-heading').hidden = false
  messages.setAttribute('aria-busy', 'true')
  const user = document.createElement('div')
  user.className = 'entry mine'
  user.textContent = label
  const entry = document.createElement('div')
  entry.className = 'entry'
  entry.innerHTML =
    '<div class="byline"><img src="/genie.svg" alt="">Genie<button aria-label="Read aloud" class="listen">' +
    icon('sound') +
    '</button></div><details class="trace"><summary>Checking menu and preferences…</summary></details><p></p>'
  const reply = entry.querySelector('p'),
    trace = entry.querySelector('details')
  entry.querySelector('.listen').onclick = () => speak(reply.textContent)
  messages.append(user, entry)
  prompt.value = ''
  prompt.placeholder = 'Ask for a change or another dish…'
  scrollEnd(true)
  let count = 0,
    complete = false
  try {
    const r = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: text,
        allow_external_inference: !!me.assisted_planner && $('#assisted').checked,
      }),
    })
    if (!r.ok) await responseJson(r)
    const reader = r.body.pipeThrough(new TextDecoderStream()).getReader()
    let buf = ''
    for (;;) {
      const { done: ended, value } = await reader.read()
      if (ended) break
      buf += value
      const blocks = buf.split('\n\n')
      buf = blocks.pop()
      for (const block of blocks) {
        const [type, payload] = block.split('\ndata: '),
          data = JSON.parse(payload)
        if (type === 'event: tool') {
          const line = document.createElement('div')
          line.textContent =
            data.name +
            ' · ' +
            (data.code ? data.code + ' · ' : '') +
            data.detail +
            ' · ' +
            data.ms +
            ' ms'
          trace.append(line)
          count++
          trace.querySelector('summary').textContent =
            'MCP details · ' + count + ' tool call' + (count === 1 ? '' : 's')
        }
        if (type === 'event: delta') reply.textContent += data
        if (type === 'event: done') {
          complete = true
          reply.textContent = data.text
          done(data, entry)
        }
        if (type === 'event: error') throw new Error(data.message)
        scrollEnd()
      }
    }
    if (!complete)
      throw new Error('Connection interrupted. Check your cart and orders before trying again.')
  } catch (e) {
    reply.textContent =
      'Could not finish: ' +
      (e.message === 'Failed to fetch' ? 'Connection unavailable.' : e.message) +
      ' Review your cart before sending another request.'
    const actions = document.createElement('div')
    actions.className = 'choices'
    choice(actions, 'Refresh cart and orders', async () => {
      try {
        update(await api('me'))
        showPanel('cart')
        toast('Cart refreshed. Review before continuing.')
      } catch (e) {
        toast(e.message)
      }
    })
    entry.append(actions)
    $('#announcer').textContent = reply.textContent
  } finally {
    if (!count) trace.remove()
    working = false
    $('#send').disabled = false
    $('#home').disabled = false
    $('#new-chat').disabled = false
    messages.setAttribute('aria-busy', 'false')
    scrollEnd()
  }
}
$('#composer').onsubmit = (e) => {
  e.preventDefault()
  chat(prompt.value)
}
prompt.onkeydown = (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault()
    chat(prompt.value)
  }
}
async function resetChat() {
  if (!me || working || cartWorking) return
  working = true
  $('#home').disabled = true
  $('#new-chat').disabled = true
  $('#send').disabled = true
  try {
    const state = await api('chat/reset', {})
    invalidate()
    showPanel(null)
    messages.replaceChildren()
    document.body.classList.remove('chat')
    $('#chat-heading').hidden = true
    prompt.value = ''
    prompt.placeholder = 'Something spicy under ₹300, ready in 30 minutes…'
    update(state)
    suggestions()
    $('#announcer').textContent = 'Started a new conversation. Cart and request restrictions kept.'
  } catch (e) {
    toast(e.message)
  } finally {
    working = false
    $('#home').disabled = false
    $('#new-chat').disabled = false
    $('#send').disabled = false
  }
}
$('#home').onclick = resetChat
$('#new-chat').onclick = resetChat
$('#bag').onclick = () => {
  if (me) showPanel(mode === 'cart' ? null : 'cart')
}
$('#orders').onclick = () => {
  if (me) showPanel(mode === 'orders' ? null : 'orders')
}
$('#shade').onclick = () => showPanel(null)
document.addEventListener('keydown', (e) => {
  if (dialog.open) return
  if (e.key === 'Escape' && mode) {
    showPanel(null)
    return
  }
  if (e.key === 'Tab' && mode && drawerMedia.matches) {
    const controls = Array.from(
      panel.querySelectorAll(
        'button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),[tabindex="0"]',
      ),
    ).filter((el) => !el.hidden && el.getClientRects().length)
    if (!controls.length) return
    if (e.shiftKey && document.activeElement === controls[0]) {
      e.preventDefault()
      controls.at(-1).focus()
    } else if (!e.shiftKey && document.activeElement === controls.at(-1)) {
      e.preventDefault()
      controls[0].focus()
    }
  }
})
$('#account').onclick = () => account()
$('#location').onclick = () => quickPreference('city')
$('#diet').onclick = () => quickPreference('diet')
$('#budget').onclick = () => quickPreference('budget')
$('#prefs').onclick = () => profile()
document.querySelectorAll('[data-example]').forEach(
  (b) =>
    (b.onclick = () => {
      prompt.value = b.dataset.example
      prompt.focus()
    }),
)

$('#mic').onclick = () => {
  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition
  if (!Speech)
    return toast('Voice input is unavailable in this browser. Try Chrome or type your request.')
  const speech = new Speech()
  speech.lang = 'en-IN'
  speech.onstart = () => {
    $('#mic').classList.add('on')
    toast('Listening…')
  }
  speech.onend = () => $('#mic').classList.remove('on')
  speech.onresult = (e) => {
    prompt.value = e.results[0][0].transcript
    voice = true
    prompt.focus()
    toast('Review the words, then send.')
  }
  speech.onerror = () => toast('No voice captured. Check microphone access or type your message.')
  speech.start()
}
async function start() {
  let fresh = false
  try {
    me = await api('me')
  } catch (e) {
    if (e.status !== 401) throw e
    await api('guest', { diet: 'veg', allergens: [], city: 'Pune', budget: 500 })
    me = await api('me')
    fresh = true
  }
  preferences()
  update(me)
  window.addEventListener('hashchange', joinGroup)
  if (location.hash.startsWith('#join=')) await joinGroup()
  else if (fresh) profile(false, true)
  source = new EventSource('/api/events')
  source.addEventListener('state', (e) => {
    try {
      update(JSON.parse(e.data))
    } catch {}
  })
  let disconnected = false
  source.onerror = () => {
    if (!disconnected) {
      disconnected = true
      toast('Live tracking disconnected. Reconnecting…')
    }
  }
  source.onopen = () => {
    if (disconnected) {
      disconnected = false
      toast('Live tracking reconnected')
    }
  }
}
start().catch((e) => toast(e.message))
