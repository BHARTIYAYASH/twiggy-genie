import { dishImageMarkup, handleDishImageError } from './dish-images.js'
import { languagePicker, browserLocale } from './languages.js'
import { setupVoice } from './voice.js'
import { applyPrefs, assistPrefs } from './shortcuts.js'
import { icon } from './icons.js'
import { settings } from './settings.js'
import {
  renderChat,
  refreshQuote,
  safety,
  clock,
  details,
  mark,
  heat,
  fmt,
  escape,
  labels,
  readable,
  venueLine,
} from './cards.js'
applyPrefs()
document.addEventListener('error', handleDishImageError, true)
const $ = (s) => document.querySelector(s)
document.querySelectorAll('[data-icon]').forEach((i) => (i.innerHTML = icon(i.dataset.icon)))
const prompt = $('#prompt'),
  messages = $('#messages'),
  panel = $('#panel'),
  drawer = $('#drawer'),
  notice = $('#notice')
const narrow = matchMedia('(max-width:1050px)'),
  phone = matchMedia('(max-width:740px)')
let me,
  source,
  mode,
  opener,
  timer,
  voice = false,
  working = false,
  follow = true,
  thread = crypto.randomUUID(),
  offset = 0
const language = languagePicker(() => me)
const ui = settings({ getMe: () => me, api, toast, sync, icon, escape, fmt })
let moneyPanel, planner, explore
const helpers = { getMe: () => me, api, toast, icon, escape, fmt }
async function openTool(name, tab) {
  if (!me || working) return
  try {
    if (name === 'discover') {
      explore ??= (await import('./discover.js')).discover({
        ...helpers,
        add: async (args) => {
          const ok = await mutate('add_to_cart', args)
          if (ok) {
            suggestions()
            showPanel('cart')
          }
          return ok
        },
      })
      return await explore()
    }
    if (name === 'money') {
      moneyPanel ??= (await import('./money.js')).money(helpers)
      return await moneyPanel(tab)
    }
    planner ??= (await import('./shortcuts.js')).shortcuts({ ...helpers, prompt, resize, speak })
    return planner.open()
  } catch (e) {
    toast(e.message || 'Could not open meal tools. Please reload.')
  }
}
$('#exploreMeals').onclick = () => openTool('discover')
$('#spending').onclick = () => openTool('money', 'history')
$('#planner').onclick = () => openTool('planner')
function toast(s) {
  clearTimeout(timer)
  const current = [...document.querySelectorAll('dialog[open]')].at(-1) || document.body
  current.append(notice)
  notice.textContent = s
  timer = setTimeout(() => {
    notice.textContent = ''
    document.body.append(notice)
  }, 4600)
}
document.addEventListener(
  'close',
  (e) => {
    if (e.target.contains(notice)) document.body.append(notice)
  },
  true,
)
function confirmAction(title, copy, action) {
  const d = $('#confirm')
  $('#question').textContent = title
  d.querySelector('p').textContent = copy
  d.querySelector('.primary').textContent = action
  d.returnValue = 'no'
  d.showModal()
  return new Promise((resolve) => (d.onclose = () => resolve(d.returnValue === 'yes')))
}
async function request(route, body, signal) {
  let r
  const audio = body instanceof ArrayBuffer
  const timeout = AbortSignal.timeout(route === 'chat' ? 45000 : 30000)
  try {
    r = await fetch('/api/' + route, {
      method: body ? 'POST' : 'GET',
      headers: {
        'Content-Type': audio ? 'audio/wav' : 'application/json',
        'X-Genie-Chat': thread,
        ...(body && me?.session_tag ? { 'X-Genie-Session': me.session_tag } : {}),
      },
      body: audio ? body : JSON.stringify(body),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    })
  } catch {
    throw Error('Connection interrupted. Check your cart and orders before trying again.')
  }
  if (!r.ok) {
    const info = await r.json().catch(() => null)
    if (info?.code === 'CHANGED_SESSION') location.reload()
    throw Object.assign(
      Error(info?.message || 'Genie is temporarily unavailable. Try again shortly.'),
      {
        status: r.status,
      },
    )
  }
  return r
}
async function api(route, body) {
  const r = await request(route, body)
  try {
    return await r.json()
  } catch {
    throw Error('Could not read the reply. Check your cart before trying again.')
  }
}
function relocate() {
  const compact = $('#compact')
  if (phone.matches) $('#pref-strip').append(compact)
  else $('.actions').prepend(compact)
  if (!mode) return
  if (narrow.matches) {
    drawer.append(panel)
    if (!drawer.open) drawer.showModal()
  } else {
    $('main').append(panel)
    drawer.close()
  }
}
phone.onchange = relocate
narrow.onchange = relocate
function preferences() {
  const p = me.profile,
    a = p.allergens
  $('#demoMenu').setAttribute('aria-pressed', String(!!p.demo))
  $('#demoMenu').textContent = p.demo
    ? '✓ Demo menu on · Return to original menu'
    : 'Try demo menu · Pizza, burgers & more'
  $('#city').textContent = p.city
  $('#location').title = p.address + ' · Change city'
  $('#diet').innerHTML = mark(p.diet) + '<b>' + labels[p.diet] + '</b>'
  $('#budget').innerHTML = icon('wallet') + '<b>' + fmt(p.budget) + '</b> cap'
  $('#allergens').classList.toggle('active', !!a.length)
  $('#allergens').innerHTML =
    icon('shield') +
    '<span>' +
    (!a.length
      ? 'Allergens'
      : a.length === 1
        ? 'No ' + escape(readable(a[0]))
        : a.length + ' exclusions') +
    '</span>'
  $('#prefs').innerHTML =
    icon('sliders') + '<span>Preferences</span>' + (a.length ? '<b>' + a.length + '</b>' : '')
  $('#prefs').setAttribute('aria-label', 'Food preferences, ' + a.length + ' excluded allergens')
  $('.guard span').textContent = a.length
    ? 'Diet, allergens & budget checked'
    : 'Diet & budget checks active'
  $('#onboard span').textContent =
    'Starting in ' + p.city + ' · ' + labels[p.diet] + ' · ' + fmt(p.budget)
  $('#onboard').hidden = !!me.email || localStorage.getItem('genie-setup') === 'done'
  $('#account').innerHTML = me.email ? escape(me.email[0].toUpperCase()) : icon('user')
  $('#account').title = me.email || 'Guest · Sign in or connect an assistant'
  language.apply()
  $('#send').disabled = working
  relocate()
}
function suggestions() {
  const list = me.ideas.filter((i) => !i.order || !me.cart.items.length),
    target = $('#suggestions')
  target.replaceChildren()
  $('#shuffle').hidden = list.length <= 4
  if (!list.length) {
    target.innerHTML =
      '<div class="empty"><p>No picks match your current settings here. You can change the budget or city, or ask for another dish.</p><button class="secondary">Food preferences</button></div>'
    target.querySelector('button').onclick = () => ui.profile()
    return
  }
  const size = Math.min(4, list.length)
  for (let n = 0; n < size; n++) {
    const { title, subtitle, dish: d, message, order } = list[(offset + n) % list.length]
    const idea = document.createElement('button')
    idea.className = 'idea'
    idea.innerHTML =
      '<span class="photo">' +
      dishImageMarkup(d.name) +
      (order ? '<b class="usual">Order again</b>' : '') +
      '<b class="price">' +
      fmt(order?.total ?? d.price) +
      ' · ' +
      (order?.eta_minutes ?? d.eta_minutes) +
      ' min</b></span><span class="caption"><strong>' +
      escape(title) +
      '</strong>' +
      mark(d.veg_type) +
      (d.jain_friendly ? '<small class="jain">Jain</small>' : '') +
      '</span><span class="caption sub"><span>' +
      escape(subtitle) +
      '</span>' +
      heat(d.spice_level) +
      '</span>'
    idea.title =
      (order ? order.items.map((i) => i.quantity + ' × ' + i.name).join(', ') : d.name) +
      ' · ' +
      (d.allergens.length
        ? 'Contains ' + d.allergens.map(readable).join(', ')
        : 'No listed allergens') +
      ' · Illustrative image'
    idea.onclick = () => chat(message)
    target.append(idea)
  }
}
$('#shuffle').onclick = () => {
  offset = (offset + 4) % me.ideas.filter((i) => !i.order || !me.cart.items.length).length
  suggestions()
}
$('#shortcuts')
  .querySelectorAll('button')
  .forEach((b) => (b.onclick = () => chat(b.textContent)))
