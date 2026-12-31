

// Bind credentials to this project's direct endpoint or regional pooler.
// Parse individual fields so URI options cannot override TLS verification.
export function connection(env) {
  const project = new URL(env.SUPABASE_URL)
  // Some pasted direct URIs contain an unescaped slash before the host.
  const uri = env.SUPABASE_DATABASE_URL.replace(
    /^(postgres(?:ql)?:\/\/postgres:)([^@?#]+)(?=@db\.)/,
    (_, prefix, password) => prefix + password.replaceAll('/', '%2F'),
  )
  const url = new URL(uri)
  const ref = /^([a-z0-9]{20})\.supabase\.co$/.exec(project.hostname)?.[1]
  const user = decodeURIComponent(url.username)
  const password = decodeURIComponent(url.password)
  const direct = url.hostname === 'db.' + ref + '.supabase.co' && user === 'postgres'
  const pool = /^[a-z0-9-]+\.pooler\.supabase\.com$/.test(url.hostname) && user === 'postgres.' + ref
  if (!ref || project.protocol !== 'https:' || !password || !(direct || pool) ||
      !['postgresql:', 'postgres:'].includes(url.protocol) || !['', '5432', '6543'].includes(url.port) ||
      !['', '/', '/postgres'].includes(url.pathname) || url.hash) throw new Error('Invalid database settings')
  return {
    host: url.hostname, port: Number(url.port || 5432), user, password,
    database: 'postgres', application_name: 'twiggy-genie',
    ssl: { rejectUnauthorized: true, ...(env.SUPABASE_CA_PEM ? { ca: env.SUPABASE_CA_PEM } : {}) },
    connectionTimeoutMillis: 8000, query_timeout: 15000,
  }
}

export function safeCode(error) {
  const code = error?.code ?? error?.errors?.[0]?.code
  return /^(?:[0-9A-Z]{5}|ENETUNREACH|EHOSTUNREACH|ENOTFOUND|ECONNREFUSED|ETIMEDOUT|ECONNRESET|EAI_AGAIN|SELF_SIGNED_CERT_IN_CHAIN|UNABLE_TO_VERIFY_LEAF_SIGNATURE|CERT_HAS_EXPIRED)$/.test(code)
    ? code : 'UNAVAILABLE'
}

export async function checkDatabase(env, makeClient) {
  let client
  try {
    const options = connection(env)
    client = makeClient ? makeClient(options) : new (await import('pg')).Client(options)
    client.on?.('error', () => {})
    await client.connect()
    const { rows: [result] } = await client.query(
      "SELECT has_database_privilege(current_user, current_database(), 'CREATE') AS ready",
    )
    return result.ready ? { status: 'ready' } : { status: 'unavailable', code: 'PRIVILEGES' }
  } catch (error) {
    return { status: 'unavailable', code: client ? safeCode(error) : 'CONFIG' }
  } finally {
    if (client) await client.end().catch(() => {})
  }
}
