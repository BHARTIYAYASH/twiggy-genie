import { DatabaseSync, backup } from 'node:sqlite'
import { open, rename, rm, stat, statfs } from 'node:fs/promises'
import { Worker, workerData, isMainThread } from 'node:worker_threads'

const day = 86400000
const MiB = 1024 * 1024

async function metadata(path) {
  try {
    return await stat(path)
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
}

async function snapshot(path) {
  const copy = path + '.recovery'
  const stage = copy + '.tmp'
  const clean = async () => {
    for (const suffix of ['', '-journal', '-wal', '-shm']) await rm(stage + suffix, { force: true })
  }
  // One writer per volume. Remove staging files from an interrupted attempt.
  await clean()
  const size = (await stat(path)).size + ((await metadata(path + '-wal'))?.size ?? 0)
  const fs = await statfs(path)
  if (!size || size > 64 * MiB || fs.bavail * fs.bsize < size + 32 * MiB) return
  try {
    await (await open(stage, 'wx', 0o600)).close()
    const source = new DatabaseSync(path, { readOnly: true })
    try {
      await backup(source, stage)
    } finally {
      source.close()
    }
    const check = new DatabaseSync(stage)
    try {
      check.exec('PRAGMA journal_mode=DELETE')
      if (check.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok') return
    } finally {
      check.close()
    }
    await rename(stage, copy)
  } finally {
    await clean()
  }
}

// Keep synchronous SQLite verification away from the HTTP event loop.
if (!isMainThread && workerData?.genieRecovery) {
  snapshot(workerData.genieRecovery).catch(() => console.warn('Recovery copy was skipped.'))
}

export function startRecovery(path) {
  let timer, running, stopped = false
  async function refresh() {
    let delay = day
    try {
      const existing = await metadata(path + '.recovery')
      if (existing && Date.now() < existing.mtimeMs + day) {
        delay = Math.min(day, Math.max(1, existing.mtimeMs + day - Date.now()))
        return
      }
      await new Promise((resolve) => {
        const worker = new Worker(new URL(import.meta.url), { workerData: { genieRecovery: path } })
        worker.on('error', () => console.warn('Recovery worker failed.'))
        worker.once('exit', resolve)
      })
    } catch {
      console.warn('Recovery worker unavailable.')
    } finally {
      if (!stopped) timer = setTimeout(() => { running = refresh() }, delay).unref()
    }
  }
  running = refresh()
  return () => {
    stopped = true
    clearTimeout(timer)
    return running
  }
}
