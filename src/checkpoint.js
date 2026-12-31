import { randomUUID } from 'node:crypto'
import { digest } from './db.js'
import { connection, safeCode } from './supabase.js'

// Foreign-key order and explicit columns for both stores. Retain SQLite rowids
// for tied timestamps and guest portion ordering. No SQL identifiers from data.
const columns = {
  users: 'id,email,password,profile,created',
  sessions: 'hash,owner,expires',
  client_keys: 'owner,hash',
  carts: 'owner,revision,lines',
  cart_rules: 'owner,rules',
  cart_limits: 'owner,amount',
  group_portions: 'id,owner,guest,dish_id,quantity',
  invitations: 'owner,hash,venue,expires',
  previews: 'owner,hash,revision,total,expires,challenged',
  orders: 'id,owner,snapshot,created,cancelled',
}
const tables = Object.keys(columns)
const cursor = `CREATE TABLE IF NOT EXISTS checkpoint_cursor(
  singleton INTEGER PRIMARY KEY CHECK(singleton=1), origin TEXT NOT NULL, generation INTEGER NOT NULL
) STRICT`

export function capture(db) {
  return db.atomic(() => {
    db.run(cursor)
    db.run('INSERT OR IGNORE INTO checkpoint_cursor VALUES(1,?,0)', randomUUID())
    db.run('UPDATE checkpoint_cursor SET generation=generation+1')
    const head = db.get('SELECT origin,generation FROM checkpoint_cursor')
    const data = {}
    for (const name of tables) {
      const fields = db.all('PRAGMA table_info(' + name + ')').map(c => c.name).join(',')
      if (fields !== columns[name]) throw new Error('Unsupported source schema')
      data[name] = db.all('SELECT rowid AS source_row,* FROM ' + name + ' ORDER BY rowid')
    }
    return { ...head, data }
  })
}

function fingerprint(data) {
  return digest(JSON.stringify(tables.map(name => {
    const keys = ['source_row', ...columns[name].split(',')]
    return data[name].map(row => keys.map(k => row[k]))
  })))
}

const initialize = `
    CREATE SCHEMA twiggy_genie_v1;
    REVOKE ALL ON SCHEMA twiggy_genie_v1 FROM PUBLIC;
    CREATE TABLE manifest(
      singleton BOOLEAN PRIMARY KEY CHECK(singleton), origin TEXT NOT NULL,
      generation BIGINT NOT NULL, checksum TEXT NOT NULL, verified_at TIMESTAMPTZ NOT NULL
    );
    CREATE TABLE users(
      source_row BIGINT UNIQUE NOT NULL,
      id TEXT PRIMARY KEY, email TEXT UNIQUE, password TEXT, profile TEXT NOT NULL, created BIGINT NOT NULL
    );
    CREATE TABLE sessions(
      source_row BIGINT UNIQUE NOT NULL,
      hash TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users ON DELETE CASCADE, expires BIGINT NOT NULL
    );
    CREATE TABLE client_keys(
      source_row BIGINT UNIQUE NOT NULL,
      owner TEXT PRIMARY KEY REFERENCES users ON DELETE CASCADE,
      hash TEXT UNIQUE NOT NULL REFERENCES sessions(hash) ON DELETE CASCADE
    );
    CREATE TABLE carts(
      source_row BIGINT UNIQUE NOT NULL,
      owner TEXT PRIMARY KEY REFERENCES users ON DELETE CASCADE, revision BIGINT NOT NULL DEFAULT 0,
      lines TEXT NOT NULL DEFAULT '[]'
    );
    CREATE TABLE cart_rules(
      source_row BIGINT UNIQUE NOT NULL,
      owner TEXT PRIMARY KEY REFERENCES carts ON DELETE CASCADE, rules TEXT NOT NULL
    );
    CREATE TABLE cart_limits(
      source_row BIGINT UNIQUE NOT NULL,
      owner TEXT PRIMARY KEY REFERENCES carts ON DELETE CASCADE, amount BIGINT NOT NULL
    );
    CREATE TABLE group_portions(
      source_row BIGINT UNIQUE NOT NULL,
      id BIGINT PRIMARY KEY, owner TEXT NOT NULL REFERENCES carts ON DELETE CASCADE,
      guest TEXT NOT NULL REFERENCES users ON DELETE CASCADE, dish_id TEXT NOT NULL,
      quantity BIGINT NOT NULL CHECK(quantity BETWEEN 1 AND 50)
    );
    CREATE TABLE invitations(
      source_row BIGINT UNIQUE NOT NULL,
      owner TEXT PRIMARY KEY REFERENCES carts ON DELETE CASCADE, hash TEXT UNIQUE NOT NULL,
      venue TEXT NOT NULL, expires BIGINT NOT NULL
    );
    CREATE TABLE previews(
      source_row BIGINT UNIQUE NOT NULL,
      owner TEXT PRIMARY KEY REFERENCES users ON DELETE CASCADE, hash TEXT UNIQUE NOT NULL,
      revision BIGINT NOT NULL, total BIGINT NOT NULL, expires BIGINT NOT NULL, challenged BIGINT NOT NULL DEFAULT 0
    );
    CREATE TABLE orders(
      source_row BIGINT UNIQUE NOT NULL,
      id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users ON DELETE CASCADE,
      snapshot TEXT NOT NULL, created BIGINT NOT NULL, cancelled BIGINT
    );
    REVOKE ALL ON ALL TABLES IN SCHEMA twiggy_genie_v1 FROM PUBLIC;
`