function showPanel(next) {
  if (next && !mode) opener = document.activeElement
  mode = next
  for (const id of ['orders', 'bag'])
    $('#' + id).setAttribute(
      'aria-expanded',
      String(mode === (id === 'orders' ? 'orders' : 'cart')),
    )
  panel.hidden = !mode
  if (!mode) {
    drawer.close()
    $('main').append(panel)
    panel.replaceChildren()
    if (opener?.isConnected) opener.focus({ preventScroll: true })
    opener = null
    return
  }
  drawPanel()
  relocate()
  if (narrow.matches) $('#panel .close').focus()
}
drawer.oncancel = (e) => {
  e.preventDefault()
  showPanel(null)
}
drawer.onclick = (e) => {
  if (e.target === drawer && e.clientX < drawer.getBoundingClientRect().left) showPanel(null)
}
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && mode && !$('dialog[open]')) showPanel(null)
})
const steps = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED']
const active = (o) => !['CANCELLED', 'DELIVERED'].includes(o.status)
function orderCard(o) {
  const dt = new Date(o.created_at).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  })
  const i = steps.indexOf(o.status),
    cancelable = i >= 0 && i < 2
  return (
    '<article class="past"><div class="between"><strong>' +
    escape(o.restaurant) +
    '</strong><span class="status ' +
    o.status +
    '">' +
    readable(o.status) +
    '</span></div><p>' +
    dt +
    ' · ' +
    fmt(o.total) +
    ' · ' +
    o.eta_minutes +
    ' min ETA</p>' +
    (i >= 0
      ? '<ol class="track">' +
        steps
          .map(
            (s, k) =>
              '<li ' +
              (i === k ? 'aria-current="step"' : '') +
              ' class="' +
              (k <= i ? 'reached' : '') +
              '">' +
              readable(s) +
              '</li>',
          )
          .join('') +
        '</ol>'
      : '') +
    o.items
      .map(
        (d) =>
          '<div class="pastdish">' +
          mark(d.veg_type) +
          '<b>' +
          d.quantity +
          ' × ' +
          escape(d.name) +
          '</b></div>' +
          details(d),
      )
      .join('') +
    '<p>' +
    escape(o.address) +
    '<br>Order ' +
    escape(o.order_id) +
    '</p>' +
    (cancelable
      ? '<button class="secondary cancel" data-cancel="' +
        escape(o.order_id) +
        '">Cancel order <span data-until="' +
        o.cancel_until +
        '"></span></button>'
      : '') +
    (o.can_repeat && !me.cart.items.length
      ? '<button class="secondary" data-repeat="' + escape(o.order_id) + '">Order again</button>'
      : '') +
    '</article>'
  )
}
function cartBody(c) {
  if (!c.items.length)
    return '<div class="empty"><img src="/genie.svg" alt="" width="100"><h3>Your cart is empty</h3><p>Ask Genie for a dish or choose a quick pick.</p><button class="primary" id="explore">Explore dishes</button></div>'
  const reduced = c.budget < c.profile_budget
  return (
    '<div class="panel-scroll"><div class="venue"><div class="between"><strong>' +
    escape(c.restaurant) +
    '</strong><span class="star">★ ' +
    c.venue.rating +
    '</span></div>' +
    venueLine(c.venue, c.eta_minutes, Math.max(...c.items.map((d) => d.prep_minutes))) +
    '</div>' +
    '<section class="meter"><div class="between"><b>Cart ' +
    fmt(c.total) +
    '</b><span>' +
    (reduced ? 'Chat cap ' + fmt(c.budget) + ' · ' : '') +
    'Profile ' +
    fmt(c.profile_budget) +
    '</span></div><progress value="' +
    c.total +
    '" max="' +
    c.budget +
    '" aria-label="Cart budget"></progress><div class="between"><span>' +
    fmt(c.budget - c.total) +
    ' left</span>' +
    (reduced ? '<button class="link" id="resetCap">Reset chat cap</button>' : '') +
    '</div></section>' +
    c.items
      .map(
        (d, k) =>
          '<div class="line"><div class="between"><strong>' +
          mark(d.veg_type) +
          escape(d.name) +
          '</strong><div class="stepper"><button data-line="' +
          k +
          (c.checkout_blocked ? '" data-diff="-' + d.quantity + '" aria-label="Remove all ' :
            '" data-diff="-1" aria-label="Decrease ') +
          escape(d.name) +
          '">' +
          icon('minus') +
          '</button><b>' +
          d.quantity +
          '</b><button data-line="' +
          k +
          '" data-diff="1" aria-label="Increase ' +
          escape(d.name) +
          '" ' +
          (c.checkout_blocked || c.total + d.price > c.budget || d.quantity >= 50 ? 'disabled' : '') +
          '>' +
          icon('plus') +
          '</button></div></div><div class="between"><span>' +
          fmt(d.price) +
          ' each</span><b>' +
          fmt(d.subtotal) +
          '</b></div>' +
          details(d) +
          '</div>',
      )
      .join('') +
    '<div class="between total"><strong>Total</strong><strong>' +
    fmt(c.total) +
    '</strong></div><p class="destination">' +
    icon('pin') +
    escape(c.address) +
    '</p>' +
    (c.requires_double_confirmation
      ? '<div class="warning">Above ₹2,000 · You’ll need to confirm twice.</div>'
      : '') +
    '<button class="secondary wide" id="share"' + (c.checkout_blocked ? ' disabled' : '') + '>' +
    icon('group') +
    'Start a group order</button><button class="link wide" id="split">Split this bill</button></div><div class="pay">' +
    (c.checkout_blocked ? '<div class="warning" role="alert">Checkout blocked. ' +
      escape(c.checkout_blocked) + ' Remove or swap conflicting items.</div>' : '') +
    '<button id="review" class="primary wide"' + (c.checkout_blocked ? ' disabled' : '') + '>' +
    icon('lock') +
    (c.checkout_blocked ? 'Checkout blocked' : 'Review order · 5-min lock') + '</button></div>'
  )
}
function drawPanel() {
  if (!mode) return
  const c = me.cart,
    cart = mode === 'cart'
  const scroll = $('#panel .panel-scroll')?.scrollTop || 0
  const focused = panel.contains(document.activeElement) ? document.activeElement : null
  panel.innerHTML =
    '<div class="panel-head"><h2 id="panel-title">' +
    (cart ? 'Your cart' : 'Your orders') +
    '</h2>' +
    (cart && c.items.length ? '<button class="link" id="clear">Clear cart</button>' : '') +
    '<button class="close" aria-label="Close panel">' +
    icon('close') +
    '</button></div>' +
    (cart
      ? cartBody(c)
      : '<div class="panel-scroll"><button id="insights" class="secondary wide">Spending & receipts</button><p class="sim">Simulated delivery · ' +
        (me.orders.length ? 'One stage every ' + me.orders[0].step_ms / 1000 + ' seconds. ' : '') +
        'ETAs describe the trip in real time.</p>' +
        (me.orders.map(orderCard).join('') ||
          '<div class="empty">Your orders will appear here.</div>') +
        '</div>')
  $('#panel .close').onclick = () => showPanel(null)
  panel.querySelectorAll('button:not(.close)').forEach((btn) => {
    if (working) btn.disabled = true
  })
  if ($('#panel .panel-scroll')) $('#panel .panel-scroll').scrollTop = scroll
  if (focused?.id) $('#' + focused.id)?.focus({ preventScroll: true })
  else if (focused?.dataset.line)
    panel
      .querySelector(
        '[data-line="' + focused.dataset.line + '"][data-diff="' + focused.dataset.diff + '"]',
      )
      ?.focus({ preventScroll: true })
  tick()
}
panel.addEventListener('click', async (e) => {
  const btn = e.target.closest('button')
  if (!btn || btn.disabled || working) return
  const { line, diff, cancel, repeat } = btn.dataset
  const c = me.cart
  if (btn.id === 'split' || btn.id === 'insights')
    return openTool('money', btn.id === 'split' ? 'split' : 'history')
  if (btn.id === 'share') return ui.shareCart()
  if (btn.id === 'explore') {
    showPanel(null)
    return openTool('discover')
  }
  if (btn.id === 'review') return chat('Review cart')
  if (cancel) {
    if (
      await confirmAction(
        'Cancel this order?',
        'This stops the simulated delivery. Orders cannot be cancelled once preparation starts.',
        'Cancel order',
      )
    )
      await mutate('cancel_order', { order_id: cancel })
    return
  }
  let action
  if (line != null) {
    const dish = c.items[line],
      quantity = dish.quantity + Number(diff)
    action = {
      operation: quantity ? 'set' : 'remove',
      dish_id: dish.id,
      ...(quantity ? { quantity } : {}),
    }
  }
  if (
    btn.id === 'clear' &&
    (await confirmAction(
      'Clear your cart?',
      fmt(c.total) + ' of food and any open preview will be removed.',
      'Clear cart',
    ))
  )
    action = { operation: 'clear' }
  if (btn.id === 'resetCap') action = { operation: 'reset_budget' }
  if (repeat) action = { operation: 'repeat', order_id: repeat }
  if (
    action &&
    (await mutate('add_to_cart', { ...action, expected_revision: c.revision })) &&
    repeat
  )
    chat('Review cart', 'Review my repeat order')
})
async function mutate(route, args) {
  if (working) return false
  busy(true)
  try {
    await api(route, args)
    await reset()
    const current = await api('me')
    me.ideas = current.ideas
    update(current)
    if (!document.body.classList.contains('chat')) suggestions()
    return true
  } catch (e) {
    toast(e.message)
    return false
  } finally {
    busy(false)
  }
}
function update({ cart, orders, session_tag }) {
  if (session_tag && session_tag !== me.session_tag) {
    location.reload()
    return
  }
  if (!cart || !orders || cart.revision < me.cart.revision) return
  if (me.cart.revision !== cart.revision) invalidate()
  for (const o of orders) {
    const before = me.orders.find((old) => old.order_id === o.order_id)
    if (before && before.status !== o.status && document.body.classList.contains('chat')) {
      const item = document.createElement('div')
      item.className = 'news'
      item.textContent = o.restaurant + ' · ' + readable(o.status)
      messages.append(item)
      scroll()
    }
  }
  Object.assign(me, { cart, orders })
  $('#count').textContent = cart.items.reduce((s, d) => s + d.quantity, 0)
  $('#orders').classList.toggle('live', orders.some(active))
  ui.refreshGroup?.()
  moneyPanel?.refresh?.()
  drawPanel()
}
function busy(value) {
  working = value
  $('#languageButton').disabled = value
  $('#send').disabled = value
  $('#home').disabled = value
  messages.setAttribute('aria-busy', String(value))
  drawPanel()
}
function invalidate() {
  messages.querySelectorAll('.choices,.quote,.options').forEach((n) => {
    n.querySelectorAll('button').forEach((b) => (b.disabled = true))
    n.classList.add('stale')
  })
}
function tick() {
  panel.querySelectorAll('[data-until]').forEach((n) => {
    const time = clock(n.dataset.until)
    n.textContent = time
    n.parentElement.hidden = !time
  })
  refreshQuote(messages, chat)
}
setInterval(tick, 1000)
function scroll() {
  if (follow) messages.scrollTop = messages.scrollHeight
}
messages.onscroll = () => {
  follow = messages.scrollHeight - messages.scrollTop - messages.clientHeight < 80
}
function speak(text, locale = 'en-IN') {
  if (!window.speechSynthesis) return toast('Read aloud is unavailable in this browser.')
  speechSynthesis.cancel()
  const utterance = new SpeechSynthesisUtterance(text)
  utterance.lang = browserLocale(locale || 'en-IN')
  utterance.rate = assistPrefs().speed
  speechSynthesis.speak(utterance)
}
const progress = {
  search_restaurants: 'Searching local menus…',
  view_cart: 'Checking your cart…',
  get_menu: 'Checking the menu…',
  add_to_cart: 'Updating your cart…',
  preview_order: 'Locking your quote…',
  place_order: 'Checking confirmation…',
  track_order: 'Checking delivery…',
  cancel_order: 'Checking cancellation…',
}
async function chat(text, label = text, spoken = false, natural, signal) {
  if (!spoken) conversation.stop()
  let answer
  if (working || !text.trim() || !me) return
  invalidate()
  if (narrow.matches) showPanel(null)
  busy(true)
  document.body.classList.add('chat')
  const user = document.createElement('div'),
    entry = document.createElement('article')
  user.className = 'mine'
  user.dir = 'auto'
  user.textContent = label
  entry.className = 'entry thinking'
  entry.innerHTML =
    '<div class="byline"><span class="avatar"><img src="/genie.svg" alt=""></span>Genie<button class="listen" aria-label="Read aloud">' +
    icon('sound') +
    '</button></div><p class="reply"></p><div class="progress">Reading your request…</div><details class="trace"><summary>Live checks</summary></details>'
  const reply = entry.querySelector('.reply'),
    trace = entry.querySelector('.trace'),
    status = entry.querySelector('.progress')
  entry.querySelector('.listen').onclick = () => speak(reply.textContent, reply.lang)
  messages.append(user, entry)
  prompt.value = ''
  prompt.placeholder = language.followUp()
  resize()
  follow = true
  scroll()
  let count = 0,
    complete = false,
    languageMs = 0,
    ms = 0
  try {
    const r = await request(
      'chat',
      { message: text, voice: spoken, ...language.current(), ...natural },
      signal,
    )
    const reader = r.body.pipeThrough(new TextDecoderStream()).getReader()
    let buf = ''
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      buf += value
      const blocks = buf.split('\n\n')
      buf = blocks.pop()
      for (const block of blocks) {
        const [type, payload] = block.split('\ndata: ')
        const data = JSON.parse(payload)
        if (type === 'event: tool' || type === 'event: language') {
          const line = document.createElement('div')
          if (type === 'event: tool') {
            count++
            ms += data.ms
            status.textContent = progress[data.name] || 'Checking…'
            line.textContent = [data.name, data.code, data.detail, data.ms + ' ms']
              .filter(Boolean)
              .join(' · ')
          } else {
            languageMs += data.ms
            line.textContent = [
              data.model,
              data.agreement === false ? 'catalogue match corrected model' : data.status,
              data.ms + ' ms',
            ].join(' · ')
          }
          trace.append(line)
          // Model timing can overlap the tools. Keep it separate from MCP latency.
          trace.querySelector('summary').textContent = count
            ? count + (count === 1 ? ' MCP check · ' : ' MCP checks · ') + ms + ' ms'
            : 'Language processing · ' + languageMs + ' ms'
        }
        if (type === 'event: progress') status.textContent = data
        if (type === 'event: delta') reply.textContent += data
        if (type === 'event: done') {
          complete = true
          reply.lang = browserLocale(data.locale || 'en-IN')
          reply.dir = 'auto'
          reply.textContent = data.text
          update(data)
          if (data.cart.revision === me.cart.revision) {
            answer = data
            if (count) trace.before(safety(data, me.profile))
            renderChat(data, entry, chat, showPanel)
            if (data.draft) {
              const edit = document.createElement('button')
              edit.className = 'secondary'
              edit.textContent = 'Review English draft'
              edit.onclick = () => {
                if (prompt.value.trim()) return toast('Finish your current draft first.')
                prompt.value = data.draft
                resize()
                prompt.focus()
              }
              entry.append(edit)
            }
            if (!narrow.matches && ['preview', 'second', 'ordered'].includes(data.kind))
              showPanel(data.kind === 'ordered' ? 'orders' : 'cart')
          } else reply.textContent = 'Your cart changed. Review it again before confirming.'
          if (!spoken && (voice || assistPrefs().read)) speak(reply.textContent, reply.lang)
        }
        if (type === 'event: error') throw Error(data.message)
        scroll()
      }
    }
    if (!complete)
      throw Error('Connection interrupted. Check your cart and orders before trying again.')
    return answer
  } catch (e) {
    reply.textContent = e.message
    const retry = document.createElement('button')
    retry.className = 'secondary'
    retry.textContent = 'Reconnect & check cart'
    retry.onclick = async () => {
      try {
        await reset()
        update(await api('me'))
        showPanel('cart')
        retry.remove()
        prompt.value = text
        resize()
        toast('Check your cart and orders. Your message is ready to edit.')
      } catch (err) {
        toast(err.message)
      }
    }
    entry.append(retry)
  } finally {
    status.remove()
    if (trace.children.length === 1) trace.remove()
    voice = false
    entry.classList.remove('thinking')
    busy(false)
    tick()
    scroll()
  }
}
function resize() {
  prompt.style.height = 'auto'
  prompt.style.height = Math.min(126, prompt.scrollHeight) + 'px'
}
prompt.oninput = () => {
  conversation.stop()
  resize()
}
$('#composer').onsubmit = (e) => {
  e.preventDefault()
  chat(prompt.value, prompt.value, false, language.typed())
}
prompt.onkeydown = (e) => {
  if (e.key === 'Enter' && assistPrefs().enter && !e.shiftKey && !e.isComposing) {
    e.preventDefault()
    chat(prompt.value, prompt.value, false, language.typed())
  }
}
async function reset() {
  language.resetSearch()
  const clear = api('chat/reset', {})
  thread = crypto.randomUUID()
  invalidate()
  await clear.catch(() => toast('Chat closed here. A new preview will be needed.'))
}
function home() {
  showPanel(null)
  messages.replaceChildren()
  document.body.classList.remove('chat')
  prompt.value = ''
  prompt.placeholder = phone.matches
    ? 'Spicy under ₹300, no peanuts…'
    : 'Something spicy under ₹300, ready in 30 minutes, no peanuts…'
  resize()
  preferences()
  suggestions()
  window.scrollTo(0, 0)
}
$('#home').onclick = async () => {
  if (working || !me) return
  busy(true)
  try {
    await reset()
    me = await api('me')
    home()
    update(me)
  } catch (e) {
    toast(e.message)
  } finally {
    busy(false)
  }
}
$('#orders').onclick = () => me && showPanel(mode === 'orders' ? null : 'orders')
$('#bag').onclick = () => me && showPanel(mode === 'cart' ? null : 'cart')
$('#account').onclick = () => me && ui.account()
$('#prefs').onclick = () => me && ui.profile()
for (const name of ['location', 'diet', 'allergens', 'budget'])
  $('#' + name).onclick = (e) =>
    me && ui.quick(name === 'location' ? 'city' : name, e.currentTarget)
