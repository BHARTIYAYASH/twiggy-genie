import assert from 'node:assert/strict'

// Browser speech APIs are simulated. The chat service, MCP, consent and DB are real.
export async function voiceChecks(page, base) {
  await page.addInitScript(() => {
    window.SpeechRecognition = class {
      start() {
        window.activeMic = this
        this.onstart?.()
      }
      abort() {
        this.onend?.()
      }
    }
    Object.defineProperty(window, 'speechSynthesis', {
      value: {
        cancel() {},
        speak(u) {
          window.lastSpoken = u.text
          window.lastVoice = u.lang
          queueMicrotask(() => u.onend?.())
        },
      },
    })
  })
  await page.goto(base)
  await page.waitForSelector('#diet b')
  await page.click('#onboard .accept')
  const start = async () => {
    await page.click('#mic')
    await page.click('#talkStart', { timeout: 3000 })
    await page.waitForSelector('#talkBar[data-mode="listening"]')
  }
  const hear = async (text) => {
    const response = page.waitForResponse((r) => r.url().endsWith('/api/chat'))
    await page.evaluate((transcript) => {
      const mic = window.activeMic
      mic.onresult({ results: [[{ transcript }]] })
      mic.onend()
    }, text)
    assert.equal((await response).status(), 200)
    await page.waitForSelector('#talkBar[data-mode="listening"]')
  }
  await start()
  await hear('order a light lunch')
  await page.waitForSelector('.quote .primary')
  const total = await page.locator('#talkHint').innerText()
  const amount = total.match(/₹([\d,]+)/)?.[1]
  assert.ok(amount, total)
  await hear('yes')
  assert.equal(await page.locator('[data-placed]').count(), 0)
  await hear('yes place order for ' + amount)
  await page.waitForSelector('[data-placed]')
  await hear('track my order')
  await page.click('#talkStop')
  assert.ok(await page.isHidden('#talkBar'))
  const count = await page.locator('.mine').count()
  await page.evaluate(() => window.activeMic.onresult({ results: [[{ transcript: 'order a dosa' }]] }))
  assert.equal(await page.locator('.mine').count(), count)
  await start()
  await page.evaluate(() => window.activeMic.onerror({ error: 'not-allowed' }))
  await page.waitForSelector('#talkBar', { state: 'hidden' })
  assert.ok(await page.isEnabled('#prompt'))
  await page.click('#languageButton')
  await page.click('#browseLanguages')
  await page.click('[data-locale="mr-IN"]')
  await page.click('#useSarvam')
  await start()
  assert.equal(await page.evaluate(() => window.activeMic.lang), 'mr-IN')
  await hear('मला जेवण दाखवा')
  assert.equal(await page.evaluate(() => window.lastVoice), 'mr-IN')
  await page.evaluate(() => window.activeMic.onresult({ results: [[{ transcript: 'ऐकणे थांबवा' }]] }))
  await page.waitForSelector('#talkBar', { state: 'hidden' })
}
