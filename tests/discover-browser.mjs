import assert from 'node:assert/strict'
import { dishImagePath } from '../public/dish-images.js'

export async function discoverChecks(page) {
  const click = (selector) => page.locator(selector).first().click()
  const dialog = page.locator('#discover')
  const check = async () => {
    assert.equal(
      await dialog.evaluate((d) =>
        [d, ...d.querySelectorAll('.meal-scroll')].every((e) => e.scrollWidth <= e.clientWidth),
      ),
      true,
    )
    assert.deepEqual(
      await dialog
        .locator('button:visible,input:visible,select:visible,summary:visible')
        .evaluateAll((all) =>
          all.filter((el) => el.offsetWidth < 44 || el.offsetHeight < 44).map((el) => el.outerHTML),
        ),
      [],
    )
  }
  await click('#exploreMeals')
  const photos = dialog.locator('.meal-card')
  await photos.first().waitFor()
  for (const card of await photos.all()) {
    const name = await card.locator('h3').textContent()
    const image = card.locator('img[data-dish-photo]')
    assert.equal(await image.getAttribute('src'), dishImagePath(name), name)
  }
  await photos.first().locator('img[data-dish-photo]').evaluate((img) => img.decode())
  await page.locator('#mealSearch').fill('nothing-at-all-xyz')
  await page.getByText('No matching dishes').waitFor()
  await click('#mealReset')
  assert.equal(
    await page.locator('#mealFilters').evaluate((el) => getComputedStyle(el).whiteSpace),
    'nowrap',
  )
  await click('#mealPlan')
  await click('#mealSuggest')
  assert.equal(await dialog.locator('[data-minus]').count(), 2)
  await click('#mealClear')
  await click('#mealBrowse')
  await click('#mealFilters')
  await check()
  await page.locator('#mealBudget').fill('1')
  await page.getByText('No matching dishes').waitFor()
  await page.locator('#mealBudget').fill('500')
  await click('#mealFilters')
  await check()
  await click('#discover [data-pin]')
  await page.locator('#discover [data-pin]').nth(1).click()
  await click('#mealCompare')
  assert.equal(await dialog.locator('[data-pin]').count(), 2)
  await check()
  await click('#discover [data-pick]')
  await click('#mealPlan')
  await check()
  assert.equal(await dialog.locator('[data-minus]').count(), 1)
  assert.equal(await page.locator('.quote').count(), 0)
  await click('#mealAdd')
  await dialog.waitFor({ state: 'hidden' })
  const { cart } = await page.evaluate(() => fetch('/api/me').then((r) => r.json()))
  assert.equal(cart.items.length, 1)
  assert.ok(cart.total <= 500)
  assert.equal(await page.locator('.quote').count(), 0)
}
