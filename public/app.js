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
  timer,
  voice = false
const fmt = (amount) => '₹' + amount.toLocaleString('en-IN')
function toast(text) {
  const n = $('#notice')
  n.textContent = text
  n.hidden = false
  clearTimeout(timer)
  timer = setTimeout(() => (n.hidden = true), 3800)
}
async function api(route, body) {
  const r = await fetch(
    '/api/' + route,
    body
      ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
      : {},
  )
  const data = await r.json()
  if (!r.ok) throw Object.assign(new Error(data.message || 'Please try again.'), { status: r.status })
  return data
}
let offset = 0
function suggestions() {
  $('#suggestions').replaceChildren()
  const available = me.ideas.slice()
  if (me.orders.length && me.orders[0].status !== 'CANCELLED' && me.orders[0].items.length === 1)
    available.unshift([8, 'My usual', 'Repeat last meal', 'my usual'])
  $('#ideas').hidden = !available.length
  $('#shuffle').hidden = available.length <= 4
  for (let j = 0; j < Math.min(4, available.length); j++) {
    const [photo, title, sub, request] = available[(j + offset) % available.length]
    const b = document.createElement('button')
    b.className = 'idea'
    b.innerHTML =
      '<span class="photo f' +
      photo +
      '"></span><i>' +
      icon('arrow') +
      '</i><strong>' +
      title +
      '</strong><small>' +
      sub +
      '</small>'
    b.onclick = () => chat(request)
    $('#suggestions').append(b)
  }
}
$('#shuffle').onclick = () => {
  offset += 3
  suggestions()
}
function preferences() {
  const p = me.profile
  $('#assisted-option').hidden = !me.assisted_planner
  if (!me.assisted_planner) $('#assisted').checked = false
  $('#city').textContent = p.city
  $('#budget span').textContent = fmt(p.budget)
  $('#diet span:last-child').textContent = labels[p.diet]
  $('#diet .veg').hidden = !['veg', 'jain'].includes(p.diet)
  $('#prefs span').textContent = p.allergens.length ? p.allergens.length + ' excluded' : 'Preferences'
  $('#account').innerHTML = me.email ? escape(me.email[0].toUpperCase()) : icon('user')
  suggestions()
}
const closeButton =
  '<button type="button" class="close" aria-label="Close">' + icon('close') + '</button>'
function showPanel(name) {
  mode = name
  panel.hidden = !name
  $('#shade').hidden = !name
  if (name) drawPanel()
}
const readable = (s) =>
  s
    .toLowerCase()
    .replaceAll('_', ' ')
    .replace(/^./, (v) => v.toUpperCase())
