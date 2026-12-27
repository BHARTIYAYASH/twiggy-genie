import assert from 'node:assert/strict'
import test from 'node:test'
import { connection, checkDatabase } from '../src/supabase.js'

const ref = 'a'.repeat(20)
const settings = {
  SUPABASE_URL: 'https://' + ref + '.supabase.co',
  SUPABASE_DATABASE_URL: 'postgresql://postgres.' + ref +
    ':test%3A%40@aws-1-ap-south-1.pooler.supabase.com:5432/postgres?sslmode=disable',
}

test('pinned Supabase project and verified TLS for direct and pooler connections', () => {
  const config = connection(settings)
  assert.equal(config.ssl.rejectUnauthorized, true)
  assert.equal(config.password, 'test:@')
  assert.equal(config.connectionString, undefined)
  const direct = { ...settings, SUPABASE_DATABASE_URL: 'postgresql://postgres:abc@db.' + ref + '.supabase.co:5432/postgres' }
  assert.equal(connection(direct).host, 'db.' + ref + '.supabase.co')
  for (const value of [
    '', 'no credentials', settings.SUPABASE_DATABASE_URL.replace(ref, 'b'.repeat(20)),
    settings.SUPABASE_DATABASE_URL.replace('.com:', '.com.example:'),
    settings.SUPABASE_DATABASE_URL.replace(':5432/', ':2222/'),
  ]) {
    assert.throws(() => connection({ ...settings, SUPABASE_DATABASE_URL: value }))
  }
})

test('a direct password containing a slash stays bound to the intended project', () => {
  const raw = 'postgresql://postgres:/abc+$@db.' + ref + '.supabase.co:5432/postgres'
  const options = connection({ ...settings, SUPABASE_DATABASE_URL: raw })
  assert.equal(options.password, '/abc+$')
  assert.equal(options.host, 'db.' + ref + '.supabase.co')
  assert.throws(() => connection({ ...settings, SUPABASE_DATABASE_URL: raw.replace(ref, 'b'.repeat(20)) }))
})

test('a failed database preflight releases its client and never reports secret values', async () => {
  let closed = false
  const result = await checkDatabase(settings, () => ({
    async connect() { throw Object.assign(new Error('secret'), { code: '28P01' }) },
    async end() { closed = true },
  }))
  assert.deepEqual(result, { status: 'unavailable', code: '28P01' })
  assert.equal(closed, true)
  assert.deepEqual(await checkDatabase({}), { status: 'unavailable', code: 'CONFIG' })
})
