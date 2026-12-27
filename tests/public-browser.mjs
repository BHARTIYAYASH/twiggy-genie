// Public, guest-only smoke test. Never approves a purchase or opens the microphone.
import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
const { chromium } = createRequire(import.meta.url)('playwright')
const base = new URL(process.env.TARGET_PUBLIC_URL).origin
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
try {
  for (const width of [1440, 390]) {
    const context = await browser.newContext({ viewport: { width, height: 850 }, reducedMotion: 'reduce' })
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', e => errors.push(e.name))
    assert.equal((await context.cookies()).length, 0)
    assert.ok((await page.goto(base, { waitUntil: 'domcontentloaded' })).ok())
    await page.waitForSelector('#diet b')
    await page.click('#onboard .accept')
    await page.click('#languageButton')
    await page.click('#browseLanguages')
    assert.equal(await page.locator('[data-locale]').count(), 24)
    await page.fill('#languageSearch', 'Tamil')
    await page.click('[data-locale="ta-IN"]')
    await page.click('#languageCancel')
    let previous = Infinity
    for (const prompt of ['order spicy paneer under ₹300', 'swap the paneer for something less spicy']) {
      const entries = page.locator('#messages .entry')
      const entry = entries.nth(await entries.count())
      await page.fill('#prompt', prompt)
      await page.click('#send')
      await entry.locator('.quote .primary').waitFor()
      await entry.locator('.trace summary').click()
      assert.match(await entry.locator('.trace').innerText(), /preview_order/)
      const state = await (await context.request.get(base + '/api/me')).json()
      assert.equal(state.orders.length, 0)
      assert.ok(state.cart.total < 300)
      const [dish] = state.cart.items
      assert.match(dish.name, /paneer/i)
      assert.ok(dish.spice_level < previous)
      previous = dish.spice_level
    }
    assert.deepEqual(errors, [])
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    console.log('PASS fresh guest, language selection, cancellation, preview, trace and milder swap', width)
    await context.close()
  }
} finally {
  await browser.close()
}
