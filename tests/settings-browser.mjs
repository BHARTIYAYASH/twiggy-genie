import assert from 'node:assert/strict'

// Run against an isolated local server with a fresh Playwright guest page.
export async function settingsChecks(page) {
  const base = new URL(page.url()).origin
  const api = async (route, data) => {
    const response = await page.request.fetch(base + '/api/' + route, {
      method: data ? 'POST' : 'GET',
      data,
    })
    assert.ok(response.ok(), route)
    return response.json()
  }
  const dialog = page.getByRole('dialog').last()
  const button = (name) => dialog.getByRole('button', { name, exact: true })
  const close = async () => {
    await page.keyboard.press('Escape')
    await page.locator('dialog.settings[open]').waitFor({ state: 'hidden' })
  }
  await api('profile', {
    city: 'Bengaluru',
    address: '17 Example Lane',
    lat: 12.9,
    lng: 77.5,
    diet: 'veg',
    budget: 2500,
  })
  await api('add_to_cart', { dish_id: 'D0001' })
  await page.reload()
  await page.locator('#location').filter({ hasText: 'Bengaluru' }).waitFor()
  await page.locator('#diet').click()
  assert.equal(await dialog.locator('input[name=address]').count(), 0)
  await dialog.getByRole('radio', { name: 'Jain' }).check()
  await dialog.getByText(/Mysore Masala Dosa/).waitFor()
  await dialog.getByText(/\d+ dishes fit/).waitFor()
  assert.equal((await api('me')).profile.diet, 'veg')
  await close()
  assert.ok(await page.locator('#diet').evaluate((el) => document.activeElement === el))
  await page.locator('#location').click()
  await dialog.locator('select[name=city]').selectOption('Pune')
  assert.equal(await dialog.locator('[name=address]').inputValue(), '17 Example Lane')
  await close()
  await page.locator('#budget').click()
  await button('₹500').click()
  assert.equal(await dialog.getByLabel('Budget in rupees').inputValue(), '500')
  await close()
  await page.locator('#allergens').click()
  await dialog.getByRole('checkbox', { name: 'Tree nut' }).check()
  assert.deepEqual((await api('me')).profile.allergens, [])
  await close()
  await page.context().grantPermissions(['geolocation'], { origin: base })
  await page.context().setGeolocation({ latitude: 12.97, longitude: 77.59 })
  await page.locator('#prefs').click()
  await dialog.getByRole('group', { name: /Exclude allergens/ }).waitFor()
  await button('Use GPS for ETA').click()
  await dialog.getByText(/current GPS location/).waitFor()
  await dialog.locator('[name=address]').fill('18 Example Lane')
  const save = page.waitForRequest((req) => new URL(req.url()).pathname === '/api/profile')
  await button('Save preferences').click()
  assert.ok(!('lat' in (await save).postDataJSON()))
  await dialog.waitFor({ state: 'hidden' })

  await page.locator('#bag').click()
  await page.locator('#share').click()
  const url = await dialog.getByLabel('Invite link').inputValue()
  const guest = await page
    .context()
    .browser()
    .newPage({ viewport: { width: 360, height: 760 } })
  try {
    await guest.request.post(base + '/api/guest', {
      data: { city: 'Bengaluru', diet: 'veg', budget: 2500 },
    })
    await guest.goto(url)
    const menu = guest.locator('dialog.settings[open]')
    const dish = menu.locator('[data-dish="D0003"]')
    await dish.waitFor()
    assert.equal(new URL(guest.url()).hash, '')
    assert.match(await dish.innerText(), /Tree nut/)
    assert.match(await dish.innerText(), /Jain/)
    assert.ok(await menu.evaluate((el) => el.scrollWidth <= el.clientWidth))
    await dish.getByRole('button', { name: /Increase/ }).click()
    await dish.getByRole('button', { name: /Add/ }).click()
    await menu.getByText('₹1,471 left', { exact: true }).waitFor()
    await dish.getByRole('button', { name: /Add/ }).click()
    await menu.getByText('₹1,128 left', { exact: true }).waitFor()
    assert.equal((await api('me')).cart.items.find((d) => d.id === 'D0003').quantity, 3)
    await dialog.getByText('₹1,128 left', { exact: true }).waitFor()
    assert.ok(
      await menu.getByText('₹1,128 left', { exact: true }).evaluate((el) => {
        const bounds = el.getBoundingClientRect()
        return bounds.top >= 0 && bounds.bottom <= innerHeight
      }),
    )
  } finally {
    await guest.close()
  }
  await button('Stop sharing').click()
  await page.waitForSelector('#share:focus')
  await page.reload()
  await page.locator('#location').filter({ hasText: 'Bengaluru' }).waitFor()
  await page.locator('#account').click()
  await dialog.getByText(/guest cart.*₹1,372/i).waitFor()
  await button('Create an account').click()
  await dialog.locator('[name=email]').fill('settings-' + Date.now() + '@example.org')
  await dialog.locator('[name=password]').fill('isolated test fixture')
  await button('Create account').click()
  await dialog.waitFor({ state: 'hidden' })
  await page.locator('#account').click()
  await button('Connect an assistant').click()
  await button('Create token').click()
  const secret = dialog.getByLabel('Bearer token', { exact: true })
  assert.equal(await secret.getAttribute('type'), 'password')
  const controls = dialog.locator('.settings-copy button')
  assert.ok(
    await controls.evaluateAll((buttons) =>
      buttons.every((b) => {
        const range = document.createRange()
        range.selectNodeContents(b)
        return b.offsetHeight >= 44 && range.getClientRects().length === 1
      }),
    ),
  )
  await button('Reveal').click()
  assert.equal(await secret.getAttribute('type'), 'text')
  await button('Hide').click()
  assert.equal(await secret.getAttribute('type'), 'password')
  // Never put a test credential on the system clipboard.
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (value) => {
          window.copied = value
        },
      },
    })
  })
  await button('Copy JSON').click()
  const config = await page.evaluate(() => JSON.parse(window.copied).mcpServers.twiggy)
  assert.equal(config.url, base + '/mcp')
  assert.ok(config.headers.Authorization === 'Bearer ' + (await secret.inputValue()))
  await close()
  await page.reload()
  await page.locator('#diet b').waitFor()
  await page.locator('#account').click()
  await dialog.getByRole('button', { name: /Connect an assistant/ }).click()
  await dialog.getByText(/Expires/).waitFor()
  assert.equal(await secret.count(), 0)
  await button('Revoke token').click()
  assert.ok((await api('me')).mcp_connected)
  await button('Confirm revoke').click()
  await button('Create token').waitFor()
  assert.equal((await api('me')).mcp_connected, false)
  assert.equal(await secret.count(), 0)
  await close()
  await page.locator('#account').click()
  await button('Sign out everywhere').click()
  await button('Cancel').click()
  assert.ok((await api('me')).email)
  await button('Sign out everywhere').click()
  await button('Sign out everywhere').click()
  await dialog.waitFor({ state: 'hidden' })
  await page.reload()
  await page.waitForSelector('#diet b')
  assert.equal((await api('me')).email, null)
}
