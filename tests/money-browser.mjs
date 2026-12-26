import assert from 'node:assert/strict'
export async function moneyChecks(page) {
  const dialog = page.locator('#money')
  const check = async () => {
    assert.ok(
      await dialog.evaluate(
        (el) =>
          el.scrollWidth <= el.clientWidth &&
          [...el.querySelectorAll('button, input, select, summary')]
            .filter((n) => n.offsetWidth)
            .every((n) => n.offsetWidth >= 44 && n.offsetHeight >= 44),
      ),
    )
  }
  const me = async () => (await page.request.get(new URL('/api/me', page.url()).href)).json()
  const post = async (name, data) => {
    const res = await page.request.post(new URL('/api/' + name, page.url()).href, { data })
    assert.ok(res.ok(), await res.text())
    return res.json()
  }
  const guest = await me()
  await page.click('#spending')
  await dialog.getByText('No orders yet').waitFor()
  await check()
  await page.click('#money-limits')
  await page.fill('#money-target', '1000')
  await page.click('#money-save')
  await dialog.getByText(/₹1,000 left of/).waitFor()
  await check()
  await page.click('#money-close')
  await page.click('#spending')
  await page.click('#money-limits')
  assert.equal(await page.inputValue('#money-target'), '1000')
  assert.equal(
    await page.evaluate((scope) => localStorage.getItem('twiggy.monthly.' + scope), guest.storage_scope),
    '1000',
  )
  await page.click('#money-clear')
  assert.equal(
    await page.evaluate((scope) => localStorage.getItem('twiggy.monthly.' + scope), guest.storage_scope),
    null,
  )
  await page.click('#money-split')
  await dialog.getByText('Your cart is empty').waitFor()
  const bill = await post('add_to_cart', { dish_id: guest.ideas[0].dish.id })
  await page.selectOption('#money-guests', '3')
  await page.selectOption('#money-mode', 'items')
  await page.click('#money-pick-0-1')
  assert.equal(
    await page.locator('#money-share-1').innerText(),
    '₹' + bill.total.toLocaleString('en-IN'),
  )
  await page.fill('#money-cap', '1')
  await dialog
    .getByText(/over cap/)
    .first()
    .waitFor()
  await check()
  const current = await me()
  assert.equal(current.cart.revision, bill.revision)
  assert.equal(current.orders.length, 0)
  const { confirmation_id } = await post('preview_order', {})
  await post('place_order', { confirmation_id })
  await dialog.getByText('Your cart is empty').waitFor()
  await page.click('#money-history')
  await page.fill('#money-search', 'xyzzy-not-food')
  await dialog.getByText('No matching orders').waitFor()
  await page.click('#money-reset')
  await dialog.locator('summary[data-receipt]').first().click()
  await check()
  const downloaded = page.waitForEvent('download')
  await page.click('#money-download-0')
  assert.equal((await downloaded).suggestedFilename(), 'twiggy-receipt.txt')
  await page.click('#money-resplit-0')
  await page.waitForSelector('#money-guests')
  await check()
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  assert.equal(await page.evaluate(() => document.activeElement.id), 'spending')
}
