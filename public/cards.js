import { icon } from './icons.js'
export const escape = (value) =>
  String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
export const labels = {
  veg: 'Veg',
  egg: 'Egg',
  eggetarian: 'Eggetarian',
  jain: 'Jain',
  nonveg: 'Non-veg',
}
export const fmt = (amount) => '₹' + amount.toLocaleString('en-IN')
export const readable = (s) => s[0].toUpperCase() + s.slice(1).replaceAll('_', ' ').toLowerCase()
export const mark = (diet) =>
  '<span class="mark-diet ' +
  diet +
  '" role="img" aria-label="' +
  labels[diet] +
  '" title="' +
  labels[diet] +
  '"></span>'
export function heat(n) {
  const label = 'Spice ' + n + ' of 5'
  return (
    '<span class="heat" aria-label="' +
    label +
    '" title="' +
    label +
    '" role="img">' +
    Array.from({ length: 5 }, (_, i) => '<i class="' + (i < n ? 'hot' : '') + '"></i>').join('') +
    '</span>'
  )
}
export function details(d) {
  return (
    '<div class="metadata"><span>' +
    labels[d.veg_type] +
    '</span>' +
    (d.jain_friendly ? '<span class="jain">Jain</span>' : '') +
    heat(d.spice_level) +
    (d.allergens.length
      ? '<span class="contains">Contains ' +
        d.allergens.map((a) => escape(readable(a))).join(', ') +
        '</span>'
      : '<span class="jain">No listed allergens</span>') +
    '</div>'
  )
}
export function venueLine(r, eta, prep) {
  return (
    '<p>' +
    (r.is_open ? 'Open ' : 'Closed · ') +
    escape(r.open_hours) +
    ' · ' +
    r.distance_km +
    ' km<br>' +
    prep +
    'm prep + ' +
    Math.max(0, eta - prep) +
    'm ride · ' +
    eta +
    ' min</p>'
  )
}
export function safety(data, profile) {
  const box = document.createElement('div'),
    c = data.cart
  box.className = 'safety'
  const parts = [
    labels[profile.diet] + ' profile',
    ...(c.request_diet && c.request_diet !== profile.diet
      ? [labels[c.request_diet] + ' requested']
      : []),
    ...new Set(
      [...profile.allergens, ...(c.request_allergens || [])].map((a) => 'Excludes ' + readable(a)),
    ),
  ]
  if (c.items.length) parts.push(fmt(c.total) + ' of ' + fmt(c.budget), c.eta_minutes + ' min ETA')
  else parts.push(fmt(c.budget) + ' cap')
  box.innerHTML =
    '<b>' +
    icon('shield') +
    'Genie Safety Check</b>' +
    parts.map((p) => '<span>' + escape(p) + '</span>').join('')
  return box
}
function action(container, label, onClick, primary = false) {
  const b = document.createElement('button')
  b.className = primary ? 'primary' : 'secondary'
  b.textContent = label
  b.onclick = onClick
  container.append(b)
}
export function clock(until) {
  const seconds = Math.ceil((Date.parse(until) - Date.now()) / 1000)
  return seconds > 0 ? Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0') : ''
}
export function refreshQuote(messages, chat) {
  const q = messages.querySelector('.quote:not(.stale):not(.expired)')
  if (!q) return
  const time = clock(q.dataset.until)
  q.querySelector('time').textContent = time ? 'Quote lock ' + time : 'Quote expired'
  if (!time) {
    q.classList.add('expired')
    const buttons = q.querySelector('.choices')
    buttons.replaceChildren()
    action(buttons, 'Refresh preview', () => chat('Review cart'), true)
  }
}
export function renderChat(data, entry, chat, showPanel) {
  const { kind, cart: c } = data
  entry.classList.add(['second', 'unavailable'].includes(kind) ? 'caution' : 'delighted')
  entry
    .querySelector('.avatar')
    .insertAdjacentHTML('beforeend', icon(entry.classList.contains('caution') ? 'shield' : 'check'))
  if (data.options?.length) {
    const list = document.createElement('section')
    list.className = 'options'
    list.innerHTML =
      '<p>Showing ' +
      data.options.length +
      ' of ' +
      data.match_count +
      ' matches · from ' +
      fmt(data.min_price) +
      '</p>'
    for (const { dish: d, quantity, restaurant: r } of data.options) {
      const option = document.createElement('div')
      option.className = 'option'
      option.innerHTML =
        '<strong>' +
        mark(d.veg_type) +
        quantity +
        ' × ' +
        escape(d.name) +
        '</strong><p>' +
        escape(r.name) +
        ' · ' +
        '₹'.repeat(r.price_band) +
        '</p><span class="star">★ ' +
        d.rating +
        '</span>' +
        venueLine(r, d.eta_minutes, d.prep_minutes) +
        details(d) +
        '<div class="between"><b>' +
        fmt(d.price * quantity) +
        '</b></div>'
      action(option.lastElementChild, 'Select', () => chat('Choose ' + d.id, d.name))
      list.append(option)
    }
    entry.append(list)
  }
  if (['preview', 'second'].includes(kind)) {
    const q = document.createElement('section'),
      second = kind === 'second'
    q.className = 'quote' + (second ? ' high' : '')
    q.dataset.until = data.expires_at
    q.innerHTML =
      '<div class="between"><strong>' +
      (second ? 'Confirm high-value order' : 'Order preview') +
      '</strong><span class="timer">' +
      icon('lock') +
      '<time></time></span></div><p>' +
      escape(c.restaurant) +
      ' · ' +
      escape(c.address) +
      '</p>' +
      c.items
        .map(
          (d) =>
            '<div class="between"><strong>' +
            mark(d.veg_type) +
            d.quantity +
            ' × ' +
            escape(d.name) +
            '</strong><b>' +
            fmt(d.subtotal) +
            '</b></div>' +
            details(d),
        )
        .join('') +
      '<div class="between total"><strong>Total</strong><strong>' +
      fmt(c.total) +
      '</strong></div>' +
      (c.requires_double_confirmation
        ? '<div class="warning">' +
          (second
            ? 'Second confirmation required. Check the full total before placing.'
            : 'This total is above ₹2,000. Two confirmations are required.') +
          '</div>'
        : '') +
      '<div class="choices"></div>'
    const label = second
      ? 'Confirm ' + fmt(c.total) + ' order'
      : c.requires_double_confirmation
        ? 'Yes, continue'
        : 'Yes, place order'
    action(q.lastElementChild, label, () => chat('Yes', label), true)
    action(q.lastElementChild, 'Keep editing', () => chat('No', 'Keep editing'))
    entry.append(q)
  }
  const choices = document.createElement('div')
  choices.className = 'choices'
  if (kind === 'ordered' || kind === 'tracking') {
    choices.dataset.placed = ''
    action(choices, 'Track order', () => showPanel('orders'), true)
  }
  for (const s of data.suggestions || []) action(choices, s.label, () => chat(s.message, s.label))
  if (choices.childElementCount) entry.append(choices)
}
