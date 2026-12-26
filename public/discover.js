import { details, labels, readable } from './cards.js'

export function matches(dishes, f = {}) {
  const words = (f.q || '').toLowerCase().trim().split(/\s+/)
  const ranks = {
    price: (d) => d.price,
    rating: (d) => -d.rating,
    eta: (d) => d.eta_minutes,
    near: (d) => d.venue.distance_km,
    kitchen: (d) => -d.venue.rating,
  }
  const rank = ranks[f.sort] || ranks.rating
  return dishes
    .filter((d) => {
      const v = d.venue
      const hay = [d.name, d.id, v.name, v.id, v.cuisine].join(' ').toLowerCase()
      return (
        words.every((w) => hay.includes(w)) &&
        (!f.cuisine || v.cuisine === f.cuisine) &&
        (!f.venue || v.id === f.venue) &&
        (!f.diet ||
          (f.diet === 'jain' ? d.jain_friendly && d.veg_type === 'veg' : d.veg_type === f.diet)) &&
        !f.avoid?.some((a) => d.allergens.includes(a) || (a === 'fish' && /fish/i.test(d.name))) &&
        d.price <= (f.maxPrice ?? Infinity) &&
        d.rating >= (f.rating || 0) &&
        d.spice_level >= (f.minSpice || 0) &&
        d.spice_level <= (f.spice ?? 5) &&
        v.distance_km <= (f.distance ?? Infinity) &&
        d.eta_minutes <= (f.eta ?? Infinity)
      )
    })
    .sort(
      (a, b) =>
        rank(a) - rank(b) ||
        b.rating - a.rating ||
        a.price - b.price ||
        a.eta_minutes - b.eta_minutes,
    )
}

export function planBill(cart, lines, limit = cart.budget) {
  const cap = Math.min(cart.budget, limit)
  const venue = cart.venue || lines[0]?.dish.venue
  let total = cart.total,
    eta = cart.eta_minutes,
    problem = ''
  const counts = new Map(cart.items.map((d) => [d.id, d.quantity]))
  for (const { dish, quantity } of lines) {
    if (dish.venue.id !== venue.id) problem = 'Choose one restaurant per order.'
    const count = (counts.get(dish.id) || 0) + quantity
    if (!Number.isInteger(quantity) || quantity < 1 || count > 50) problem = 'Limit of 50 per dish.'
    counts.set(dish.id, count)
    total += quantity * dish.price
    eta = Math.max(eta, dish.eta_minutes)
  }
  if (lines.length > 25) problem = 'Plan up to 25 different dishes.'
  if (!Number.isInteger(cap) || cap < 1 || total > cap)
    problem = 'Over budget. Reduce your plan or check the limit.'
  return { total, left: cap - total, eta, problem, venue, cap }
}

// Cheapest distinct dishes per venue. A greedy prefix minimizes each venue total.
export function suggest(dishes, count, cart, limit) {
  const choices = Map.groupBy(
    dishes.filter((d) => !cart.items.some((i) => i.id === d.id && i.quantity >= 50)),
    (d) => d.venue.id,
  )
  let best = [],
    price = Infinity
  for (const list of choices.values()) {
    if (list.length < count) continue
    const lines = list
      .sort((a, b) => a.price - b.price)
      .slice(0, count)
      .map((dish) => ({ dish, quantity: 1 }))
    const bill = planBill(cart, lines, limit)
    if (!bill.problem && bill.total < price) {
      best = lines
      price = bill.total
    }
  }
  return best
}

export function splitBill(total, count) {
  return Array.from(
    { length: count },
    (_, i) => Math.floor(total / count) + Number(i < total % count),
  )
}

function photo(d) {
  const tile = /biryani/i.test(d.name)
    ? 1
    : /dosa/i.test(d.name)
      ? 2
      : /noodles/i.test(d.name)
        ? 3
        : /paneer/i.test(d.name)
          ? 0
          : ({ 'Street Food': 4, Desserts: 5, Healthy: 6, Seafood: 7 }[d.venue.cuisine] ?? 8)
  return '/dish-' + tile + (tile === 6 ? '.svg' : '.webp')
}

