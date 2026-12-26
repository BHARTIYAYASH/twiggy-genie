// Optional integration suite. Install Playwright locally and run npm run browser.
import { createRequire } from 'node:module'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { app } from '../src/server.js'
import { existsSync, mkdirSync } from 'node:fs'
const { chromium } = createRequire(import.meta.url)('playwright')
const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const server = app({ path: ':memory:', stepMs: 30000 }).listen(0, '127.0.0.1')
await once(server, 'listening')
const base = 'http://127.0.0.1:' + server.address().port
let browser
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || (existsSync(chrome) ? chrome : undefined),
  })
  mkdirSync('.tmp', { recursive: true })
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
    [320, 720],
    [768, 900],
  ]) {
    const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.setDefaultTimeout(6500)
    await page.goto(base)
    const click = (sel) => page.locator(sel).first().click()
    const visible = (sel) => page.locator(sel).first().waitFor({ state: 'visible' })
    const check = async (label) => {
      await page.screenshot({ path: '.tmp/' + label + width + '.jpg', quality: 85 })
      const small = await page
        .locator('button:visible,summary:visible')
        .evaluateAll((nodes) =>
          nodes
            .filter((n) => n.offsetHeight < 44 || n.offsetWidth < 44)
            .map((n) => [n.id || n.className, n.offsetWidth, n.offsetHeight]),
        )
      assert.deepEqual(small, [], label + ' at ' + width + ': ' + JSON.stringify(small))
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width, label)
      assert.deepEqual(errors, [])
    }
    await visible('#diet b')
    await check('home')
    await click('#onboard .accept')
    await click('#suggestions button.idea')
    await visible('.quote .primary')
    await check('quote')
    await click('#home')
    await visible('#welcome')
    const say = async (text) => {
      await page.fill('#prompt', text)
      await click('#send')
      await visible('#messages .entry:last-child .reply:not(:empty)')
    }
    await say('yes')
    assert.equal(await page.locator('.quote').count(), 0)
    await click('#bag')
    await visible('#review')
    if (width < 1051) assert.equal(await page.locator('#drawer[open]').count(), 1)
    await check('cart')
    await click('#review')
    await visible('.quote .primary')
    await click('.quote .primary')
    await visible('[data-placed]')
    if (!(await page.locator('.track').count())) await click('#orders')
    await visible('.track')
    await check('orders')
    await click('#panel .close')
    await click('#home')
    if (existsSync('tests/settings-browser.mjs') && [1440, 390].includes(width)) {
      const { settingsChecks } = await import('./settings-browser.mjs')
      await settingsChecks(page)
    }
    await page.close()
    console.log('PASS', width)
  }
} finally {
  await browser?.close()
  server.closeAllConnections()
  server.close()
}
