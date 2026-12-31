import { DatabaseSync } from 'node:sqlite'
import { randomBytes, createHash, scrypt, timingSafeEqual, randomUUID } from 'node:crypto'
import { promisify } from 'node:util'
import { z } from 'zod'

export const cities = {
  Bengaluru: [12.9716, 77.5946],
  Mumbai: [19.076, 72.8777],
  Delhi: [28.6139, 77.209],
  Hyderabad: [17.385, 78.4867],
  Chennai: [13.0827, 80.2707],
  Pune: [18.5204, 73.8567],
}
export const diet = z.enum(['veg', 'jain', 'eggetarian', 'nonveg'])
export const allergens = z.array(z.string().trim().min(1).max(32)).max(20)
const aliases = {
  peanuts: 'peanut',
  moongphali: 'peanut',
  mungfali: 'peanut',
  peanuts_oil: 'peanut',
  peanut_oil: 'peanut',
  badam: 'tree_nut',
  kaju: 'tree_nut',
  almonds: 'tree_nut',
  cashews: 'tree_nut',
  walnut: 'tree_nut',
  walnuts: 'tree_nut',
  pistachio: 'tree_nut',
  pistachios: 'tree_nut',
  hazelnut: 'tree_nut',
  hazelnuts: 'tree_nut',
  prawn: 'shellfish',
  crab: 'shellfish',
  lobster: 'shellfish',
  shrimps: 'shellfish',
  soybeans: 'soy',
  milk_products: 'dairy',
  cheese: 'dairy',
  paneer: 'dairy',
  groundnut: 'peanut',
  groundnuts: 'peanut',
  milk: 'dairy',
  lactose: 'dairy',
  eggs: 'egg',
  wheat: 'gluten',
  soya: 'soy',
  soybean: 'soy',
  tree_nuts: 'tree_nut',
  almond: 'tree_nut',
  cashew: 'tree_nut',
  prawns: 'shellfish',
  shrimp: 'shellfish',
}
export function normalize(values) {
  return [
    ...new Set(
      values.flatMap((value) => {
        const key = value.toLowerCase().trim().replace(/[ -]+/g, '_')
        if (['nut', 'nuts'].includes(key)) return ['peanut', 'tree_nut']
        if (key === 'seafood') return ['shellfish', 'fish']
        return [Object.hasOwn(aliases, key) ? aliases[key] : key]
      }),
    ),
  ]
}
export const profileSchema = z
  .strictObject({
    diet,
    demo:z.boolean().optional(),
    allergens: allergens.default([]),
    city: z.enum(Object.keys(cities)),
    budget: z.int().min(1).max(100000).default(500),
    address: z.string().trim().min(1).max(240).optional(),
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
  })
  .transform((p) => {
    const [lat, lng] = cities[p.city]
    check((p.lat === undefined) === (p.lng === undefined), 'ADDRESS', 'Provide both coordinates.')
    return {
      ...p,
      address: p.address || p.city + ' city centre',
      lat: p.lat ?? lat,
      lng: p.lng ?? lng,
      allergens: normalize(p.allergens),
    }
  })
