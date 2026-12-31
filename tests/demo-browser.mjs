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
  for (const width of [320, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 810 } })
    page.setDefaultTimeout(9000)
    await page.goto(base)
    await page.click('#onboard .accept')
    await page.click('#demoMenu')
    await page.waitForSelector('#demoMenu[aria-pressed="true"]')
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
    await page.fill('#prompt', 'Burger and pizza')
    await page.click('#send')
    await page.getByRole('button', { name: 'Add meal', exact: true }).click()
    await page.waitForSelector('.quote .primary')
    assert.match(await page.locator('.reply').last().innerText(), /338/)
    await page.click('.quote .primary')
    await page.waitForSelector('[data-placed]')
    console.log('PASS demo meal', width)
    await page.close()
  }
} finally {
  await browser?.close()
  server.closeAllConnections()
  server.close()
}
