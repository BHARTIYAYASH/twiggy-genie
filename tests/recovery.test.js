import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtemp, readdir, rm, stat, truncate, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startRecovery } from '../src/recovery.js'

async function fixture(t, close) {
  const dir = await mkdtemp(join(tmpdir(), 'genie-recovery-'))
  t.after(() => {
    close?.()
    return rm(dir, { recursive: true, force: true })
  })
  const path = join(dir, 'orders.sqlite')
  return { dir, path, copy: path + '.recovery' }
}

function amount(path) {
  const db = new DatabaseSync(path, { readOnly: true })
  try {
    assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok')
    return db.prepare('SELECT total FROM orders').get().total
  } finally {
    db.close()
  }
}

test('recovery includes WAL writes, skips a fresh copy and rotates one verified file', async (t) => {
  let db
  const { path, dir, copy } = await fixture(t, () => db?.close())
  db = new DatabaseSync(path)
  db.exec('PRAGMA journal_mode=WAL; CREATE TABLE orders(total); INSERT INTO orders VALUES(300)')
  const stop = startRecovery(path)
  assert.equal(typeof stop, 'function')
  await stop()
  assert.equal(amount(copy), 300)
  if (process.platform !== 'win32') assert.equal((await stat(copy)).mode & 0o777, 0o600)
  db.exec('UPDATE orders SET total=400')
  await startRecovery(path)()
  assert.equal(amount(copy), 300)
  await utimes(copy, 1, 1)
  await startRecovery(path)()
  assert.equal(amount(copy), 400)
  assert.deepEqual((await readdir(dir)).filter((f) => f.includes('recovery')), ['orders.sqlite.recovery'])
})

test('missing, oversized or invalid sources never replace a good copy or reject startup', async (t) => {
  const { path, copy, dir } = await fixture(t)
  await startRecovery(path)()
  assert.deepEqual(await readdir(dir), [])
  const db = new DatabaseSync(path)
  db.exec('CREATE TABLE orders(total); INSERT INTO orders VALUES(300)')
  db.close()
  await startRecovery(path)()
  await utimes(copy, 1, 1)
  await truncate(path, 65 * 1024 * 1024)
  await startRecovery(path)()
  assert.equal(amount(copy), 300)
  await writeFile(path, 'damaged')
  await startRecovery(path)()
  assert.equal(amount(copy), 300)
  assert.equal((await readdir(dir)).length, 2)
})

test('the HTTP server starts recovery on its own database and stops it on close', async (t) => {
  const { app } = await import('../src/server.js')
  const { once } = await import('node:events')
  const { path } = await fixture(t)
  const events = []
  const server = app({
    path,
    recovery(file) {
      events.push(['start', file])
      return () => events.push(['stop', file])
    },
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  await new Promise(resolve => server.close(resolve))
  assert.deepEqual(events, [['start', path], ['stop', path]])
})
