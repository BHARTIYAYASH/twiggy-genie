// Bills arrive in whole rupees. Only the split planner works in integer paise.
export function shares(bill, count, groups) {
  const totals = Array(count).fill(0)
  const everyone = totals.map((_, i) => i)
  function divide(amount, selected) {
    const people = selected?.length ? selected : everyone
    const coins = amount * 100
    people.forEach((person, i) => {
      totals[person] += Math.floor(coins / people.length) + Number(i < coins % people.length)
    })
  }
  if (groups) bill.items.forEach((item, i) => divide(item.subtotal, groups[i]))
  else divide(bill.total)
  return totals
}
const sum = (values) => values.reduce((a, b) => a + b, 0)
export function settle(parts, payer, cap) {
  const total = sum(parts)
  return {
    owed: total - parts[payer],
    over: parts.flatMap((p, i) => (cap && p > cap * 100 ? [i] : [])),
    minimum: cap ? Math.ceil(total / (cap * 100)) : null,
  }
}

// Fixed +05:30 keeps calendar date inputs independent of browser timezone and locale.
const day = (time) => new Date(Date.parse(time) + 330 * 60000).toISOString().slice(0, 10)
const active = (o) => !['CANCELLED', 'DELIVERED'].includes(o.status)
const cancelled = (o) => o.status === 'CANCELLED'
const portions = (o) => sum(o.items.map((d) => d.quantity))
export function ledger(orders, f) {
  const q = f.query?.trim().toLowerCase()
  const result = orders.filter(
    (o) =>
      (!q ||
        [o.restaurant, ...o.items.map((d) => d.name)].some((name) => name.toLowerCase().includes(q))) &&
      (!f.city || o.city === f.city) &&
      (!f.venue || o.restaurant === f.venue) &&
      (!f.status || (f.status === 'active' ? active(o) : o.status === f.status)) &&
      (!f.min || o.total >= Number(f.min)) &&
      (!f.max || o.total <= Number(f.max)) &&
      (!f.from || day(o.created_at) >= f.from) &&
      (!f.to || day(o.created_at) <= f.to),
  )
  if (f.sort === 'old') result.reverse()
  if (f.sort === 'high' || f.sort === 'low')
    result.sort((a, b) => (a.total - b.total) * (f.sort === 'high' ? -1 : 1))
  return result
}
function ranked(entries) {
  const map = new Map()
  for (const [key, amount] of entries) map.set(key, (map.get(key) || 0) + amount)
  return [...map].sort((a, b) => b[1] - a[1])
}
export function summary(orders) {
  const paid = orders.filter((o) => !cancelled(o))
  const cost = (rows) => sum(rows.map((o) => o.total))
  const total = cost(paid)
  return {
    total,
    count: paid.length,
    mean: paid.length ? Math.round(total / paid.length) : 0,
    pending: cost(paid.filter(active)),
    cancelled: cost(orders.filter(cancelled)),
    portions: sum(paid.map(portions)),
    venues: ranked(paid.map((o) => [o.restaurant, o.total])),
    dishes: ranked(paid.flatMap((o) => o.items.map((d) => [d.name, d.quantity]))),
  }
}
export function monthly(orders, target, cart, meals, now = new Date().toISOString()) {
  const today = day(now),
    start = today.slice(0, 7) + '-01'
  const [year, month, date] = today.split('-').map(Number)
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const days = last - date + 1
  const prev = new Date(Date.UTC(year, month - 2, 1)).toISOString().slice(0, 10)
  const current = ledger(orders, { from: start, to: today })
  const spent = summary(current).total
  const previous = summary(
    orders.filter((o) => day(o.created_at) >= prev && day(o.created_at) < start),
  ).total
  const left = target - spent,
    after = left - cart
  return {
    spent,
    previous,
    left,
    after,
    days,
    daily: Math.max(0, Math.floor(after / days)),
    perMeal: Math.max(0, Math.floor(after / meals)),
    projected: Math.round((spent * last) / date),
    partial: orders.length >= 30 && day(orders.at(-1).created_at) >= start,
    prevPartial: orders.length >= 30 && day(orders.at(-1).created_at) >= prev,
  }
}
const status = (o) => o.status.toLowerCase().replaceAll('_', ' ')
export function receipt(o) {
  return [
    'Twiggy Genie · Simulated receipt',
    o.restaurant,
    day(o.created_at) + ' IST · ' + status(o),
    ...o.items.map((d) => d.quantity + ' × ' + d.name + '   ₹' + d.subtotal),
    'Bill ₹' + o.total,
    cancelled(o) ? 'Cancelled · ₹0 spent' : '',
  ]
    .filter(Boolean)
    .join('\n')
}
export function statement(rows) {
  return [
    'Date IST,Status,Portions,Bill INR,Spend INR',
    ...rows.map((o) =>
      [
        day(o.created_at),
        /^[A-Z_]+$/.test(o.status) ? o.status : 'UNKNOWN',
        portions(o),
        o.total,
        cancelled(o) ? 0 : o.total,
      ].join(','),
    ),
  ].join('\r\n')
}

