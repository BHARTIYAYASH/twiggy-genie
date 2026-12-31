import assert from 'node:assert/strict'

export async function languageLayoutChecks(page) {
  const browser = page.locator('#languageBrowser')
  const list = page.locator('#languageList')
  const alignment = await list.evaluate((element) => {
    const search = document.querySelector('.languageFilter').getBoundingClientRect()
    const title = document.querySelector('#languageTitle').getBoundingClientRect()
    const items = [...element.querySelectorAll('button')]
    const cards = items.map((button) => button.getBoundingClientRect())
    return {
      aligned: Math.abs(search.left - cards[0].left) < 1 &&
        Math.abs(search.right - Math.max(...cards.map((card) => card.right))) < 1,
      headingCentered: Math.abs((title.left + title.right) / 2 - (search.left + search.right) / 2) < 1,
      clippedLabels: items.filter((button, index) =>
        [...button.querySelectorAll('strong, small')].some((label) => {
          const bounds = label.getBoundingClientRect()
          const card = cards[index]
          return bounds.top < card.top + 6 || bounds.bottom > card.bottom - 6 ||
            bounds.left < card.left + 6 || bounds.right > card.right - 6 ||
            label.scrollWidth > label.clientWidth + 1
        }),
      ).map((button) => button.dataset.locale),
      columns: cards.filter((card) => card.top === cards[0].top).length,
    }
  })
  assert.ok(alignment.aligned, 'search and cards share both edges')
  assert.ok(alignment.headingCentered, 'browse heading is centered between the navigation buttons')
  assert.deepEqual(alignment.clippedLabels, [], 'both labels fit inside each card')
  assert.equal(alignment.columns, page.viewportSize().width <= 400 ? 1 : 2)
  assert.ok(await browser.evaluate((element) => element.scrollHeight > element.clientHeight),
    'the list scrolls within the dialog')
  const search = page.locator('#languageSearch')
  const searchTop = (await search.boundingBox()).y
  await browser.evaluate((element) => { element.scrollTop = element.scrollHeight })
  assert.equal((await search.boundingBox()).y, searchTop, 'search stays in place as the list scrolls')
  assert.ok(await list.evaluate((element) => {
    const last = element.lastElementChild.getBoundingClientRect()
    const scrollport = element.closest('#languageBrowser').getBoundingClientRect()
    return last.bottom <= scrollport.bottom - 6
  }), 'the last card scrolls clear of the bottom edge')
}

export async function languageChecks(page) {
  await page.click('#languageButton', { timeout: 3500 })
  await page.waitForSelector('#languagePicker[open]')
  await page.click('#browseLanguages')
  assert.equal(await page.locator('[data-locale]').count(), 24)
  await languageLayoutChecks(page)
  await page.fill('#languageSearch', 'zzzzz')
  await page.waitForSelector('#noLanguageMatch')
  await page.keyboard.press('Escape')
  assert.ok(await page.locator('#browseLanguages').evaluate((b) => b === document.activeElement))
  await page.click('#browseLanguages')
  await page.fill('#languageSearch', 'தமிழ்')
  assert.equal(await page.locator('[data-locale]:visible').count(), 1)
  await page.click('[data-locale="ta-IN"]')
  assert.ok(await page.locator('#languagePicker').evaluate((d) => d.scrollWidth <= d.clientWidth))
  assert.ok(await page.locator('#useSarvam').evaluate((b) => b.getBoundingClientRect().bottom <= innerHeight))
  await page.keyboard.press('Escape')
  await page.click('#languageButton')
  assert.match(await page.locator('#browseLanguages').innerText(), /Auto/)
  await page.click('#browseLanguages')
  await page.fill('#languageSearch', 'tamil')
  await page.keyboard.press('Enter')
  await page.click('#useSarvam')
  assert.equal(await page.locator('#shortcuts button').first().innerText(), 'உணவுப் பட்டியல்')
  await page.locator('#shortcuts button').first().click()
  await page.waitForSelector('.options')
  await page.locator('.option button').first().click()
  await page.waitForSelector('.quote')
  assert.match(await page.locator('.quote .primary').innerText(), /ஆர்டரை உறுதி செய்/)
  await page.fill('#prompt', 'clear cart')
  await page.click('#send')
  await page.waitForSelector('#messages .entry:last-child .reply:not(:empty)')
  await page.click('#home')
  await page.click('#languageButton')
  await page.click('#browseLanguages')
  await page.click('[data-locale="mr-IN"]')
  await page.click('#useSarvam')
  assert.ok((await page.locator('#welcome h1').innerText()).includes('काय'))
  await page.fill('#prompt', 'मला जेवण दाखवा')
  await page.click('#send')
  await page.waitForSelector('.options')
  assert.equal(await page.locator('.reply').last().getAttribute('lang'), 'mr-IN')
  await page.locator('.option button').first().click()
  await page.waitForSelector('.quote')
  assert.match(await page.locator('.reply').last().innerText(), /एकूण/)
  assert.match(await page.locator('.quote .primary').innerText(), /हो/)
  await page.click('#languageButton')
  await page.click('#browseLanguages')
  await page.click('[data-locale="hi-IN"]')
  await page.click('#useSarvam')
  await page.fill('#prompt', 'कितना बाकी है?')
  await page.click('#send')
  await page.waitForSelector('#messages .entry:last-child .quote')
  assert.match(await page.locator('.reply').last().innerText(), /बाकी/)
  assert.equal(await page.locator('[data-placed]').count(), 0)
  await page.reload()
  await page.waitForSelector('#diet b')
  await page.waitForSelector('#welcome h1:has-text("क्या")')
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth === window.innerWidth))
}
