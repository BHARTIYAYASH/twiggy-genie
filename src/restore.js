import { closeSync, openSync } from 'node:fs'
import { database } from './db.js'
import { recover, withDatabase } from './checkpoint.js'
import { safeCode } from './supabase.js'

const destination = process.argv[2]
if (!destination?.endsWith('.sqlite')) throw new Error('Supply a new .sqlite path.')
try {
  closeSync(openSync(destination, 'wx', 0o600))
  const db = database(destination)
  try {
    await withDatabase(process.env, client => recover(client, db))
    if (db.get('PRAGMA integrity_check').integrity_check !== 'ok' ||
        db.all('PRAGMA foreign_key_check').length) throw new Error('Integrity check failed')
    console.log('Verified offline restore. Sign in again and review every open cart.')
  } finally {
    db.close()
  }
} catch (error) {
  console.error('Restore failed. Do not use the output file.', safeCode(error))
  process.exitCode = 1
}
