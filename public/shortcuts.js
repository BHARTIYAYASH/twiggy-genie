// India has one fixed offset. Calendar files use UTC to travel across devices.
const india = 330 * 60000
const meals = { Breakfast: '08:30', Lunch: '13:00', Snack: '17:00', Dinner: '20:00' }
export function shift(date, n) {
  const next = new Date(date + 'T00:00:00Z')
  next.setUTCDate(next.getUTCDate() + n)
  return next.toISOString().slice(0, 10)
}
export function week(now = new Date()) {
  const today = new Date(now.getTime() + india).toISOString().slice(0, 10)
  return Array.from({ length: 7 }, (_, i) => shift(today, i))
}
export function readPlan(raw, days) {
  let rows
  try {
    rows = JSON.parse(raw)
  } catch {
    return []
  }
  if (!Array.isArray(rows)) return []
  const unique = new Map()
  for (const row of rows) {
    if (
      !row ||
      !days.includes(row.date) ||
      !Object.hasOwn(meals, row.meal) ||
      typeof row.idea !== 'string' ||
      !row.idea.trim() ||
      row.idea.length > 180 ||
      !Number.isInteger(row.limit) ||
      row.limit < 1 ||
      row.limit > 100000 ||
      !/^([01]\d|2[0-3]):[0-5]\d$/.test(row.time)
    )
      continue
    const { date, meal, idea, time, limit } = row
    unique.set(date + meal, { date, meal, idea, time, limit })
  }
  return [...unique.values()].sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))
}
export function summary(rows) {
  const total = rows.reduce((sum, r) => sum + r.limit, 0)
  return {
    total,
    average: rows.length ? Math.round(total / rows.length) : 0,
    days: new Set(rows.map((r) => r.date)).size,
  }
}
const utc = (d) =>
  d
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d+Z/, 'Z')
export function calendar(rows, now = new Date()) {
  // Deliberately omit the free-text request, session identifiers and monetary limits.
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Twiggy Genie//Meals//EN',
    'CALSCALE:GREGORIAN',
  ]
  for (const { date, time, meal } of rows) {
    const start = new Date(date + 'T' + time + ':00+05:30')
    lines.push(
      'BEGIN:VEVENT',
      'UID:' + crypto.randomUUID() + '@twiggy.local',
      'DTSTAMP:' + utc(now),
      'DTSTART:' + utc(start),
      'DTEND:' + utc(new Date(start.getTime() + 30 * 60000)),
      'SUMMARY:Plan ' + meal.toLowerCase() + ' with Twiggy Genie',
      'END:VEVENT',
    )
  }
  return [...lines, 'END:VCALENDAR', ''].join('\r\n')
}
function download(data) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([data], { type: 'text/calendar;charset=utf-8' }))
  link.download = 'genie-week.ics'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}
