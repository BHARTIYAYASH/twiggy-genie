const cities = ['Pune', 'Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai']
const diets = { veg: 'Veg', jain: 'Jain', eggetarian: 'Egg', nonveg: 'Non-veg' }
const allergens = ['peanut', 'tree_nut', 'dairy', 'gluten', 'shellfish', 'soy', 'egg', 'fish']
const titleCase = (key) => key[0].toUpperCase() + key.slice(1).replaceAll('_', ' ')
const centre = (city) => city + ' city centre'

export function editProfile(previous, fields) {
  const next = { ...previous, ...fields }
  if (next.city !== previous.city && next.address === centre(previous.city))
    next.address = centre(next.city)
  if (next.city !== previous.city || next.address !== previous.address) {
    delete next.lat
    delete next.lng
  }
  return next
}

function conflicts(dish, profile) {
  const type = dish.veg_type
  if (profile.diet === 'jain' && (type !== 'veg' || !dish.jain_friendly)) return true
  if (profile.diet === 'veg' && type !== 'veg') return true
  if (profile.diet === 'eggetarian' && type === 'nonveg') return true
  return profile.allergens.some(
    (key) =>
      !allergens.includes(key) ||
      dish.allergens.includes(key) ||
      (key === 'fish' && /fish/i.test(dish.name)),
  )
}

// The server clears the whole cart if even one line is incompatible.
export function cartWarning(cart, profile) {
  if (!cart.items.length) return ''
  let reason
  if (cart.city !== profile.city) reason = 'Switching to ' + profile.city
  else if (cart.total > profile.budget) reason = 'This lower budget'
  else {
    const dish = cart.items.find((item) => conflicts(item, profile))
    if (!dish) return ''
    return dish.name + ' no longer fits. Saving will clear your entire cart.'
  }
  return reason + ' will clear your cart, including ' + cart.items[0].name + '.'
}

export function mcpConfig(origin, token) {
  return JSON.stringify(
    {
      mcpServers: {
        twiggy: { url: origin + '/mcp', headers: { Authorization: 'Bearer ' + token } },
      },
    },
    null,
    2,
  )
}

function positionPopover(dialog, anchor) {
  function place() {
    const { left, top, bottom } = anchor.getBoundingClientRect()
    const { width, height } = dialog.getBoundingClientRect()
    const x = Math.min(left, innerWidth - width - 12)
    const below = innerHeight - bottom,
      above = top
    const y = below >= height + 20 || below >= above ? bottom + 8 : top - height - 8
    dialog.style.left = Math.max(12, x) + 'px'
    dialog.style.top = Math.max(12, Math.min(y, innerHeight - height - 12)) + 'px'
  }
  place()
  const observer = new ResizeObserver(place)
  observer.observe(dialog)
  window.addEventListener('resize', place)
  window.addEventListener('scroll', place)
  return () => {
    observer.disconnect()
    window.removeEventListener('resize', place)
    window.removeEventListener('scroll', place)
    dialog.style.removeProperty('left')
    dialog.style.removeProperty('top')
  }
}