$('#onboard .accept').onclick = () => {
  localStorage.setItem('genie-setup', 'done')
  $('#onboard').hidden = true
}
$('#demoMenu').onclick = async function () {
  if (working) return
  this.disabled = true
  try {
    const demo = !me.profile.demo
    await api('profile', { ...me.profile, demo })
    await sync()
    toast(demo ? 'Demo menu enabled. Try “Order a burger and pizza”.' : 'Original menu restored')
  } catch (error) {
    toast(error.message)
  } finally {
    this.disabled = false
  }
}
$('#onboard .change').onclick = () => ui.profile()
const conversation = setupVoice({
  ready: () => !!me && !working && !prompt.value.trim(),
  send: (text, natural, signal) => chat(text, text, true, natural, signal),
  voiceInfo: () => me,
  hear: async (wav, locale, signal) =>
    (await request('hear?locale=' + encodeURIComponent(locale), wav, signal)).json(),
  toast,
  prefs: () => {
    const { locale } = language.current()
    const prefs = assistPrefs()
    if (locale !== 'auto') prefs.speech = browserLocale(locale)
    return { ...prefs, chatLocale: locale }
  },
  draft: (text) => {
    prompt.value = text
    resize()
    voice = true
    prompt.focus()
    toast('Review the words, then send.')
  },
})
async function sync() {
  conversation.stop()
  language.resetCloud()
  source?.close()
  window.speechSynthesis?.cancel()
  moneyPanel = planner = explore = undefined
  for (const dialog of document.querySelectorAll('#routine,#money,#discover')) dialog.remove()
  thread = crypto.randomUUID()
  try {
    me = await api('me')
  } catch (e) {
    if (e.status !== 401) throw e
    await api('guest', { diet: 'veg', city: 'Pune', budget: 500, allergens: [] })
    me = await api('me')
  }
  offset = 0
  home()
  update(me)
  source = new EventSource('/api/events')
  localStorage.setItem('genie-session', me.session_tag)
  source.onopen = () => ($('#connection').hidden = true)
  source.onerror = () => ($('#connection').hidden = false)
  source.addEventListener('state', (e) => update(JSON.parse(e.data)))
  await ui.joinGroup()
}
window.addEventListener('storage', (e) => {
  if (e.key === 'genie-session' && me && e.newValue !== me.session_tag) location.reload()
})
window.addEventListener('hashchange', () => ui.joinGroup())
sync().catch((e) => {
  toast(e.message)
  $('#suggestions').innerHTML = '<button class="secondary">Retry connection</button>'
  $('#suggestions button').onclick = () => location.reload()
})