function dayLabel(date, options = { weekday: 'short', day: 'numeric', month: 'short' }) {
  return new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', ...options }).format(
    new Date(date + 'T12:00:00Z'),
  )
}
const defaults = {
  speech: 'en-IN',
  speed: 1,
  large: false,
  still: false,
  contrast: false,
  read: false,
  enter: true,
}
export function assistPrefs() {
  try {
    const p = JSON.parse(localStorage.getItem('genie-access'))
    const out = { ...defaults }
    for (const k in defaults)
      if (typeof p?.[k] === 'boolean' && typeof defaults[k] === 'boolean') out[k] = p[k]
    if (['en-IN', 'hi-IN', 'mr-IN'].includes(p?.speech)) out.speech = p.speech
    if ([0.75, 1, 1.25, 1.5].includes(p?.speed)) out.speed = p.speed
    return out
  } catch {
    return { ...defaults }
  }
}
export function applyPrefs(opts = assistPrefs()) {
  for (const k of ['large', 'still', 'contrast'])
    document.documentElement.classList.toggle('genie-' + k, opts[k])
}
export function shortcuts({ getMe, prompt, resize, toast, icon, escape, fmt, speak }) {
  const d = document.createElement('dialog')
  d.id = 'routine'
  d.setAttribute('aria-labelledby', 'planTitle')
  document.body.append(d)
  let rows, days, key, editId, selected
  const find = (sel) => d.querySelector(sel)
  const field = (name) => find('#planForm').elements.namedItem(name)
  const id = (r) => r.date + r.meal
  function store(next) {
    const validated = readPlan(JSON.stringify(next), days)
    try {
      localStorage.setItem(key, JSON.stringify(validated))
    } catch {
      toast('Browser storage is unavailable. No plan changes saved.')
      return false
    }
    rows = validated
    return true
  }
  function fill(item) {
    editId = item ? id(item) : null
    field('date').value = item?.date || selected
    field('meal').value =
      item?.meal ||
      Object.keys(meals).find((meal) => !rows.some((r) => r.date === selected && r.meal === meal)) ||
      'Lunch'
    field('idea').value = item?.idea || ''
    field('time').value = item?.time || meals[field('meal').value]
    field('limit').value = item?.limit || getMe().profile.budget
    find('#saveMeal').textContent = item ? 'Update meal' : 'Save meal'
    find('#stopEditing').hidden = !item
  }
  function render() {
    const { total, average, days: count } = summary(rows)
    find('#planTotals').textContent = rows.length
      ? count + ' of 7 days · ' + fmt(total) + ' planned · ' + fmt(average) + ' average per meal'
      : 'Choose a day to plan your first meal.'
    find('#planDays').innerHTML = days
      .map((date, i) => {
        const day = rows.filter((r) => r.date === date)
        return (
          '<button data-day="' +
          date +
          '" aria-pressed="' +
          (date === selected) +
          '" aria-label="' +
          dayLabel(date) +
          ', ' +
          day.length +
          ' meals">' +
          (i ? dayLabel(date, { weekday: 'short' }) : 'Today') +
          '<strong>' +
          date.slice(-2) +
          '</strong><span>' +
          (day.length ? day.length + ' saved' : '—') +
          '</span></button>'
        )
      })
      .join('')
    const day = rows.filter((r) => r.date === selected)
    find('#planDay').textContent = dayLabel(selected) + ' · ' + fmt(summary(day).total)
    find('#planList').innerHTML =
      day
        .map(
          (r) =>
            '<article><div><strong>' +
            r.meal +
            ' · ' +
            r.time +
            ' IST</strong> · ' +
            fmt(r.limit) +
            (r.limit > getMe().profile.budget ? ' · Above profile budget' : '') +
            '</div><p>' +
            escape(r.idea) +
            '</p><div class="plan-actions">' +
            Object.entries({ draft: 'Use in chat', edit: 'Edit', copy: 'Copy to day', remove: 'Remove' })
              .map(
                ([act, label]) =>
                  '<button data-row="' + id(r) + '" data-act="' + act + '">' + label + '</button>',
              )
              .join('') +
            '</div></article>',
        )
        .join('') || '<p>No meals planned for this day.</p>'
    find('#exportWeek').disabled = find('#clearWeek').disabled = !rows.length
    find('#confirmClear').hidden = true
  }
  function useDraft(text) {
    if (prompt.value.trim() && prompt.value !== text && !window.confirm('Replace your current draft?'))
      return
    d.close()
    prompt.value = text
    resize()
    prompt.focus()
    toast('Review your draft, then send it to check current prices.')
  }
  function handleRow(r, act) {
    if (!r) return
    if (act === 'draft') {
      // Keep a lower typed cap and never auto-execute a saved message.
      const hasLimit = /₹|\d+\s*(?:rupees|rupaye)|\b(?:under|within|below|budget|max)\b/i.test(r.idea)
      if (
        hasLimit &&
        !window.confirm(
          'Your idea includes a limit. Check it against the planned ' +
            fmt(r.limit) +
            ' before sending.',
        )
      )
        return
      useDraft('Find ' + r.idea + (hasLimit ? '' : ' within ₹' + r.limit))
      return
    }
    if (act === 'remove') {
      if (!store(rows.filter((x) => id(r) !== id(x)))) return
      render()
      fill()
      return
    }
    fill(r)
    if (act === 'copy') {
      editId = null
      field('date').value =
        days.find((date) => !rows.some((x) => x.date === date && x.meal === r.meal)) || selected
      find('#saveMeal').textContent = 'Save copy'
      field('date').focus()
    } else field('idea').focus()
  }
  function editForm() {
    const form = find('#planForm')
    field('meal').onchange = () => (field('time').value = meals[field('meal').value])
    find('#stopEditing').onclick = () => fill()
    find('#suggestMeal').onchange = (e) => {
      if (e.target.value) field('idea').value = e.target.value
      e.target.value = ''
    }
    form.onsubmit = (e) => {
      e.preventDefault()
      const entry = Object.fromEntries(new FormData(form))
      entry.limit = Number(entry.limit)
      entry.idea = entry.idea.trim()
      if (!entry.idea) return toast('Please describe a meal.')
      const rest = rows.filter((r) => id(r) !== editId)
      if (rest.some((r) => id(r) === id(entry)))
        return toast('That slot already has a meal. Edit it or choose a different slot.')
      if (!store([...rest, entry])) return
      selected = entry.date
      render()
      fill()
      find('#planDay').focus()
    }
  }
  function access() {
    const area = find('#access')
    const opts = assistPrefs()
    for (const input of area.querySelectorAll('[name]')) {
      if (input.type === 'checkbox') input.checked = opts[input.name]
      else input.value = opts[input.name]
      input.onchange = () => {
        opts[input.name] =
          input.type === 'checkbox'
            ? input.checked
            : input.name === 'speed'
              ? Number(input.value)
              : input.value
        try {
          localStorage.setItem('genie-access', JSON.stringify(opts))
          applyPrefs(opts)
        } catch {
          toast('Could not save accessibility settings.')
        }
      }
    }
    find('#testSpeech').onclick = () => speak('Hello, I’m Genie. Review your meal before confirming.')
    find('#stopSpeech').onclick = () => window.speechSynthesis?.cancel()
    find('#accessReset').onclick = () => {
      localStorage.removeItem('genie-access')
      applyPrefs()
      access()
    }
  }
  function open() {
    if (d.open) return
    days = week()
    selected = days[0]
    key = 'genie-plan-' + getMe().storage_scope
    try {
      rows = readPlan(localStorage.getItem(key), days)
    } catch {
      rows = []
    }
    d.innerHTML =
      '<div class="plan-heading"><h2 id="planTitle">Your meal planner</h2><button id="closePlan" aria-label="Close planner">' +
      icon('close') +
      '</button></div>' +
      '<p>Plan the next seven days. Saved on this browser only. Nothing is ordered automatically.</p>' +
      '<details id="access"><summary>Voice & accessibility</summary><div class="plan-fields"><label>Dictation language<select name="speech"><option value="en-IN">English (India)</option><option value="hi-IN">Hindi</option><option value="mr-IN">Marathi</option></select></label><label>Read-aloud speed<select name="speed">' +
      [0.75, 1, 1.25, 1.5].map((x) => '<option value="' + x + '">' + x + '×</option>').join('') +
      '</select></label></div><p>Dictation depends on your browser. Review the text in English or Hinglish before sending.</p>' +
      Object.entries({
        read: 'Read replies aloud automatically',
        enter: 'Send with Enter',
        large: 'Larger chat text',
        contrast: 'Higher contrast',
        still: 'Reduce movement',
      })
        .map(
          ([k, v]) => '<label class="toggle"><input type="checkbox" name="' + k + '">' + v + '</label>',
        )
        .join('') +
      '<div class="plan-actions"><button id="testSpeech">Test voice</button><button id="stopSpeech">Stop speech</button><button id="accessReset">Restore defaults</button></div></details>' +
      '<p id="planTotals" role="status"></p><div id="planDays"></div><h3 id="planDay" tabindex="-1"></h3><div id="planList"></div>' +
      '<form id="planForm"><div class="plan-fields"><label>Day<select name="date">' +
      days.map((day) => '<option value="' + day + '">' + dayLabel(day) + '</option>').join('') +
      '</select></label><label>Meal<select name="meal">' +
      Object.keys(meals)
        .map((m) => '<option>' + m + '</option>')
        .join('') +
      '</select></label>' +
      '<label>Time in India<input type="time" name="time" required></label><label>Planned limit (₹)<input name="limit" type="number" required min="1" max="100000"></label></div>' +
      '<label>Meal idea<input name="idea" maxlength="180" required placeholder="A mild dosa" autocomplete="off"></label>' +
      '<select aria-label="Use a current suggestion" id="suggestMeal"><option value="">Use a current suggestion…</option>' +
      getMe()
        .ideas.filter((i) => !i.order)
        .map(
          (i) =>
            '<option value="' +
            escape(i.dish.name) +
            '">' +
            escape(i.dish.name) +
            ' · ' +
            fmt(i.dish.price) +
            '</option>',
        )
        .join('') +
      '</select>' +
      '<p>Save food ideas only. Keep personal details out of this browser.</p><div class="plan-actions"><button class="primary" id="saveMeal"></button><button type="button" id="stopEditing">Discard changes</button></div></form>' +
      '<div class="plan-actions"><button id="exportWeek">Export calendar</button><button id="clearWeek">Clear week</button></div><p>Calendar files include meal times only. Prices and availability are checked in chat.</p><button id="confirmClear" hidden>Delete all saved meals</button>'
    find('#closePlan').onclick = () => d.close()
    find('#planDays').onclick = (e) => {
      const day = e.target.closest('button')?.dataset.day
      if (day) {
        selected = day
        render()
        fill()
        find('[aria-pressed=true]').focus()
      }
    }
    find('#planList').onclick = (e) => {
      const { row, act } = e.target.closest('button')?.dataset || {}
      handleRow(
        rows.find((r) => id(r) === row),
        act,
      )
    }
    find('#exportWeek').onclick = () => download(calendar(rows))
    find('#clearWeek').onclick = () => {
      find('#confirmClear').hidden = false
      find('#confirmClear').focus()
    }
    find('#confirmClear').onclick = () => {
      if (store([])) {
        render()
        fill()
      }
    }
    access()
    editForm()
    render()
    fill()
    d.showModal()
  }
  return { open }
}