function download(name, text) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(
    new Blob([text], { type: name.endsWith('.csv') ? 'text/csv' : 'text/plain' }),
  )
  link.download = 'twiggy-' + name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 5000)
}
export function money({ getMe, toast, icon, escape: e, fmt }) {
  const dialog = document.createElement('dialog')
  dialog.id = 'money'
  dialog.setAttribute('aria-labelledby', 'money-title')
  dialog.innerHTML = `<div class="m-head">
    <div class="m-row"><h2 id="money-title">Spending &amp; split</h2>
    <button id="money-close" aria-label="Close spending" class="icon-btn">${icon('close')}</button></div>
    <div class="m-tabs">${[
      ['history', 'History'],
      ['limits', 'Budget'],
      ['split', 'Split'],
    ]
      .map(([name, label]) => `<button id="money-${name}" data-tab="${name}">${label}</button>`)
      .join('')}</div>
  </div><div id="money-body" class="m-stack"></div>`
  document.body.append(dialog)
  const $ = (id) => dialog.querySelector('#money-' + id)
  const row = (a, b) => `<div class="m-row"><span>${a}</span><strong>${b}</strong></div>`
  const opt = (v, label) => `<option value="${e(v)}">${e(label)}</option>`
  const numeric = (id, label, extra = '') =>
    `<label>${label}<input id="money-${id}" name="${id}" type="number" inputmode="numeric" step="1" min="0" max="10000000" ${extra}></label>`
  const amount = (id) => ($(id).checkValidity() ? Number($(id).value) : 0)
  const empty = (title, detail) =>
    `<div class="m-empty">${icon('wallet')}<h3>${title}</h3><p>${detail}</p></div>`
  const note =
    '<p>Simulated orders · Latest 30 · Dates in IST. Cancelled bills are excluded from spending.</p>'
  let tab, scope, selected, target, groups, revision
  const key = () => scope && 'twiggy.monthly.' + scope
  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text)
      toast('Copied to clipboard')
    } catch {
      toast('Clipboard unavailable. Save the text file instead.')
    }
  }
  function history() {
    const { orders } = getMe()
    if (!orders.length) {
      $('body').innerHTML =
        empty('No orders yet', 'Receipts and spending trends will appear here after your first order.') +
        '<button data-tab="limits" class="primary">Plan a monthly budget</button>'
      return
    }
    const choose = (field, title) =>
      `<label>${title}<select name="${field === 'restaurant' ? 'venue' : field}">${opt('', 'All') + [...new Set(orders.map((o) => o[field]))].map((v) => opt(v, v)).join('')}</select></label>`
    $('body').innerHTML = `<div id="money-total" class="m-hero" aria-live="polite"></div>
      <form id="money-filters" class="m-stack">
      <label class="sr" for="money-search">Search orders</label>
      <input type="search" id="money-search" name="query" placeholder="Find a dish or restaurant">
      <details><summary>Filters &amp; sorting</summary>
      <div class="m-grid">
      <label>From · IST<input name="from" type="date"></label><label>Through · IST<input name="to" type="date"></label>
      ${choose('restaurant', 'Restaurant')}${choose('city', 'City')}
      ${numeric('min', 'Min bill (₹)')}${numeric('max', 'Max bill (₹)')}
      <label>Status<select name="status">${opt('', 'All') + opt('active', 'In progress') + opt('DELIVERED', 'Delivered') + opt('CANCELLED', 'Cancelled')}</select></label>
      <label>Sort by<select name="sort">${opt('', 'Newest') + opt('old', 'Oldest') + opt('high', 'Highest bill') + opt('low', 'Lowest bill')}</select></label>
      </div></details></form>
      <div class="m-row"><h3 id="money-count"></h3><button class="secondary" id="money-reset">Clear filters</button></div>
      <div id="money-list" class="m-stack"></div>${note}`
    $('filters').onsubmit = (ev) => ev.preventDefault()
    $('filters').oninput = results
    $('reset').onclick = () => {
      $('filters').reset()
      results()
      $('search').focus()
    }
    results()
  }
  function results() {
    const f = Object.fromEntries(new FormData($('filters')))
    const rows = ledger(getMe().orders, f)
    const s = summary(rows)
    $('total').innerHTML = `<span>Spend · ${s.count} non-cancelled</span><b>${fmt(s.total)}</b>
    <span>${fmt(s.mean)} average · ${s.portions} portions · ${fmt(s.pending)} in progress</span>`
    $('count').textContent = 'Receipts (' + rows.length + ')'
    if (!rows.length) {
      $('list').innerHTML = empty(
        'No matching orders',
        f.from > f.to && f.to ? 'Check the date range.' : 'Try clearing the filters.',
      )
      return
    }
    const rank = (title, rows, format) =>
      rows.length
        ? `<h4>${title}</h4>${rows
            .slice(0, 5)
            .map(([name, value]) => row(e(name), format(value)))
            .join('')}`
        : ''
    $('list').innerHTML = `<details><summary>Spending breakdown</summary>
    ${row('Cancelled bills', fmt(s.cancelled))}
    ${rank('Top restaurants by spend', s.venues, fmt)}${rank('Most ordered dishes', s.dishes, (n) => '× ' + n)}</details>
    ${rows
      .map(
        (
          o,
          i,
        ) => `<details data-id="${e(o.order_id)}"><summary data-receipt>${row(e(o.restaurant), fmt(o.total))}<small>${day(o.created_at)} · ${e(status(o))}</small></summary>
    ${o.items.map((d) => row(d.quantity + ' × ' + e(d.name), fmt(d.subtotal))).join('')}
    ${row('Spend', fmt(cancelled(o) ? 0 : o.total))}
    <div class="m-actions"><button class="secondary" id="money-copy-${i}">Copy receipt</button>
    <button class="secondary" id="money-download-${i}">Save TXT</button>
    ${cancelled(o) ? '' : `<button class="primary" id="money-resplit-${i}">Split bill</button>`}</div></details>`,
      )
      .join('')}
    <button id="money-csv" class="secondary">Export filtered totals · CSV</button>
    <p>Receipts include food and restaurant names. CSV contains dates, status, quantities and amounts only.</p>`
    $('csv').onclick = () => download('spending.csv', statement(rows))
    rows.forEach((o, i) => {
      $('copy-' + i).onclick = () => copy(receipt(o))
      $('download-' + i).onclick = () => download('receipt.txt', receipt(o))
      if (!cancelled(o)) $('resplit-' + i).onclick = () => show('split', o.order_id)
    })
  }

  function limits() {
    $('body').innerHTML = `<div id="money-plan" aria-live="polite" class="m-stack"></div>
    <form id="money-goal" class="m-stack">
      ${numeric('target', 'Monthly target (₹)', 'required value="' + (target || '') + '" placeholder="e.g. 5000"')}
      <div class="m-actions"><button class="primary" id="money-save">Save target</button>
      <button class="secondary" type="button" id="money-clear">Clear</button></div>
      <p>Personal guide on this device. Your checkout cap stays the same.</p>
    </form>
    ${numeric('meals', 'More orders planned after this cart', 'value="4"')}
    <div id="money-pace" class="m-box" aria-live="polite"></div>${note}`
    $('target').min = 1
    $('meals').min = 1
    $('meals').max = 500
    $('meals').oninput = plan
    $('clear').onclick = () => {
      $('target').value = ''
      save(0)
    }
    $('goal').onsubmit = (ev) => {
      ev.preventDefault()
      save(amount('target'))
    }
    function save(value) {
      target = value
      plan()
      try {
        if (!key()) throw Error()
        if (value) localStorage.setItem(key(), String(value))
        else localStorage.removeItem(key())
        toast(value ? 'Target saved on this device' : 'Target cleared')
      } catch {
        toast('Storage unavailable. This change applies to this view only.')
      }
    }
    plan()
  }
  function plan() {
    const { orders, cart } = getMe()
    const meals = amount('meals')
    const m = monthly(orders, target, cart.total, meals || 1)
    const balance = (n) => fmt(Math.abs(n)) + (n < 0 ? ' over' : ' left')
    $('plan').innerHTML = `<div class="m-hero"><span>This month · ${m.days} days including today</span>
      <b>${fmt(m.spent)}</b>
      ${target ? `<progress value="${Math.min(m.spent, target)}" max="${target}" aria-label="Monthly target used"></progress><span>${balance(m.left)} of ${fmt(target)}</span>` : 'Set a target to plan your next meals.'}</div>
      ${m.prevPartial ? '<p class="m-warning">Only the latest 30 orders are available. ' + (m.partial ? 'This and last month may be incomplete.' : 'Last month may be incomplete.') + '</p>' : ''}
      ${row('Last month', fmt(m.previous))}${row('Month-end at this pace', fmt(m.projected))}`
    $('pace').innerHTML = target
      ? row('After cart of ' + fmt(cart.total), balance(m.after)) +
        row('Daily allowance', fmt(m.daily)) +
        (meals ? row('Per planned order', fmt(m.perMeal)) : '<p>Choose 1 to 500 planned orders.</p>')
      : ''
    $('pace').hidden = !target
    $('meals').parentElement.hidden = !target
  }

  const bill = () =>
    selected ? getMe().orders.find((o) => o.order_id === selected && !cancelled(o)) : getMe().cart
  function split() {
    const b = bill()
    revision = b?.revision
    groups = []
    if (!b?.items.length) {
      $('body').innerHTML =
        empty(
          selected ? 'Bill unavailable' : 'Your cart is empty',
          'Add a dish to split your cart, or choose a receipt from History.',
        ) + '<button class="primary" data-tab="history">View receipts</button>'
      return
    }
    $('body').innerHTML =
      `<div class="m-hero"><span>${selected ? 'Receipt · ' + day(b.created_at) : 'Live cart'} · ${e(b.restaurant)}</span>
      <b>${fmt(b.total)}</b><span>${selected ? 'Split a past order' : 'Cart cap · ' + fmt(b.budget) + ' · ' + fmt(b.budget - b.total) + ' left'}</span></div>
      <div class="m-grid">
      <label>People<select id="money-guests">${Array.from({ length: 11 }, (_, i) => opt(i + 2, i + 2)).join('')}</select></label>
      <label>Divide<select id="money-mode">${opt('equal', 'Equally') + opt('items', 'By dish')}</select></label>
      <label>Who pays first?<select id="money-payer"></select></label>
      ${numeric('cap', 'Cap each (₹)', 'placeholder="Optional"')}</div>
      <div class="m-stack" id="money-assign"></div>
      <div class="m-box" id="money-shares" aria-live="polite"></div>
      <div class="m-actions"><button class="primary" id="money-copy">Copy split</button><button class="secondary" id="money-text">Save TXT</button></div>
      <p>Shares use guest numbers only. Any extra paise go to the lowest selected numbers first. This plan never moves money or places an order.</p>`
    $('guests').onchange = () => {
      groups = []
      assign()
    }
    $('mode').onchange = assign
    $('payer').onchange = calculate
    $('cap').oninput = calculate
    assign()
  }
  const guest = (i) => 'Guest ' + (i + 1)
  function assign() {
    const people = Array.from({ length: Number($('guests').value) }, (_, i) => i)
    const payer = Number($('payer').value)
    $('payer').innerHTML = people.map((i) => opt(i, guest(i))).join('')
    $('payer').value = payer < people.length ? payer : 0
    $('assign').hidden = $('mode').value !== 'items'
    $('assign').innerHTML =
      `<p>Pick who shares each dish. No picks means everyone. Changing the group size clears picks.</p>
      ${bill()
        .items.map(
          (d, i) => `<div class="m-box" role="group" aria-label="${e(d.name)}">
        ${row(d.quantity + ' × ' + e(d.name), fmt(d.subtotal))}
        <div class="m-actions">${people.map((j) => `<button id="money-pick-${i}-${j}" aria-pressed="${!!groups[i]?.includes(j)}">${guest(j)}</button>`).join('')}</div>
      </div>`,
        )
        .join('')}<button class="secondary" id="money-all">Share all dishes with everyone</button>`
    $('all').onclick = () => {
      groups = []
      assign()
      $('all').focus()
    }
    bill().items.forEach((_, i) =>
      people.forEach((j) => {
        const button = $('pick-' + i + '-' + j)
        button.onclick = () => {
          const list = groups[i] || []
          groups[i] = list.includes(j) ? list.filter((v) => v !== j) : [...list, j].sort((a, b) => a - b)
          button.setAttribute('aria-pressed', groups[i].includes(j))
          calculate()
        }
      }),
    )
    calculate()
  }
  function calculate() {
    const b = bill(),
      payer = Number($('payer').value),
      cap = amount('cap')
    const parts = shares(b, Number($('guests').value), $('mode').value === 'items' ? groups : null)
    const { owed, over, minimum } = settle(parts, payer, cap)
    const lines = parts.map((p, i) => guest(i) + ' · ' + fmt(p / 100))
    const collect = guest(payer) + ' collects ' + fmt(owed / 100)
    $('shares').innerHTML =
      parts
        .map((p, i) =>
          row(
            guest(i) +
              (payer === i ? ' · payer' : '') +
              (over.includes(i) ? ' <em class="m-warning">over cap</em>' : ''),
            `<span id="money-share-${i}">${fmt(p / 100)}</span>`,
          ),
        )
        .join('') +
      '<h3>' +
      collect +
      '</h3>' +
      (minimum
        ? '<p>At least ' + minimum + ' needed for an equal split at ' + fmt(cap) + ' each.</p>'
        : '') +
      (!$('cap').checkValidity() ? '<p>Use a whole number from 0 to 10,000,000.</p>' : '')
    const text = [
      'Twiggy Genie · ' + (selected ? 'Past bill' : 'Cart plan') + ' · ' + fmt(b.total),
      ...lines,
      collect,
    ].join('\n')
    $('copy').onclick = () => copy(text)
    $('text').onclick = () => download('split.txt', text)
  }
  function show(next, id) {
    tab = next
    selected = id
    dialog
      .querySelectorAll('.m-tabs button')
      .forEach((btn) => btn.setAttribute('aria-pressed', btn.dataset.tab === tab))
    if (tab === 'limits') limits()
    else if (tab === 'split') split()
    else history()
    dialog.scrollTop = 0
    if (dialog.open) $(tab).focus({ preventScroll: true })
  }
  dialog.onclick = (ev) => {
    const button = ev.target.closest('[data-tab]')
    if (button) show(button.dataset.tab)
  }
  $('close').onclick = () => dialog.close()
  dialog.onclose = () => {
    if (!dialog.open) $('body').replaceChildren()
  }
  function open(next = 'history') {
    scope = getMe().storage_scope
    target = 0
    try {
      const saved = Number(key() && localStorage.getItem(key()))
      if (Number.isInteger(saved) && saved > 0 && saved <= 10000000) target = saved
    } catch {}
    show(next)
    dialog.showModal()
    $(next).focus()
  }
  open.refresh = () => {
    if (!dialog.open) return
    if (scope !== getMe().storage_scope) {
      dialog.close()
      return
    }
    if (tab === 'limits') plan()
    else if (tab === 'history') {
      if (!$('filters')) history()
      else {
        const opened = [...$('list').querySelectorAll('details[open]')].map((el) => el.dataset.id || '')
        results()
        $('list')
          .querySelectorAll('details')
          .forEach((el) => (el.open = opened.includes(el.dataset.id || '')))
      }
    } else if (bill()?.revision !== revision) {
      split()
      toast('Bill changed. Review shares again.')
    }
  }
  return open
}
