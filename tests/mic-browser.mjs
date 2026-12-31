// Uses an isolated Chrome process with a virtual mic. No real microphone or provider calls.
import { createRequire } from 'node:module'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
import { app } from '../src/server.js'
import { prompts } from '../public/mic-check.js'

const { chromium } = createRequire(import.meta.url)('playwright')
const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const source = resolve(process.argv[2] || '.tmp/mic-dosa.wav')
assert.ok(existsSync(source), 'Pass the path to a synthetic speech WAV with a trailing pause.')
let calls = 0
const speech = {
  async hear(wav, locale) {
    assert.ok(wav.byteLength > 6444)
    calls++
    return {
      locale,
      message: calls === 1 ? 'Show me two dosas without peanuts.' : 'मला दोन डोसे दाखवा',
    }
  },
}
const server = app({ path: ':memory:', speech, translate: null, interpret: null }).listen(
  0,
  '127.0.0.1',
)
await once(server, 'listening')
let browser
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || (existsSync(chrome) ? chrome : undefined),
    args: [
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      '--use-file-for-fake-audio-capture=' + source,
    ],
  })
  const page = await browser.newPage({ viewport: { width: 320, height: 720 } })
  const errors = []
  const chats = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (r) => {
    if (r.url().endsWith('/api/chat')) chats.push(r.url())
  })
  page.setDefaultTimeout(15000)
  await page.goto('http://127.0.0.1:' + server.address().port)
  await page.waitForSelector('#diet b')
  await page.click('#onboard .accept')
  await page.click('#mic')
  await page.click('#micTest')
  assert.equal(await page.locator('#micLanguage option').count(), 24)
  for (const code of Object.keys(prompts)) {
    await page.selectOption('#micLanguage', code)
    assert.equal(await page.locator('#micCheck blockquote').textContent(), prompts[code])
    assert.ok(await page.locator('#micCheck').evaluate((d) => d.scrollWidth <= d.clientWidth))
  }
  assert.equal(calls, 0)
  await page.selectOption('#micLanguage', 'en-IN')
  await page.click('#micRecord')
  await page.waitForSelector('#micCheck [role=status]:has-text("Exact word match")')
  await page.selectOption('#micLanguage', 'mr-IN')
  await page.click('#micRecord')
  await page.waitForSelector('#micCheck [role=status]:has-text("word error rate")')
  await page.click('#micRecord')
  await page.waitForSelector('#micCheck [role=status]:has-text("Listening")')
  await page.keyboard.press('Escape')
  await page.waitForSelector('#micCheck', { state: 'hidden' })
  assert.equal(calls, 2)
  assert.deepEqual(chats, [])
  assert.deepEqual(errors, [])
  console.log(
    'PASS 24 prompts at 320px, synthetic WAV capture, mock transcript scoring, Escape, zero chat messages',
  )
} finally {
  await browser?.close()
  server.closeAllConnections()
  server.close()
}