export function discover({ getMe, api, toast, icon, escape, fmt, add }) {
  const dialog = document.createElement('dialog')
  dialog.id = 'discover'
  dialog.setAttribute('aria-labelledby', 'mealTitle')
  document.body.append(dialog)
  const $ = (s) => dialog.querySelector(s)
  let generation = 0,
    busy = false,
    timer
  dialog.oncancel = (e) => {
    if (busy) e.preventDefault()
  }
  dialog.onclose = () => {
    clearInterval(timer)
    generation++
    dialog.onclick = dialog.oninput = null
    dialog.querySelector('.meal-shell')?.remove()
  }
  return async function open() {
    if (dialog.open || busy) return
    const run = ++generation
    const { cart, profile, session_tag } = getMe()
    const stale = () =>
      getMe()?.session_tag !== session_tag || getMe()?.cart.revision !== cart.revision
    const shell = document.createElement('div')
    shell.className = 'meal-shell'
    dialog.append(shell)
    const title =
      '<div class="meal-head"><h2 id="mealTitle">Explore <em>meals</em></h2><button class="icon-btn" aria-label="Close Explore meals" data-close>' +
      icon('close') +
      '</button></div>'
    const fail = (message) => {
      shell.innerHTML =
        title +
        '<p role="alert">' +
        escape(message) +
        ' Close and reopen Explore meals to try again.</p>'
      $('[data-close]').focus()
    }
    shell.innerHTML = title + '<p role="status">Looking up open kitchens…</p>'
    dialog.onclick = (e) => {
      if (e.target.closest('[data-close]')) dialog.close()
    }
    dialog.showModal()
    try {
      const result = await api('discover')
      if (!dialog.open || run !== generation) return
      if (stale() || result.revision !== cart.revision || result.session_tag !== session_tag)
        return fail('Your account or cart changed. Refresh the page.')
      const venues = result.restaurants.filter(
        (v) => v.is_open && v.city === profile.city && (!cart.venue || v.id === cart.venue.id),
      )
      const all = venues.flatMap((venue) => venue.dishes.map((d) => ({ ...d, venue })))
      const options = (items) =>
        items
          .map((x) => '<option value="' + escape(x[0]) + '">' + escape(x[1]) + '</option>')
          .join('')
      const select = (key, label, values) =>
        '<label>' +
        label +
        '<select name="' +
        key +
        '"><option value="">Any</option>' +
        options(values.map((v) => (Array.isArray(v) ? v : [v, v]))) +
        '</select></label>'
      const exclusions = [...new Set([...profile.allergens, ...cart.request_allergens])]
      const diets = [...new Set([profile.diet, cart.request_diet].filter(Boolean))]
      shell.innerHTML =
        title +
        `
 <div class="meal-tabs">
 <button id="mealBrowse">Browse</button><button id="mealCompare"></button><button id="mealPlan"></button>
 </div>
 <div class="meal-scroll">
 <div class="meal-rules">${icon('shield')}<span>${escape(profile.city)} · ${diets.map((x) => labels[x]).join(' + ')}${exclusions.length ? ' · Excludes ' + escape(exclusions.map(readable).join(', ')) : ''}${cart.venue ? ' · ' + escape(cart.venue.name) : ''} · ${fmt(cart.budget)} cap</span></div>
 <form class="meal-tools">
 <div class="meal-row"><input aria-label="Search dishes or kitchens" type="search" name="q" id="mealSearch" maxlength="100" placeholder="Search dishes or kitchens"><button type="button" id="mealFilters" class="secondary" aria-expanded="false" aria-controls="mealChoices">${icon('sliders')} Filters</button></div>
 <div id="mealChoices" hidden>
 ${select('cuisine', 'Cuisine', [...new Set(venues.map((v) => v.cuisine))].sort())}
 ${select(
   'venue',
   'Restaurant',
   venues.map((v) => [v.id, v.name]),
 )}
 ${select(
   'diet',
   'Diet',
   Object.entries(labels).filter(([x]) => x !== 'eggetarian'),
 )}
 ${select('rating', 'Dish stars ≥', [3.5, 4, 4.5, 4.8])}
 ${select('minSpice', 'Spice from', [1, 2, 3, 4, 5])}
 ${select('spice', 'Spice up to', [0, 1, 2, 3, 4, 5])}
 ${select('eta', 'ETA up to (min)', [15, 20, 25, 30, 40, 60])}
 ${select('distance', 'Within (km)', [1, 2, 3, 5, 10])}
 <label>Dish up to (₹)<input type="number" name="maxPrice" min="1" placeholder="Any"></label>
 <label>Set cart cap (₹)<input type="number" id="mealBudget" name="limit" min="1" max="${cart.budget}" placeholder="${cart.budget}"></label>
 <div class="meal-wide">A lower cap stays with your cart when you add the plan.</div>
 <div class="meal-wide">Hide listed allergens while browsing. Check with the kitchen about traces.</div>
 <div class="meal-wide">${['dairy', 'peanut', 'tree_nut', 'egg', 'soy', 'gluten', 'fish', 'shellfish'].map((a) => '<button type="button" data-avoid="' + a + '" aria-pressed="false">' + readable(a) + '</button>').join('')}</div>
 </div>
 <div class="meal-row"><select name="sort" aria-label="Sort results">${options([
   ['rating', 'Top rated'],
   ['price', 'Lowest price'],
   ['eta', 'Fastest'],
   ['near', 'Nearest'],
   ['kitchen', 'Top kitchens'],
 ])}</select>
 <button type="button" id="mealReset">Reset</button><button type="button" id="mealRandom" aria-label="Surprise me" title="Surprise me">${icon('shuffle')}</button></div>
 </form>
 <div id="mealStatus" role="status"></div>
 <div id="mealResults"></div>
 </div>
 <div id="mealFoot"></div>`
      const form = $('form')
      form.onsubmit = (e) => e.preventDefault()
      let mode = 'Browse',
        pins = [],
        lines = [],
        avoid = [],
        people = 2,
        shown = 12,
        found = [],
        bill,
        limit,
        highlight
      const view = $('#mealResults')
      const scroll = $('.meal-scroll')
      const get = (id) => all.find((d) => d.id === id)
      const step = (d, n) =>
        '<div class="meal-step"><button aria-label="Remove one ' +
        escape(d.name) +
        '" data-minus="' +
        escape(d.id) +
        '">' +
        icon('minus') +
        '</button><b>' +
        n +
        '</b><button aria-label="Add one ' +
        escape(d.name) +
        '" data-pick="' +
        escape(d.id) +
        '" ' +
        (allowed(d) ? '' : 'disabled') +
        '>' +
        icon('plus') +
        '</button></div>'
      function allowed(d) {
        const next = planBill(cart, [...lines, { dish: d, quantity: 1 }], limit)
        return !next.problem && (lines.length < 25 || lines.some((l) => l.dish === d))
      }
      function card(d) {
        const v = d.venue
        const pinned = pins.includes(d)
        const n = lines.find((l) => l.dish === d)?.quantity || 0
        const key = escape(d.id)
        const diff = (field, unit) => {
          const delta = d[field] - Math.min(...pins.map((x) => x[field]))
          return delta
            ? '+' + (unit ? delta + unit : fmt(delta))
            : unit
              ? 'Fastest'
              : 'Lowest price'
        }
        return `<article class="meal-card">
 <div class="meal-photo"><img alt="" src="${photo(d)}" loading="lazy"><strong>★ ${d.rating}</strong></div>
 <div class="meal-body">
 <small>${escape(v.cuisine)} · ${d.eta_minutes} min</small>
 <h3>${escape(d.name)}</h3><p>${escape(v.name)}</p>
 ${details(d)}
 ${mode === 'Compare' ? '<b>' + diff('price') + ' · ' + diff('eta_minutes', ' min') + '</b>' : ''}
 <details><summary>Kitchen details</summary>
 <p>★ ${v.rating} · ${v.distance_km} km · ${escape(v.open_hours)}</p>
 <p>${d.prep_minutes} min prep + ${d.eta_minutes - d.prep_minutes} min ride · Spice ${d.spice_level}/5 · ${key}</p>
 <button data-menu="${escape(v.id)}">View menu ${icon('arrow')}</button></details>
 <div class="meal-row"><strong>${fmt(d.price)}</strong>
 ${n ? step(d, n) : '<button class="primary" data-pick="' + key + '" ' + (allowed(d) ? '' : 'disabled') + '>+ Plan</button>'}
 </div>
 <button class="meal-pin" aria-pressed="${pinned}" data-pin="${key}">${pinned ? '✓ Comparing' : 'Compare'}</button>
 </div></article>`
      }
      function plan() {
        const shares = splitBill(bill.total, people)
        return `<div class="meal-draft">
 <h3>${bill.venue ? escape(bill.venue.name) : 'Build a meal'}</h3>
 <label>Diners <select id="mealPeople">${options(Array.from({ length: 12 }, (_, i) => [i + 1, i + 1]))}</select></label>
 ${cart.items.map((d) => '<p>In cart · ' + d.quantity + ' × ' + escape(d.name) + ' · ' + fmt(d.subtotal) + '</p>').join('')}
 ${lines.map(({ dish: d, quantity: n }) => '<div class="meal-item"><b>' + escape(d.name) + ' · ' + fmt(n * d.price) + '</b>' + details(d) + step(d, n) + '</div>').join('')}
 ${lines.length ? '<div class="meal-row"><strong>ETA ' + bill.eta + ' min</strong><button id="mealClear">Discard draft</button></div>' : '<p>Choose individual dishes or find the cheapest mix of distinct dishes for your group using your current filters.</p><button class="secondary" id="mealSuggest">Find a mix for ' + people + '</button>'}
 ${bill.total ? '<p>Split the full cart · ' + [...new Set(shares)].map((n) => shares.filter((x) => x === n).length + ' × ' + fmt(n)).join(' + ') + '</p>' : ''}
 ${bill.total > 2000 ? '<p>Two confirmations required at checkout.</p>' : ''}
 <p>Adding a plan only updates your cart. Review it separately to place an order.</p></div>`
      }

      function render() {
        const f = Object.fromEntries([...new FormData(form)].filter(([, v]) => v !== ''))
        limit = form.elements.limit.validity.valid ? Number(f.limit ?? cart.budget) : 0
        bill = planBill(cart, lines, limit)
        found = matches(all, {
          ...f,
          avoid,
          maxPrice: Math.min(limit - cart.total, f.maxPrice ?? Infinity),
        })
        if (!form.elements.maxPrice.validity.valid) found = []
        form.hidden = mode !== 'Browse'
        $('#mealCompare').textContent = 'Compare · ' + pins.length
        $('#mealPlan').textContent = 'Plan · ' + lines.reduce((n, l) => n + l.quantity, 0)
        for (const tab of ['Browse', 'Compare', 'Plan'])
          $('#meal' + tab).setAttribute('aria-pressed', tab === mode)
        const list = mode === 'Compare' ? pins : highlight ? [highlight] : found.slice(0, shown)
        $('#mealStatus').textContent =
          mode === 'Compare'
            ? pins.length
              ? 'Compared with the lowest price and fastest ETA'
              : 'Choose Compare on up to three dishes.'
            : mode === 'Plan'
              ? 'Meal plan'
              : !found.length
                ? 'No matching dishes'
                : highlight
                  ? 'A pick from your matches'
                  : found.length +
                    ' dishes · ' +
                    new Set(found.map((d) => d.venue.id)).size +
                    ' kitchens'
        view.innerHTML =
          mode === 'Plan'
            ? plan()
            : list.length
              ? '<div class="meal-grid">' +
                list.map(card).join('') +
                '</div>' +
                (mode === 'Browse' && (highlight || found.length > shown)
                  ? '<button class="secondary" id="mealMore">' +
                    (highlight ? 'Back to results' : 'Show more dishes') +
                    '</button>'
                  : '')
              : '<p>' +
                (mode === 'Compare'
                  ? 'Browse to start your shortlist.'
                  : all.length
                    ? 'Check your filters or remaining budget.'
                    : 'Check your cart, city and food preferences for available menus.') +
                '</p>'
        if (mode === 'Plan') $('#mealPeople').value = people
        const warning = !limit
          ? 'Enter a whole cart cap from ₹1 to ' + fmt(cart.budget)
          : bill.problem
        $('#mealFoot').innerHTML =
          '<div><strong>' +
          fmt(bill.total) +
          ' / ' +
          fmt(bill.cap) +
          '</strong><p>' +
          escape(
            warning || fmt(bill.left) + ' left' + (bill.venue ? ' · ' + bill.venue.name : ''),
          ) +
          '</p></div>' +
          (mode === 'Plan'
            ? '<button id="mealAdd" class="primary" ' +
              (!lines.length || warning ? 'disabled' : '') +
              '>Add to cart</button>'
            : '<button id="mealReview" class="primary">View plan</button>')
      }
      function reset() {
        const old = form.elements.limit.value
        form.reset()
        form.elements.limit.value = old
        avoid = []
        for (const button of form.querySelectorAll('[data-avoid]'))
          button.setAttribute('aria-pressed', 'false')
      }
      function switchMode(tab) {
        mode = tab
        scroll.scrollTop = 0
        highlight = null
      }
      dialog.oninput = (e) => {
        if (busy) return
        if (e.target.id === 'mealPeople') people = Number(e.target.value)
        highlight = null
        shown = 12
        render()
        if (e.target.id === 'mealPeople') $('#mealPeople').focus()
      }
      dialog.onclick = async (e) => {
        const b = e.target.closest('button')
        if (!b || busy) return
        const { id, dataset: a } = b
        if (a.close !== undefined) return dialog.close()
        if (stale()) return fail('Your cart changed.')
        if (id === 'mealFilters') {
          const box = $('#mealChoices')
          box.hidden = !box.hidden
          b.setAttribute('aria-expanded', !box.hidden)
          return
        }
        const original = scroll.scrollTop
        let restore = false
        if (id === 'mealReset') {
          reset()
          form.elements.limit.value = ''
          shown = 12
          highlight = null
        }
        if (a.avoid) {
          if (avoid.includes(a.avoid)) avoid = avoid.filter((x) => x !== a.avoid)
          else avoid.push(a.avoid)
          b.setAttribute('aria-pressed', avoid.includes(a.avoid))
          highlight = null
        }
        if (id === 'mealBrowse' || a.menu) {
          switchMode('Browse')
          if (a.menu) {
            form.elements.q.value = ''
            form.elements.venue.value = a.menu
            form.elements.cuisine.value = ''
            $('#mealChoices').hidden = false
            $('#mealFilters').setAttribute('aria-expanded', 'true')
          }
        }
        if (id === 'mealCompare') switchMode('Compare')
        if (id === 'mealReview' || id === 'mealPlan') switchMode('Plan')
        if (id === 'mealMore') {
          if (!highlight) shown += 12
          highlight = null
          restore = true
        }
        if (id === 'mealRandom') highlight = found[Math.floor(Math.random() * found.length)]
        if (a.pin) {
          const dish = get(a.pin)
          if (pins.includes(dish)) pins = pins.filter((x) => x !== dish)
          else if (pins.length < 3) pins.push(dish)
          else return toast('Remove a comparison before choosing another.')
          restore = true
        }
        if (a.pick || a.minus) {
          const dish = get(a.pick || a.minus)
          const line = lines.find((l) => l.dish === dish)
          if (a.pick && !allowed(dish)) return
          if (line) line.quantity += a.pick ? 1 : -1
          else if (a.pick) lines.push({ dish, quantity: 1 })
          lines = lines.filter((l) => l.quantity > 0)
          restore = true
        }
        if (id === 'mealClear') lines = []
        if (id === 'mealSuggest') {
          lines = suggest(found, people, cart, limit)
          if (!lines.length)
            return toast('No matching mix. Try fewer diners or review your filters.')
        }
        if (id === 'mealAdd' && lines.length && !bill.problem) {
          busy = true
          shell.inert = true
          try {
            const ok = await add({
              operation: 'bundle',
              lines: lines.map(({ dish, quantity }) => ({ dish_id: dish.id, quantity })),
              expected_revision: cart.revision,
              ...(limit < cart.budget ? { max_total: limit } : {}),
            })
            if (ok) dialog.close()
            else fail('Check your cart before trying again.')
          } catch {
            fail('Could not confirm the change. Check your cart.')
          } finally {
            busy = false
            shell.inert = false
          }
          return
        }
        render()
        if (restore) scroll.scrollTop = original
        if (!b.isConnected) {
          const replacement = [...view.querySelectorAll('button')].find(
            (el) =>
              !el.disabled &&
              ((a.pin && el.dataset.pin === a.pin) ||
                (a.pick && el.dataset.pick === a.pick) ||
                (a.minus && el.dataset.minus === a.minus)),
          )
          ;(replacement || $('#meal' + mode)).focus({ preventScroll: true })
        }
      }
      timer = setInterval(() => {
        if (!busy && stale()) {
          clearInterval(timer)
          fail('Your cart changed.')
        }
      }, 500)
      render()
    } catch {
      fail('Could not load menus.')
    }
  }
}
