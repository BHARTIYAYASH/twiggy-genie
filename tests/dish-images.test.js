import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { once } from 'node:events'
import { dishImagePath, dishImagePaths, dishImageMarkup } from '../public/dish-images.js'
import rawDishes from '../data/dishes.json' with { type: 'json' }
import { specials } from '../src/demo.js'
import { app } from '../src/server.js'

const baseName = (name) => name.replace(/ \((Regular|Large|Special|Combo)\)$/, '')
const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-$/, '')
test('all 3,000 seed entries and demo dishes map to exact, distinct recipe images', () => {
  assert.equal(rawDishes.length, 3000)
  assert.equal(specials.length, 96)
  const all = [...rawDishes, ...specials]
  const names = new Set(all.map((dish) => baseName(dish.name)))
  const paths = new Set()
  for (const { name } of all) {
    const path = dishImagePath(name)
    assert.equal(path, '/dish-images/' + slug(baseName(name)) + '.webp', name)
    paths.add(path)
  }
  assert.equal(names.size, 62)
  assert.equal(paths.size, names.size)
  assert.deepEqual(new Set(dishImagePaths), paths)
  for (const path of paths) {
    const bytes = readFileSync(new URL('../public' + path, import.meta.url))
    assert.equal(bytes.subarray(0, 4).toString(), 'RIFF', path)
    assert.equal(bytes.subarray(8, 12).toString(), 'WEBP', path)
  }
})
test('not a category or substring fallback, and only approved variants share an image', () => {
  assert.equal(dishImagePath(' VADA   PAV (Special) '), '/dish-images/vada-pav.webp')
  assert.notEqual(dishImagePath('Vada Pav'), dishImagePath('Pani Puri'))
  assert.notEqual(dishImagePath('Gulab Jamun (Regular)'), dishImagePath('Chocolate Brownie'))
  assert.notEqual(dishImagePath('Paneer Biryani'), dishImagePath('Egg Biryani'))
  assert.notEqual(dishImagePath('Masala Dosa'), dishImagePath('Mysore Masala Dosa'))
  assert.equal(dishImagePath('Veg Thali (Coastal) (Combo)'), '/dish-images/veg-thali-coastal.webp')
  for (const name of ['Unknown dessert', 'Vada Pav Pizza', '../vada-pav', 'constructor', null, 'Vada Pav (Chicken)']) {
    assert.equal(dishImagePath(name), null)
    assert.match(dishImageMarkup(name), /Photo unavailable/)
  }
  assert.match(dishImageMarkup('Vada Pav'), /src="\/dish-images\/vada-pav.webp"/)
})
test('all dish images are served with the correct content type without authentication', async (t) => {
  const server = app({ path: ':memory:' }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => { server.closeAllConnections(); server.close() })
  const base = 'http://127.0.0.1:' + server.address().port
  const module = await fetch(base + '/dish-images.js')
  assert.equal(module.status, 200)
  for (const path of dishImagePaths) {
    const response = await fetch(base + path)
    assert.equal(response.status, 200, path)
    assert.equal(response.headers.get('content-type'), 'image/webp', path)
    const bytes = Buffer.from(await response.arrayBuffer())
    assert.equal(bytes.subarray(8, 12).toString(), 'WEBP', path)
  }
})