export function settings({ getMe, api, toast, sync, icon, escape, fmt }) {
  const dialog = document.createElement('dialog')
  dialog.setAttribute('aria-labelledby', 'settings-title')
  const view = document.createElement('div')
  view.className = 'settings-view'
  dialog.append(view)
  document.body.append(dialog)
  const find = (selector) => view.querySelector(selector)
  let unpin, opener
  dialog.onclose = () => {
    if (dialog.open) return
    unpin?.()
    unpin = null
    view.replaceChildren()
    // Cart updates can replace the button that opened this dialog.
    if (opener?.id && !opener.isConnected)
      document.getElementById(opener.id)?.focus({ preventScroll: true })
    opener = null
  }
  dialog.onclick = (event) => {
    if (event.target !== dialog || !dialog.classList.contains('settings-quick')) return
    const r = dialog.getBoundingClientRect()
    if (
      event.clientX < r.left ||
      event.clientX > r.right ||
      event.clientY < r.top ||
      event.clientY > r.bottom
    )
      dialog.close()
  }

  function show(title, body, anchor) {
    if (!dialog.open) opener = document.activeElement
    unpin?.()
    unpin = null
    dialog.className = anchor ? 'settings settings-quick' : 'settings'
    view.innerHTML = `
      <div class="settings-heading">
        <h2 tabindex="-1" id="settings-title">${escape(title)}</h2>
        <button type="button" class="icon-btn" aria-label="Close">${icon('close')}</button>
      </div>
      ${body}
      <p class="settings-error" role="alert"></p>`
    find('.icon-btn').onclick = () => dialog.close()
    if (!dialog.open) dialog.showModal()
    dialog.scrollTop = 0
    find('h2').focus({ preventScroll: true })
    if (anchor) unpin = positionPopover(dialog, anchor)
  }

  function report(error) {
    const message = find('.settings-error')
    if (!message || !dialog.open) return toast(error.message)
    message.textContent = error.message
    message.scrollIntoView({ block: 'nearest' })
  }

  async function submit(button, action) {
    if (button.disabled) return
    const error = find('.settings-error')
    error.textContent = ''
    button.disabled = true
    button.setAttribute('aria-busy', 'true')
    try {
      await action()
    } catch (e) {
      if (error.isConnected) report(e)
      else toast(e.message)
    } finally {
      button.removeAttribute('aria-busy')
      button.disabled = false
    }
  }

  function preferences(only, anchor, afterSave) {
    const original = getMe().profile
    let draft = { ...original }
    const titles = {
      city: 'Delivery location',
      diet: 'Diet',
      budget: 'Budget cap',
      allergens: 'Allergens',
    }
    const includes = (field) => !only || only === field
    const budgets = [250, 500, 1000, 2500]
    const address = `
      <label>Delivery city
        <select name="city">${cities
          .map((city) => `<option ${city === draft.city ? 'selected' : ''}>${city}</option>`)
          .join('')}</select>
      </label>
      <div>
        <label for="settings-address">Address</label>
        <div class="settings-row">
          <input id="settings-address" name="address" value="${escape(draft.address)}" maxlength="240" required>
          <button type="button" class="secondary" data-gps aria-label="Use GPS for ETA">${icon('pin')} Use GPS</button>
        </div>
        <p class="settings-help" role="status" data-location>Changing the address resets ETA to the city centre.</p>
        <div class="settings-warning" data-address hidden>
          <p></p>
          <button class="secondary" type="button">Use city centre</button>
        </div>
      </div>`
    const diet = `
      <fieldset><legend>Diet</legend>
        <div class="settings-diets">
          ${Object.entries(diets)
            .map(
              ([key, text]) => `
            <label>
              <input type="radio" name="diet" value="${key}" ${key === draft.diet ? 'checked' : ''}>
              <span><i class="settings-mark ${key}" aria-hidden="true"></i>${text}</span>
            </label>`,
            )
            .join('')}
        </div>
      </fieldset>`
    const budget = `
      <fieldset><legend>Budget cap</legend>
        <div class="settings-chips">
          ${budgets
            .map(
              (amount) => `
            <button type="button" data-amount="${amount}" aria-pressed="${draft.budget === amount}">${fmt(amount)}</button>`,
            )
            .join('')}
          <label class="settings-money">₹<input name="budget" aria-label="Budget in rupees" type="number"
            inputmode="numeric" value="${draft.budget}" min="1" max="100000" required></label>
        </div>
      </fieldset>`
    const exclusions = `
      <fieldset><legend>Exclude allergens</legend>
        <div class="settings-chips">
          ${[...new Set([...allergens, ...draft.allergens])]
            .map(
              (key) => `
            <label>
              <input type="checkbox" name="allergens" value="${escape(key)}"
                ${draft.allergens.includes(key) ? 'checked' : ''}>
              <span>${escape(titleCase(key))}</span>
            </label>`,
            )
            .join('')}
        </div>
        <p class="settings-help">Based on menu labels. Cross-contact is unknown.</p>
      </fieldset>`
    show(
      titles[only] || 'Food preferences',
      `
      <form>
        ${includes('city') ? address : ''}
        ${includes('diet') ? diet : ''}
        ${includes('budget') ? budget : ''}
        ${includes('allergens') ? exclusions : ''}
        <div class="settings-summary">
          <p role="status" data-count></p>
          ${getMe().cart.items.length ? '<p>Saving resets checkout and stops group sharing.</p>' : ''}
          <p class="settings-warning" role="status" data-warning></p>
          <button type="submit" class="primary">${only ? 'Apply changes' : 'Save preferences'}</button>
        </div>
      </form>`,
      anchor,
    )
    const form = find('form')
    const { city, address: street, budget: amount } = form.elements
    const count = find('[data-count]')
    const warning = find('[data-warning]')
    const relocation = find('[data-address]')
    const gps = find('[data-gps]')
    let pending,
      locate = 0
    function preview() {
      clearTimeout(pending)
      const current = draft
      warning.textContent = cartWarning(getMe().cart, current)
      if (!form.checkValidity() || !current.address.trim()) {
        count.textContent = ''
        return
      }
      count.textContent = 'Checking the menu…'
      pending = setTimeout(async () => {
        if (!form.isConnected || !dialog.open) return
        try {
          const result = await api('profile/count', current)
          if (draft !== current) return
          count.textContent =
            result.count === 1 ? '1 dish fits' : result.count.toLocaleString('en-IN') + ' dishes fit'
        } catch {
          if (draft === current) count.textContent = 'Match count unavailable'
        }
      }, 180)
    }
    function changed(input) {
      if (input === city || input === street) {
        locate++
        gps.disabled = false
        draft = editProfile(draft, { city: city.value, address: street.value })
        street.value = draft.address
        relocation.hidden = draft.city === original.city || draft.address !== original.address
        relocation.querySelector('p').textContent =
          'Your saved address is in ' + original.city + '. Check it before saving ' + draft.city + '.'
        find('[data-location]').textContent =
          'ETA uses the city centre. Use GPS at your delivery address.'
      } else if (input === amount) {
        draft = editProfile(draft, { budget: Number(amount.value) })
        form
          .querySelectorAll('[data-amount]')
          .forEach((b) => b.setAttribute('aria-pressed', Number(b.dataset.amount) === draft.budget))
      } else if (input.name === 'allergens') {
        draft = editProfile(draft, { allergens: new FormData(form).getAll('allergens') })
      } else if (input.name === 'diet') draft = editProfile(draft, { diet: input.value })
      preview()
    }
    form.oninput = (e) => changed(e.target)
    form.querySelectorAll('[data-amount]').forEach((b) => {
      b.onclick = () => {
        amount.value = b.dataset.amount
        changed(amount)
      }
    })
    if (city) {
      relocation.querySelector('button').onclick = () => {
        street.value = centre(city.value)
        changed(street)
        street.focus()
      }
      gps.onclick = () => {
        const ticket = ++locate
        const status = find('[data-location]')
        const unavailable = () => {
          if (ticket !== locate) return
          status.textContent = 'GPS unavailable. You can still save the address.'
          gps.disabled = false
        }
        if (!navigator.geolocation) return unavailable()
        gps.disabled = true
        status.textContent = 'Finding your location…'
        navigator.geolocation.getCurrentPosition(
          ({ coords }) => {
            if (ticket !== locate || !form.isConnected || !dialog.open) return
            gps.disabled = false
            draft = editProfile(draft, { lat: coords.latitude, lng: coords.longitude })
            status.textContent =
              'ETA will use your current GPS location. Check the delivery address above.'
            preview()
          },
          unavailable,
          { timeout: 10000 },
        )
      }
    }
    form.onsubmit = (e) => {
      e.preventDefault()
      if (!draft.address.trim()) return report(new Error('Enter a delivery address.'))
      const save = find('[type=submit]')
      submit(save, async () => {
        const result = await api('profile', draft)
        dialog.close()
        await sync()
        toast(result.cleared ? 'Preferences saved. Your cart was cleared.' : 'Preferences saved')
        if (afterSave) await afterSave()
      })
    }
    preview()
  }
  const profile = () => preferences()
  const quick = (name, anchor) => preferences(name, anchor)

  function copyWith(button, value, field) {
    button.onclick = async () => {
      try {
        await navigator.clipboard.writeText(value)
        toast('Copied to clipboard')
      } catch {
        if (field instanceof HTMLInputElement) field.select()
        else {
          if (field.textContent !== value) return toast('Reveal the JSON, then select and copy it.')
          const range = document.createRange()
          range.selectNodeContents(field)
          const selection = window.getSelection()
          selection.removeAllRanges()
          selection.addRange(range)
        }
        toast('Copy the selection manually.')
      }
    }
  }

  function account() {
    const { email, mcp_connected } = getMe()
    if (!email) return auth()
    show(
      'Your account',
      `
      <p>${escape(email)}</p>
      <button class="primary" data-edit>Edit preferences</button>
      <button class="secondary" data-connect>Connect an assistant
        ${mcp_connected ? '<span class="settings-tag">Active</span>' : ''}
      </button>
      <button class="secondary" data-logout>Sign out</button>
      <button class="secondary" data-everywhere>Sign out everywhere</button>`,
    )
    find('[data-edit]').onclick = profile
    find('[data-connect]').onclick = () => connect()
    const signOut = (button, path) =>
      submit(button, async () => {
        await api(path, {})
        dialog.close()
        await sync()
        toast('Signed out')
      })
    find('[data-logout]').onclick = e => signOut(e.currentTarget, 'logout')
    find('[data-everywhere]').onclick = () => {
      show('Sign out everywhere?', `
        <p>This signs out all devices and disconnects your assistant. Group links and checkout previews will expire. Your cart and orders stay saved.</p>
        <button class="primary" data-confirm-all>Sign out everywhere</button>
        <button class="secondary" data-back>Cancel</button>`)
      find('[data-back]').onclick = account
      find('[data-confirm-all]').onclick = e => signOut(e.currentTarget, 'logout/all')
    }
  }

  function auth(register = false, linking = false, value = '') {
    const { cart } = getMe()
    const title = register ? 'Create account' : 'Sign in'
    show(
      title,
      `
      <p>${linking ? 'Sign in to connect a trusted assistant.' : 'Keep your preferences and order history across devices.'}</p>
      ${cart.items.length ? `<p class="settings-warning">Your guest cart (${fmt(cart.total)}) won’t carry over. Signing in also ends this chat.</p>` : ''}
      <form>
        <label>Email<input type="email" name="email" autocomplete="email" required maxlength="254" value="${escape(value)}"></label>
        <label>Password<input type="password" name="password" autocomplete="${register ? 'new' : 'current'}-password"
          placeholder="At least 10 characters" minlength="10" maxlength="128" required></label>
        <button type="submit" class="primary">${title}</button>
      </form>
      <button class="secondary" data-switch>${register ? 'I already have an account' : 'Create an account'}</button>`,
    )
    const form = find('form')
    find('[data-switch]').onclick = () => auth(!register, linking, form.elements.email.value)
    form.onsubmit = (e) => {
      e.preventDefault()
      const data = Object.fromEntries(new FormData(form))
      if (register) data.profile = getMe().profile
      submit(find('[type=submit]'), async () => {
        await api(register ? 'signup' : 'login', data)
        dialog.close()
        await sync()
        if (linking) connect()
        else toast(register ? 'Account created' : 'Signed in')
      })
    }
  }

  function connect() {
    if (!getMe().email) return auth(false, true)
    assistant()
  }

  function assistant(token) {
    const { mcp_connected, mcp_expires_at } = getMe()
    const expires = mcp_expires_at && new Date(mcp_expires_at)
    const active = mcp_connected && (!expires || expires > Date.now())
    const expiry =
      active && expires
        ? 'Expires ' + expires.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })
        : 'Streamable HTTP'
    const endpoint = location.origin + '/mcp'
    show(
      'Connect an assistant',
      `
      <div class="settings-row">
        <span class="settings-tag ${active ? '' : 'settings-inactive'}">${active ? 'Token active' : 'No active token'}</span>
        <span class="settings-note">${escape(expiry)}</span>
      </div>
      <p>Use a trusted MCP client only. It can read your address and manage your cart and simulated orders for 24 hours.</p>
      <div>
        <label for="settings-endpoint">MCP server URL</label>
        <div class="settings-copy">
          <input id="settings-endpoint" readonly value="${escape(endpoint)}">
          <button class="secondary" data-url aria-label="Copy server URL">Copy</button>
        </div>
      </div>
      ${
        token
          ? `
        <p class="settings-warning">Copy your token or JSON now. You can’t view this token again after closing.</p>
        <div>
          <label for="settings-token">Bearer token</label>
          <div class="settings-copy">
            <input id="settings-token" type="password" readonly autocomplete="off">
            <button class="secondary" data-show aria-pressed="false">Reveal</button>
            <button class="secondary" data-token aria-label="Copy token">Copy</button>
          </div>
        </div>
        <div class="settings-code">
          <div class="settings-row">
            <strong>Client config</strong>
            <button data-json>Copy JSON</button>
          </div>
          <pre></pre>
        </div>
        <p class="settings-note">Paste this JSON into private settings for Cursor or a client that supports bearer headers.</p>`
          : `
        ${active ? '<p>Replacing this token disconnects its current clients.</p>' : ''}
        <button class="primary" data-create>${active ? 'Replace token' : 'Create token'}</button>`
      }
      ${active ? '<button class="settings-danger" data-revoke>Revoke token</button>' : ''}`,
    )
    copyWith(find('[data-url]'), endpoint, find('#settings-endpoint'))
    const create = find('[data-create]')
    if (create)
      create.onclick = () => {
        if (active) return confirmChange('replace')
        issue(create)
      }
    async function issue(button) {
      await submit(button, async () => {
        const result = await api('mcp/token', {})
        Object.assign(getMe(), { mcp_connected: true, mcp_expires_at: result.expires_at ?? null })
        if (button.isConnected && dialog.open) assistant(result.token)
        else toast('Token created. Reopen assistant settings to replace it.')
      })
    }
    if (token) {
      const secret = find('#settings-token')
      secret.value = token
      const reveal = find('[data-show]')
      const code = find('pre')
      const json = mcpConfig(location.origin, token)
      function display(visible) {
        secret.type = visible ? 'text' : 'password'
        reveal.textContent = visible ? 'Hide' : 'Reveal'
        reveal.setAttribute('aria-pressed', visible)
        code.textContent = visible ? json : mcpConfig(location.origin, '••••••••')
      }
      display(false)
      reveal.onclick = () => display(secret.type === 'password')
      copyWith(find('[data-token]'), token, secret)
      copyWith(find('[data-json]'), json, code)
    }
    if (!active) return
    find('[data-revoke]').onclick = () => confirmChange('revoke')
    function confirmChange(change) {
      show(
        change === 'revoke' ? 'Revoke token?' : 'Replace token?',
        `
        <p>All assistants using this token will immediately lose access to your account.</p>
        <button class="secondary" data-cancel>Keep token</button>
        <button class="settings-danger" data-confirm>Confirm ${change}</button>`,
      )
      find('[data-cancel]').onclick = () => assistant(token)
      const confirm = find('[data-confirm]')
      confirm.onclick = () => {
        if (change === 'replace') return issue(confirm)
        submit(confirm, async () => {
          await api('mcp/revoke', {})
          Object.assign(getMe(), { mcp_connected: false, mcp_expires_at: null })
          if (confirm.isConnected && dialog.open) assistant()
          toast('Assistant disconnected')
        })
      }
    }
  }

  function meter(budget, remaining) {
    const used = budget - remaining
    return `<div class="settings-meter">
      <div class="settings-row">
        <span>Group budget used <b>${fmt(used)} / ${fmt(budget)}</b></span>
        <strong>${fmt(remaining)} left</strong>
      </div>
      <progress aria-label="Group budget used" max="${budget}" value="${used}"></progress>
    </div>`
  }

  function refreshGroup() {
    const meterArea = find('[data-host-budget]')
    if (!meterArea || !dialog.open) return
    const { cart } = getMe()
    if (!cart.items.length || cart.restaurant !== meterArea.dataset.hostBudget) {
      dialog.close()
      return toast('Sharing ended because your cart changed.')
    }
    meterArea.innerHTML = meter(cart.budget, cart.budget - cart.total)
  }

  async function shareCart() {
    try {
      const { invite } = await api('group/create', {})
      const link = location.origin + '/#join=' + invite
      const { cart } = getMe()
      show(
        'Group order',
        `
        <strong>${escape(cart.restaurant)}</strong>
        <div data-host-budget="${escape(cart.restaurant)}" aria-live="polite">${meter(cart.budget, cart.budget - cart.total)}</div>
        <p>Anyone with this link can add dishes for 15 minutes. Only you can check out. A new link replaces the previous one.</p>
        <label>Invite link<input readonly value="${escape(link)}"></label>
        <button class="primary" data-copy>Copy link</button>
        <button class="secondary" data-stop>Stop sharing</button>`,
      )
      copyWith(find('[data-copy]'), link, find('input'))
      const stop = find('[data-stop]')
      stop.onclick = () =>
        submit(stop, async () => {
          await api('group/revoke', {})
          dialog.close()
          toast('Sharing stopped')
        })
    } catch (e) {
      toast(e.message)
    }
  }

  async function joinGroup() {
    const hash = new URLSearchParams(location.hash.slice(1))
    if (!hash.has('join')) return
    const invite = hash.get('join')
    hash.delete('join')
    history.replaceState(
      history.state,
      '',
      location.pathname + location.search + (hash.size ? '#' + hash : ''),
    )
    await groupMenu(invite)
  }

  function dishRow(dish) {
    const type = { veg: 'Veg', egg: 'Egg', nonveg: 'Non-veg' }[dish.veg_type]
    const name = escape(dish.name)
    const heat = ['No spice', 'Mild', 'Mild', 'Medium', 'Hot', 'Fiery'][dish.spice_level]
    return `<div class="settings-dish" data-dish="${escape(dish.id)}">
      <div class="settings-row">
        <strong>${name}</strong><b>${fmt(dish.price)}</b>
      </div>
      <div class="settings-tags">
        <span><i class="settings-mark ${escape(dish.veg_type)}" aria-hidden="true"></i> ${type}</span>
        ${dish.jain_friendly && dish.veg_type === 'veg' ? '<span class="settings-jain">Jain</span>' : ''}
        ${
          dish.allergens.length
            ? dish.allergens
                .map((key) => `<span class="settings-allergen">${escape(titleCase(key))}</span>`)
                .join('')
            : 'No listed allergens'
        }
      </div>
      <div class="settings-tags">
        <span>★ ${dish.rating}</span>
        <span>${dish.prep_minutes} min prep</span>
        <span aria-label="Spice ${dish.spice_level} out of 5">
          ${heat}<i class="settings-heat" aria-hidden="true">${'●'.repeat(dish.spice_level)}<i>${'○'.repeat(5 - dish.spice_level)}</i></i>
        </span>
      </div>
      <div class="settings-row">
        <div class="settings-stepper">
          <button aria-label="Decrease quantity of ${name}" data-minus>${icon('minus')}</button>
          <output aria-label="Quantity of ${name}"></output>
          <button aria-label="Increase quantity of ${name}" data-plus>${icon('plus')}</button>
        </div>
        <button class="primary" data-add></button>
      </div>
    </div>`
  }

  async function groupMenu(invite) {
    show('Group order', '<p role="status">Checking the group menu…</p>')
    const loading = find('[role=status]')
    const current = () => dialog.open && loading.isConnected
    const edit = () => preferences(null, null, () => groupMenu(invite))
    let menu
    try {
      menu = await api('group/menu', { invite })
    } catch (e) {
      if (!current()) return
      show(
        'Group order',
        `
        <p>${escape(e.message)}</p>
        ${
          e.status === 404
            ? '<p>Ask the host for a fresh invite.</p>'
            : '<button class="secondary" data-change>Change preferences</button><button class="primary" data-refresh>Retry</button>'
        }`,
      )
      if (find('[data-change]')) find('[data-change]').onclick = edit
      if (find('[data-refresh]')) find('[data-refresh]').onclick = () => groupMenu(invite)
      return
    }
    if (!current()) return
    const { venue, budget, remaining_budget, dishes } = menu
    show(
      'Group order',
      `
      <div>
        <div class="settings-row">
          <strong>${escape(menu.restaurant)}</strong>
          <span class="settings-tag">★ ${venue.rating}</span>
        </div>
        <p class="settings-note">${escape(venue.cuisine)} · ${'₹'.repeat(venue.price_band)} · Open ${escape(venue.open_hours)}</p>
      </div>
      <div data-meter>${meter(budget, remaining_budget)}</div>
      <p>Your preferences and the host’s limits apply. Only the host can check out. Menu labels can’t rule out cross-contact.</p>
      <div class="settings-row">
        <button class="secondary" data-change>Change preferences</button>
        <button class="secondary" data-refresh>Refresh</button>
      </div>
      ${dishes.length ? dishes.map(dishRow).join('') : '<p>No eligible dishes fit the remaining budget.</p>'}`,
    )
    const refresh = find('[data-refresh]')
    const change = find('[data-change]')
    refresh.onclick = () => groupMenu(invite)
    change.onclick = edit
    let remaining = remaining_budget
    const entries = view.querySelectorAll('[data-dish]')
    const rows = dishes.map((dish, index) => {
      const row = entries[index]
      const minus = row.querySelector('[data-minus]')
      const plus = row.querySelector('[data-plus]')
      const add = row.querySelector('[data-add]')
      const number = row.querySelector('output')
      let qty = 1
      minus.onclick = () => {
        qty--
        update()
      }
      plus.onclick = () => {
        qty++
        update()
      }
      function update(busy = false) {
        const max = Math.min(dish.max_quantity, Math.floor(remaining / dish.price))
        qty = Math.min(max, qty)
        number.textContent = qty
        minus.disabled = busy || qty <= 1
        plus.disabled = busy || qty >= max
        add.disabled = busy || !qty
        add.textContent = qty ? 'Add · ' + fmt(qty * dish.price) : 'Limit reached'
        add.setAttribute(
          'aria-label',
          qty ? 'Add ' + qty + ' × ' + dish.name + ' to group cart' : 'Limit reached',
        )
      }
      update()
      add.onclick = async () => {
        find('.settings-error').textContent = ''
        refresh.disabled = change.disabled = true
        rows.forEach((render) => render(true))
        try {
          const result = await api('group/add', { invite, dish_id: dish.id, quantity: qty })
          if (!dialog.open || !row.isConnected) return
          remaining = result.remaining_budget
          find('[data-meter]').innerHTML = meter(budget, remaining)
          toast(`Added ${qty} × ${dish.name}. ${fmt(remaining)} left.`)
          qty = 1
          // The server also accounts for portions already in the host's cart.
          const latest = await api('group/menu', { invite })
          if (!dialog.open || !row.isConnected) return
          remaining = latest.remaining_budget
          find('[data-meter]').innerHTML = meter(latest.budget, remaining)
          const limits = new Map(latest.dishes.map((d) => [d.id, d.max_quantity]))
          for (const item of dishes) item.max_quantity = limits.get(item.id) ?? 0
        } catch (e) {
          if (row.isConnected) report(e)
        } finally {
          refresh.disabled = change.disabled = false
          rows.forEach((render) => render())
          if (!add.disabled && dialog.open && row.isConnected) add.focus({ preventScroll: true })
        }
      }
      return update
    })
  }

  return { account, profile, quick, shareCart, joinGroup, connect, refreshGroup }
}
