import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Client } from 'pg'
import { commerce } from '../src/commerce.js'
import { database, profileSchema } from '../src/db.js'
import { capture, publish, recover } from '../src/checkpoint.js'

test('PostgreSQL preserves every relation, rejects conflicts and rolls back partial copies', async t => {
  const client = new Client({ host: '127.0.0.1', port: 5432, database: 'twiggy_test', user: 'postgres' })
  await client.connect()
  t.after(() => client.end())
  const db = database(':memory:')
  t.after(() => db.close())
  const profile = profileSchema.parse({ city: 'Bengaluru', diet: 'veg', budget: 1500 })
  const token = db.create(profile, 'test@example.invalid', 'test-hash')
  const owner = db.owner(token)
  const guest = db.owner(db.create(profile))
  db.clientKey(owner, true)
  const service = commerce(db, { now: () => 1000000000000 })
  const call = (name, args = {}) => service.invoke(owner, name, args)
  const add = () => call('add_to_cart', { dish_id: 'D0001', max_total: 1200, diet: 'veg' })
  const ids = []
  for (let i = 0; i < 2; i++) {
    add()
    const { confirmation_id } = call('preview_order')
    ids.push(call('place_order', { confirmation_id }).order_id)
  }
  call('cancel_order', { order_id: ids[0] })
  add()
  const { invite } = service.group(owner, 'create', {})
  service.group(guest, 'add', { invite, dish_id: 'D0001', quantity: 1 })
  call('preview_order')
  const one = capture(db)
  for (const rows of Object.values(one.data)) assert.ok(rows.length)
  await publish(client, one)
  await publish(client, one)

  const restored = database(':memory:')
  t.after(() => restored.close())
  await recover(client, restored)
  const replica = commerce(restored, { now: () => 1000000000000 })
  assert.deepEqual(replica.cart(owner), service.cart(owner))
  assert.deepEqual(replica.history(owner), service.history(owner))
  assert.equal(replica.history(owner)[0].order_id, ids[1])
  assert.throws(() => restored.owner(token))
  assert.equal(restored.all('SELECT * FROM previews').length, 0)
  await assert.rejects(recover(client, restored))
  add()
  const two = capture(db)
  const broken = structuredClone(two)
  broken.data.orders[0].owner = 'missing'
  await assert.rejects(publish(client, broken), { code: '23503' })
  await assert.rejects(publish(client, { ...two, origin: 'foreign' }))
  await publish(client, one)
  await publish(client, two)
  await assert.rejects(publish(client, one))
  await client.query('UPDATE twiggy_genie_v1.carts SET revision=99')
  await assert.rejects(publish(client, capture(db)))
  const { rows } = await client.query('SELECT revision FROM twiggy_genie_v1.carts')
  assert.ok(rows.every(r => Number(r.revision) === 99))
})