function drawPanel() {
  const { cart, orders } = me
  const isCart = mode === 'cart'
  panel.innerHTML =
    '<div class="section-head"><h2>' +
    (isCart ? 'Your cart' : 'Your orders') +
    '</h2>' +
    closeButton +
    '</div>'
  panel.querySelector('.close').onclick = () => showPanel(null)
  if (isCart) {
    if (!cart.items.length) {
      panel.insertAdjacentHTML(
        'beforeend',
        '<p>Your cart is empty. Ask Genie to find a meal or try a suggestion.</p>',
      )
      if (cart.request_restrictions || cart.budget < me.profile.budget) {
        const constraints = cart.request_restrictions || { exclude_allergens: [] }
        const note = document.createElement('p')
        note.textContent = 'Current request limits: ' + [
          constraints.diet && labels[constraints.diet],
          ...constraints.exclude_allergens.map((a) => 'No ' + a.replaceAll('_', ' ')),
          'Budget ' + fmt(cart.budget),
        ].filter(Boolean).join(' · ')
        const clear = document.createElement('button')
        clear.className = 'secondary wide'
        clear.textContent = 'Clear request limits'
        clear.onclick = () => chat('Clear cart')
        panel.append(note, clear)
      }
      return
    }
    const lines = cart.items
      .map(
        (i) =>
          '<div class="line"><strong>' +
          escape(i.name) +
          '</strong><b>' +
          fmt(i.subtotal) +
          '</b><span class="meta">Spice ' +
          i.spice_level +
          '/5 · ' +
          fmt(i.price) +
          ' each<br>' +
          escape(
            i.allergens.length
              ? 'Contains ' + i.allergens.join(', ').replaceAll('_', ' ')
              : 'No listed allergens',
          ) +
          '</span><div class="stepper"><button aria-label="Decrease quantity" data-dish="' +
          i.id +
          '" data-n="' +
          (i.quantity - 1) +
          '">−</button>' +
          i.quantity +
          '<button aria-label="Increase quantity" data-dish="' +
          i.id +
          '" data-n="' +
          (i.quantity + 1) +
          '">+</button></div></div>',
      )
      .join('')
    panel.insertAdjacentHTML(
      'beforeend',
      '<h3>' +
        escape(cart.restaurant) +
        '</h3><p>' +
        cart.eta_minutes +
        ' min · ' +
        escape(cart.address) +
        '</p>' +
        (cart.request_restrictions ? '<p class="meta">Cart restrictions: ' + escape([cart.request_restrictions.diet && labels[cart.request_restrictions.diet], ...cart.request_restrictions.exclude_allergens.map((a) => 'No ' + a.replaceAll('_', ' '))].filter(Boolean).join(' · ')) + '</p>' : '') +
        (cart.restriction_conflicts?.length ? '<div class="error" role="alert">' + escape(cart.restriction_conflicts.map((c) => c.message).join(' · ')) + ' Remove affected items or clear the cart before reviewing.</div>' : '') +
        lines +
        '<div class="bill row"><b>Total</b><b>' +
        fmt(cart.total) +
        '</b></div><p>Budget left · ' +
        fmt(cart.budget - cart.total) +
        '</p><button class="primary wide" id="review">Review order</button><button class="secondary wide" id="clear">Clear cart</button>',
    )
    panel.querySelectorAll('[data-dish]').forEach(
      (b) =>
        (b.onclick = async () => {
          if (working) return
          try {
            const n = Number(b.dataset.n)
            const changed = await api('add_to_cart', {
              operation: n ? 'set' : 'remove',
              quantity: n || 1,
              dish_id: b.dataset.dish,
              expected_revision: cart.revision,
            })
            update({ cart: changed, orders: me.orders })
            invalidate()
          } catch (e) {
            toast(e.message)
          }
        }),
    )
    $('#review').disabled = !!cart.restriction_conflicts?.length
    $('#review').onclick = () => chat('Review my cart')
    $('#clear').onclick = () => chat('Clear cart')
    const group = document.createElement('button')
    group.className = 'secondary wide'
    group.textContent = 'Invite friends to add food'
    group.onclick = shareCart
    panel.append(group)
  } else {
    if (!orders.length)
      panel.insertAdjacentHTML('beforeend', '<p>Your confirmed orders will appear here.</p>')
    for (const o of orders) {
      const node = document.createElement('article')
      node.className = 'order'
      node.innerHTML =
        '<div class="row"><strong>' +
        escape(o.restaurant) +
        '</strong><b>' +
        fmt(o.total) +
        '</b></div><div class="status">' +
        readable(o.status) +
        '</div><p>' +
        escape(o.items.map((i) => i.quantity + ' × ' + i.name).join(', ')) +
        '</p><p>' +
        new Date(o.created_at).toLocaleString('en-IN') +
        '</p>'
      if (['PLACED', 'ACCEPTED'].includes(o.status)) {
        const b = document.createElement('button')
        b.className = 'secondary wide'
        b.textContent = 'Cancel order'
        b.onclick = async () => {
          try {
            await api('cancel_order', { order_id: o.order_id })
            update(await api('me'))
          } catch (e) {
            toast(e.message)
          }
        }
        node.append(b)
      }
      panel.append(node)
    }
    if (orders.length && orders[0].status !== 'CANCELLED')
      panel.insertAdjacentHTML(
        'beforeend',
        '<button id="repeat" class="primary wide">Order my usual</button>',
      )
    if ($('#repeat')) $('#repeat').onclick = () => chat('my usual')
  }
}
function update({ cart, orders }) {
  if (me.cart.revision !== cart.revision && !working) invalidate()
  const previous = me.orders
  Object.assign(me, { cart, orders })
  $('#count').textContent = cart.items.reduce((a, i) => a + i.quantity, 0)
  if (mode) drawPanel()
  for (const order of orders) {
    const before = previous.find((o) => o.order_id === order.order_id)
    if (before && before.status !== order.status) {
      const note = document.createElement('div')
      note.className = 'status'
      note.textContent = order.restaurant + ' · ' + readable(order.status)
      if (document.body.classList.contains('chat')) {
        messages.append(note)
        scrollEnd()
      } else toast(note.textContent)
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
async function joinGroup() {
  const invite = new URLSearchParams(location.hash.slice(1)).get('join')
  if (!invite) return
  try {
    const menu = await api('group/menu', { invite })
    showDialog(
      'Join ' + escape(menu.restaurant),
      '<p>Your preferences and the host’s limits apply. The host will review and confirm.</p><button class="secondary wide" id="jointPrefs">Change preferences</button>',
    )
    $('#jointPrefs').onclick = profile
    if (!menu.dishes.length)
      dialog.insertAdjacentHTML('beforeend', '<p>No eligible dishes fit the remaining budget.</p>')
    for (const d of menu.dishes) {
      const line = document.createElement('div')
      line.className = 'line'
      line.innerHTML =
        '<div>' +
        escape(d.name) +
        '<p>' +
        fmt(d.price) +
        ' · Spice ' +
        d.spice_level +
        '/5 · ' +
        escape(d.veg_type) +
        '</p><p>' +
        escape(d.allergens.join(', ')) +
        '</p></div><button class="secondary">Add</button>'
      const add = line.querySelector('button')
      add.onclick = async () => {
        add.disabled = true
        try {
          await api('group/add', { invite, dish_id: d.id })
          add.textContent = 'Added'
        } catch (e) {
          dialog.querySelector('.error').textContent = e.message
          add.disabled = false
        }
      }
      dialog.append(line)
    }
  } catch (e) {
    showDialog(
      'Group order',
      '<p>' +
        escape(e.message) +
        '</p><button class="secondary wide" id="jointPrefs">Change preferences</button>',
    )
    $('#jointPrefs').onclick = profile
  }
}
dialog.addEventListener('close', () => {
  if (!dialog.open) dialog.replaceChildren()
})
function showDialog(title, html) {
  dialog.innerHTML =
    '<div class="section-head"><h2>' +
    title +
    '</h2>' +
    closeButton +
    '</div>' +
    html +
    '<div class="error" role="alert"></div>'
  dialog.querySelector('.close').onclick = () => dialog.close()
  if (!dialog.open) dialog.showModal()
}
function account(register = false) {
  if (me.email) {
    showDialog(
      'Your account',
      '<p>' +
        escape(me.email) +
        '</p><button class="primary wide" id="editProfile">Edit preferences</button><button class="secondary wide" id="linkMcp">Connect an assistant</button><button class="secondary wide" id="logout">Sign out</button>',
    )
    $('#editProfile').onclick = profile
    $('#linkMcp').onclick = () => {
      showDialog(
        'Connect an assistant',
        '<p>A bearer token gives a trusted MCP client access to your profile, cart and simulated orders for 24 hours. Creating another one revokes the old token. Revoke it here to disconnect.</p><label>Streamable HTTP URL<input id="mcpUrl" readonly></label><button class="primary wide" id="generate">Create token</button><button class="secondary wide" id="disconnect">Revoke token</button>',
      )
      $('#mcpUrl').value = location.origin + '/mcp'
      $('#generate').onclick = async () => {
        try {
          const { token } = await api('mcp/token', {})
          const input = document.createElement('input')
          input.readOnly = true
          input.value = token
          input.setAttribute('aria-label', 'Private bearer token')
          $('#generate').replaceWith(input)
          input.select()
        } catch (e) {
          dialog.querySelector('.error').textContent = e.message
        }
      }
      $('#disconnect').onclick = async () => {
        try {
          await api('mcp/revoke', {})
          dialog.close()
          toast('Assistant disconnected')
        } catch (e) {
          dialog.querySelector('.error').textContent = e.message
        }
      }
    }
    $('#logout').onclick = async () => {
      source.close()
      await api('logout', {})
      location.reload()
    }
    return
  }
  showDialog(
    register ? 'Create account' : 'Sign in',
    '<p>Save your preferences and order history. Guest carts stay separate.</p><form id="auth"><label>Email<input name="email" type="email" autocomplete="email" required></label><label>Password<input name="password" type="password" autocomplete="' +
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
    try {
      const data = Object.fromEntries(new FormData(e.target))
      await api(register ? 'signup' : 'login', register ? { ...data, profile: me.profile } : data)
      location.reload()
    } catch (e) {
      dialog.querySelector('.error').textContent = e.message
    }
  }
}
function profile() {
  const p = me.profile
  const options = (values, selected, labels = {}) =>
    values
      .map(
        (v) =>
          '<option value="' +
          v +
          '" ' +
          (v === selected ? 'selected' : '') +
          '>' +
          (labels[v] || v) +
          '</option>',
      )
      .join('')
  showDialog(
    'Food preferences',
    '<p>Changes invalidate checkout. Incompatible items will clear the cart.</p><form id="profile"><label>Delivery city<select name="city">' +
      options(cities, p.city) +
      '</select></label><label>Address<input name="address" value="' +
      escape(p.address) +
      '" maxlength="240" required></label><details><summary>Delivery coordinates</summary><p>Leave both blank to use the city centre for ETA.</p><div class="grid"><label>Latitude<input type="number" min="-90" max="90" step="any" name="lat" value="' +
      p.lat +
      '"></label><label>Longitude<input type="number" min="-180" max="180" step="any" name="lng" value="' +
      p.lng +
      '"></label></div></details><div class="grid"><label>Diet<select name="diet">' +
      options(Object.keys(labels), p.diet, labels) +
      '</select></label><label>Budget in ₹<input name="budget" type="number" min="1" max="100000" value="' +
      p.budget +
      '" required></label></div><label>Exclude allergens</label><div class="grid">' +
      allergies
        .map(
          (key) =>
            '<label class="check"><input name="allergens" type="checkbox" value="' +
            key +
            '" ' +
            (p.allergens.includes(key) ? 'checked' : '') +
            '>' +
            readable(key) +
            '</label>',
        )
        .join('') +
      '</div><p>Based on menu labels. Cross-contact is unknown.</p><button class="primary wide">Save preferences</button></form>',
  )
  const f = $('#profile')
  f.elements.city.onchange = () => {
    f.elements.address.value = f.elements.city.value + ' city centre'
    f.elements.lat.value = ''
    f.elements.lng.value = ''
  }
  f.onsubmit = async (e) => {
    e.preventDefault()
    const data = new FormData(f),
      v = Object.fromEntries(data)
    v.allergens = data.getAll('allergens')
    v.budget = Number(v.budget)
    for (const key of ['lat', 'lng'])
      if (v[key] === '') delete v[key]
      else v[key] = Number(v[key])
    try {
      const result = await api('profile', v)
      const refreshed = await api('me')
      me.profile = refreshed.profile
      me.ideas = refreshed.ideas
      invalidate()
      preferences()
      update(refreshed)
      dialog.close()
      if (location.hash.startsWith('#join=')) await joinGroup()
      toast(result.cleared ? 'Preferences saved. Your old cart was cleared.' : 'Preferences saved')
    } catch (e) {
      dialog.querySelector('.error').textContent = e.message
    }
  }
}
function invalidate() {
  document.querySelectorAll('.choices').forEach((n) => n.remove())
}
function scrollEnd() {
  messages.scrollTop = messages.scrollHeight
}
function speak(text) {
  if (!window.speechSynthesis) return toast('Speech playback is unavailable here.')
  speechSynthesis.cancel()
  const utter = new SpeechSynthesisUtterance(text)
  utter.lang = 'en-IN'
  speechSynthesis.speak(utter)
}
function choice(node, label, action, primary = false) {
  const button = document.createElement('button')
  button.textContent = label
  button.className = primary ? 'primary' : ''
  button.onclick = action
  node.append(button)
}
function done(data, entry) {
  update(data)
  const options = document.createElement('div')
  options.className = 'choices'
  if (['preview', 'second'].includes(data.kind)) {
    choice(
      options,
      data.kind === 'second' ? 'Yes, confirm again' : 'Yes, place order',
      () => chat('Yes'),
      true,
    )
    choice(options, 'No, keep editing', () => chat('No'))
    if (!matchMedia('(max-width:1050px)').matches) showPanel('cart')
  }
  if (data.kind === 'ordered') {
    choice(options, 'Track order', () => showPanel('orders'), true)
    if (!matchMedia('(max-width:1050px)').matches) showPanel('orders')
  }
  for (const item of data.options || [])
    choice(
      options,
      item.quantity +
        ' × ' +
        item.name +
        ' · ' +
        fmt(item.price * item.quantity) +
        ' · ' +
        item.restaurant,
      () => chat('Choose ' + item.id, item.name),
    )
  if (options.childNodes.length) entry.append(options)
  if (voice) speak(data.text)
  voice = false
}
async function chat(text, label = text) {
  if (working || !text.trim() || !me) return
  working = true
  $('#send').disabled = true
  invalidate()
  if (matchMedia('(max-width:1050px)').matches) showPanel(null)
  document.body.classList.add('chat')
  const user = document.createElement('div')
  user.className = 'entry mine'
  user.textContent = label
  const entry = document.createElement('div')
  entry.className = 'entry'
  entry.innerHTML =
    '<div class="byline"><img src="/genie.svg" alt="">Genie<button aria-label="Read aloud" class="listen">' +
    icon('sound') +
    '</button></div><details class="trace"><summary>Checking…</summary></details><p></p>'
  const reply = entry.querySelector('p'),
    trace = entry.querySelector('details')
  entry.querySelector('.listen').onclick = () => speak(reply.textContent)
  messages.append(user, entry)
  prompt.value = ''
  prompt.placeholder = 'Ask for a change or another dish…'
  scrollEnd()
  let count = 0,
    complete = false
  try {
    const r = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: text, allow_external_inference: !!me.assisted_planner && $('#assisted').checked }),
    })
    if (!r.ok) throw new Error((await r.json()).message)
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
          line.textContent = data.name + ' · ' + data.detail + ' · ' + data.ms + ' ms'
          trace.append(line)
          count++
          trace.querySelector('summary').textContent = count + ' tool call' + (count === 1 ? '' : 's')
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
    reply.textContent = e.message
  } finally {
    if (!count) trace.remove()
    working = false
    $('#send').disabled = false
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
$('#home').onclick = () => {
  if (!working) {
    showPanel(null)
    messages.replaceChildren()
    document.body.classList.remove('chat')
    prompt.placeholder = 'Something spicy under ₹300, ready in 30 minutes…'
    suggestions()
  }
}
$('#bag').onclick = () => showPanel(mode === 'cart' ? null : 'cart')
$('#orders').onclick = () => showPanel(mode === 'orders' ? null : 'orders')
$('#shade').onclick = () => showPanel(null)
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !dialog.open) showPanel(null)
})
$('#account').onclick = () => account()
for (const sel of ['#diet', '#budget', '#prefs', '#location']) $(sel).onclick = profile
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
  try {
    me = await api('me')
  } catch (e) {
    if (e.status !== 401) throw e
    await api('guest', { diet: 'veg', allergens: [], city: 'Pune', budget: 500 })
    me = await api('me')
  }
  preferences()
  update(me)
  window.addEventListener('hashchange', joinGroup)
  await joinGroup()
  source = new EventSource('/api/events')
  source.addEventListener('state', (e) => update(JSON.parse(e.data)))
}
start().catch((e) => toast(e.message))
