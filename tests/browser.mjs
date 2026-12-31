// Optional integration suite. Install Playwright locally and run npm run browser.
import { createRequire } from 'node:module'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { dishImagePath } from '../public/dish-images.js'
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
    if ([390, 1440].includes(width)) {
      const { voiceChecks } = await import('./voice-browser.mjs')
      const voicePage = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' })
      voicePage.setDefaultTimeout(10000)
      try {
        await voiceChecks(voicePage, base)
      } finally {
        await voicePage.close()
      }
    }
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
    const me = await page.evaluate(() => fetch('/api/me').then((r) => r.json()))
    const ideas = me.ideas.filter((i) => !i.order || !me.cart.items.length).slice(0, 4)
    const images = page.locator('#suggestions img[data-dish-photo]')
    assert.equal(await images.count(), ideas.length)
    for (const [index, idea] of ideas.entries()) {
      const photo = images.nth(index)
      assert.equal(await photo.getAttribute('src'), dishImagePath(idea.dish.name))
      await photo.evaluate((img) => { img.loading = 'eager'; return img.decode() })
    }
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
    const { discoverChecks } = await import('./discover-browser.mjs')
    const { moneyChecks } = await import('./money-browser.mjs')
    const { languageChecks } = await import('./languages-browser.mjs')
    for (const task of [cartSafetyChecks, languageChecks, planChecks, discoverChecks, moneyChecks]) {
      const fresh = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' })
      fresh.on('pageerror', (e) => errors.push(e.message))
      fresh.on('response', (r) => {
        if (r.status() >= 500) errors.push(r.url() + ' ' + r.status())
      })
      fresh.setDefaultTimeout(14000)
      try {
        await fresh.goto(base)
        await fresh.waitForSelector('#diet b')
        await task(fresh)
        assert.deepEqual(errors, [])
      } finally {
        await fresh.close()
      }
    }
    console.log('PASS', width)
  }
} finally {
  await browser?.close()
  server.closeAllConnections()
  server.close()
}

async function cartSafetyChecks(page) {
  const say = async text => {
    await page.fill('#prompt', text)
    await page.click('#send')
    await page.waitForSelector('#messages .entry:last-child .reply:not(:empty)')
    await page.waitForSelector('#send:enabled')
  }
  await say('order spicy paneer under ₹300')
  await page.waitForSelector('.quote .primary')
  if (await page.isVisible('#drawer[open] .close')) await page.click('#drawer[open] .close')
  await say('Actually I am allergic to dairy. Is my current cart safe?')
  await page.waitForSelector('#messages .entry:last-child .reply:has-text("Checkout blocked")')
  assert.equal(await page.locator('.quote .primary:enabled').count(), 0)
  if (!(await page.isVisible('#review'))) await page.click('#bag')
  await page.waitForSelector('#review:disabled')
  assert.match(await page.innerText('#panel .pay'), /dairy/i)
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
}

async function planChecks(page) {
  await page.click('#planner')
  await page.waitForSelector('#routine[open]')
  await page.fill('#planForm [name=idea]', 'mild dosa')
  await page.click('#saveMeal')
  await page.waitForSelector('[data-act=draft]')
  assert.equal(await page.locator('#routine').evaluate((d) => d.scrollWidth <= d.clientWidth), true)
  const download = page.waitForEvent('download')
  await page.click('#exportWeek')
  assert.equal((await download).suggestedFilename(), 'genie-week.ics')
  await page.keyboard.press('Escape')
  await page.reload()
  await page.waitForSelector('#diet b')
  await page.click('#planner')
  await page.click('#access summary')
  await page.check('#access [name=large]')
  await page.click('[data-act=draft]')
  assert.equal(await page.inputValue('#prompt'), 'Find mild dosa within ₹500')
  assert.equal(await page.locator('#count').textContent(), '0')
  assert.equal(await page.locator('html.genie-large').count(), 1)
}