async function transaction(client, run) {
  await client.query('BEGIN')
  try {
    await client.query("SET LOCAL lock_timeout='4s'; SET LOCAL search_path=twiggy_genie_v1,pg_temp")
    await client.query('SELECT pg_advisory_xact_lock(7139921, 1)')
    const result = await run()
    await client.query('COMMIT')
    return result
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {})
    throw err
  }
}

async function readData(client) {
  const data = {}
  for (const name of tables) {
    const result = await client.query('SELECT row_to_json(t) AS item FROM ' + name + ' t ORDER BY source_row')
    data[name] = result.rows.map(r => r.item)
  }
  return data
}

async function verified(client, incoming) {
  const { rows: [head] } = await client.query('SELECT * FROM manifest WHERE singleton FOR UPDATE')
  if (!head || (incoming && (head.origin !== incoming.origin ||
      Number(head.generation) > incoming.generation))) throw new Error('Checkpoint conflict')
  const data = await readData(client)
  if (fingerprint(data) !== head.checksum) throw new Error('Unverified destination')
  return { head, data }
}

export async function publish(client, snapshot) {
  return transaction(client, async () => {
    const checksum = fingerprint(snapshot.data)
    const { rows: [schema] } = await client.query(
      "SELECT to_regnamespace('twiggy_genie_v1') IS NOT NULL AS present",
    )
    if (!schema.present) await client.query(initialize)
    const grants = await client.query(`
      SELECT 1 FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role')
        AND has_schema_privilege(oid,'twiggy_genie_v1','USAGE')`)
    if (grants.rowCount) throw new Error('Destination schema must be private')
    if (schema.present) {
      const { head } = await verified(client, snapshot)
      if (head.checksum === checksum) return
      if (Number(head.generation) === snapshot.generation) throw new Error('Reused generation')
      // Every relation is rooted at users through ON DELETE CASCADE.
      await client.query('DELETE FROM users')
    }
    for (const name of tables) {
      const rows = snapshot.data[name]
      for (let i = 0; i < rows.length; i += 200) {
        await client.query('INSERT INTO ' + name + ' SELECT * FROM jsonb_populate_recordset(NULL::' +
          name + ', $1::jsonb)', [JSON.stringify(rows.slice(i, i + 200))])
      }
    }
    if (fingerprint(await readData(client)) !== checksum) throw new Error('Copy mismatch')
    await client.query(`
      INSERT INTO manifest VALUES(true,$1,$2,$3,now())
      ON CONFLICT(singleton) DO UPDATE SET generation=excluded.generation,
        checksum=excluded.checksum, verified_at=excluded.verified_at`,
      [snapshot.origin, snapshot.generation, checksum])
  })
}

// Restore offline into a newly created database only. Never revive revoked access.
export async function recover(client, db) {
  const { head, data } = await transaction(client, () => verified(client))
  db.atomic(() => {
    db.run(cursor)
    if (db.get('SELECT 1 FROM checkpoint_cursor')) throw new Error('Existing checkpoint')
    for (const name of tables) {
      if (db.get('SELECT 1 FROM ' + name + ' LIMIT 1')) throw new Error('Destination occupied')
      if (['sessions', 'client_keys', 'invitations', 'previews'].includes(name)) continue
      const fields = columns[name].split(',')
      const names = name === 'group_portions' ? fields : ['rowid', ...fields]
      const sql = 'INSERT INTO ' + name + '(' + names.join(',') + ') VALUES(' + names.map(() => '?').join(',') + ')'
      for (const row of data[name]) db.run(sql, ...names.map(k => row[k === 'rowid' ? 'source_row' : k]))
    }
    db.run('INSERT INTO checkpoint_cursor VALUES(1,?,?)', head.origin, Number(head.generation))
  })
}

export async function withDatabase(env, run) {
  const { Client } = await import('pg')
  const client = new Client(connection(env))
  client.on('error', () => {})
  try {
    await client.connect()
    return await run(client)
  } finally {
    await client.end().catch(() => {})
  }
}

export function startCheckpoint(db, report) {
  let stopped = false, timer, previous
  async function sync() {
    try {
      const snapshot = capture(db)
      const checksum = fingerprint(snapshot.data)
      if (checksum !== previous) {
        await withDatabase(process.env, client => publish(client, snapshot))
        previous = checksum
        report({ status: 'verified', mode: 'replica', verified_at: new Date().toISOString() })
      }
    } catch (error) {
      report({ status: 'unavailable', mode: 'replica', code: safeCode(error) })
      previous = undefined
    }
    if (!stopped) timer = setTimeout(sync, 300000).unref()
  }
  timer = setTimeout(sync, 250).unref()
  return () => { stopped = true; clearTimeout(timer) }
}