export class Problem extends Error {
  constructor(code, message, status = 400) {
    super(message)
    this.code = code
    this.status = status
  }
}
export function check(ok, code, message, status) {
  if (!ok) throw new Problem(code, message, status)
}
export const secret = () => randomBytes(32).toString('base64url')
export const digest = (token) => createHash('sha256').update(token).digest('hex')
export function database(path) {
  const db = new DatabaseSync(path)
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA foreign_keys=ON;
    PRAGMA busy_timeout=3000;
    CREATE TABLE IF NOT EXISTS users(
      id TEXT PRIMARY KEY, email TEXT UNIQUE, password TEXT, profile TEXT NOT NULL, created INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS sessions(
      hash TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users ON DELETE CASCADE, expires INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS sessions_by_owner ON sessions(owner);
    CREATE INDEX IF NOT EXISTS sessions_by_expiry ON sessions(expires);
    CREATE TABLE IF NOT EXISTS client_keys(
      owner TEXT PRIMARY KEY REFERENCES users ON DELETE CASCADE,
      hash TEXT UNIQUE NOT NULL REFERENCES sessions(hash) ON DELETE CASCADE
    ) STRICT;
    CREATE TABLE IF NOT EXISTS carts(
      owner TEXT PRIMARY KEY REFERENCES users ON DELETE CASCADE, revision INTEGER NOT NULL DEFAULT 0,
      lines TEXT NOT NULL DEFAULT '[]'
    ) STRICT;
    CREATE TABLE IF NOT EXISTS cart_rules(
      owner TEXT PRIMARY KEY REFERENCES carts ON DELETE CASCADE, rules TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS cart_limits(
      owner TEXT PRIMARY KEY REFERENCES carts ON DELETE CASCADE, amount INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS group_portions(
      id INTEGER PRIMARY KEY, owner TEXT NOT NULL REFERENCES carts ON DELETE CASCADE,
      guest TEXT NOT NULL REFERENCES users ON DELETE CASCADE, dish_id TEXT NOT NULL,
      quantity INTEGER NOT NULL CHECK(quantity BETWEEN 1 AND 50)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS group_by_cart ON group_portions(owner,guest);
    CREATE TABLE IF NOT EXISTS invitations(
      owner TEXT PRIMARY KEY REFERENCES carts ON DELETE CASCADE, hash TEXT UNIQUE NOT NULL,
      venue TEXT NOT NULL, expires INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS previews(
      owner TEXT PRIMARY KEY REFERENCES users ON DELETE CASCADE, hash TEXT UNIQUE NOT NULL,
      revision INTEGER NOT NULL, total INTEGER NOT NULL, expires INTEGER NOT NULL, challenged INTEGER NOT NULL DEFAULT 0
    ) STRICT;
    CREATE TABLE IF NOT EXISTS orders(
      id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users ON DELETE CASCADE,
      snapshot TEXT NOT NULL, created INTEGER NOT NULL, cancelled INTEGER
    ) STRICT;
    CREATE INDEX IF NOT EXISTS history ON orders(owner,created DESC);
  `)
  // SQL text is fixed by the application. User values are always parameters.
  const statements = new Map()
  function prepared(sql) {
    if (!statements.has(sql)) {
      if (statements.size === 128) statements.delete(statements.keys().next().value)
      statements.set(sql, db.prepare(sql))
    }
    return statements.get(sql)
  }
  const get = (sql, ...params) => prepared(sql).get(...params)
  const run = (sql, ...params) => prepared(sql).run(...params)
  const all = (sql, ...params) => prepared(sql).all(...params)
  function atomic(fn) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = fn()
      db.exec('COMMIT')
      return result
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }
  function session(owner) {
    const token = secret()
    run('INSERT INTO sessions VALUES(?,?,?)', digest(token), owner, Date.now() + 86400000)
    return token
  }
  function clientKey(id, issue) {
    return atomic(() => {
      run('DELETE FROM sessions WHERE hash=(SELECT hash FROM client_keys WHERE owner=?)', id)
      if (!issue) return { revoked: true }
      const token = session(id)
      run('INSERT INTO client_keys VALUES(?,?)', id, digest(token))
      return { token }
    })
  }
  function clientKeyStatus(id) {
    const key = get(
      'SELECT expires FROM client_keys JOIN sessions USING(hash, owner) WHERE owner=? AND expires>?',
      id,
      Date.now(),
    )
    return { active: !!key, expires_at: key ? new Date(key.expires).toISOString() : null }
  }
  function create(profile, email = null, password = null) {
    return atomic(() => {
      const id = randomUUID()
      check(
        !email || !get('SELECT 1 FROM users WHERE email=?', email),
        'ACCOUNT',
        'Unable to register this email.',
        409,
      )
      run(
        'INSERT INTO users VALUES(?,?,?,?,?)',
        id,
        email,
        password,
        JSON.stringify(profile),
        Date.now(),
      )
      run('INSERT INTO carts(owner) VALUES(?)', id)
      return session(id)
    })
  }
  function owner(token) {
    const row =
      token && get('SELECT owner FROM sessions WHERE hash=? AND expires>?', digest(token), Date.now())
    check(row, 'AUTH', 'Please sign in again.', 401)
    return row.owner
  }
  function profile(id) {
    return JSON.parse(get('SELECT profile FROM users WHERE id=?', id).profile)
  }
  function prune() {
    run('DELETE FROM sessions WHERE expires<=?', Date.now())
    run('DELETE FROM invitations WHERE expires<=?', Date.now())
    run('DELETE FROM users WHERE email IS NULL AND created<?', Date.now() - 86400000)
    run('DELETE FROM previews WHERE expires<=?', Date.now())
  }
  return {
    get,
    run,
    all,
    atomic,
    create,
    session,
    owner,
    profile,
    clientKey,
    clientKeyStatus,
    prune,
    close: () => db.close(),
  }
}
const derive = promisify(scrypt)
async function hash(password, salt) {
  return derive(password, salt, 64, { N: 131072, r: 8, p: 1, maxmem: 192 * 1024 * 1024 })
}
export async function signup(db, profile, email, password) {
  const salt = secret()
  const key = await hash(password, salt)
  return db.create(profile, email, salt + '.' + key.toString('hex'))
}
export async function login(db, email, password) {
  const user = db.get('SELECT id,password FROM users WHERE email=?', email)
  const [salt, expected] = user ? user.password.split('.') : [secret(), '00'.repeat(64)]
  const key = await hash(password, salt)
  check(
    timingSafeEqual(key, Buffer.from(expected, 'hex')) && user,
    'AUTH',
    'Email or password incorrect.',
    401,
  )
  return db.session(user.id)
}
