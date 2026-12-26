import { fork, execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { resolve } from 'node:path'
import { mkdir, rename, writeFile, stat } from 'node:fs/promises'
import { createWriteStream, createReadStream } from 'node:fs'
import { createHash } from 'node:crypto'
import { pipeline } from 'node:stream/promises'

const model = 'qwen2.5-0.5b-instruct-q4_k_m.gguf'
const hash = '74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db'
const runtime = resolve('.tmp', 'qwen')
const target = resolve(runtime, model)
const version = '3.22.4'
async function verify(file) {
  const sha = createHash('sha256')
  for await (const part of createReadStream(file)) sha.update(part)
  if (sha.digest('hex') !== hash) throw Error('Model integrity mismatch')
}
async function prepare() {
  await mkdir(runtime, { recursive: true })
  if (!(await stat(target).catch(() => null))) {
    const r = await fetch(
      'https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/main/' + model,
      { signal: AbortSignal.timeout(120000) },
    )
    if (!r.ok) throw Error('Model download HTTP ' + r.status)
    await pipeline(r.body, createWriteStream(target + '.part'))
    await verify(target + '.part')
    await rename(target + '.part', target)
  } else await verify(target)
  // Optional, isolated CPU runtime. No npm lifecycle scripts, no CUDA packages.
  const binary =
    '@node-llama-cpp/' + (process.platform === 'win32' ? 'win' : process.platform) + '-' + process.arch
  await writeFile(
    resolve(runtime, 'package.json'),
    JSON.stringify({
      private: true,
      type: 'module',
      dependencies: { 'node-llama-cpp': version, [binary]: version },
    }),
  )
  await promisify(execFile)(
    process.platform === 'win32' ? 'npm.cmd' : 'npm',
    ['install', '--omit=optional', '--no-fund', '--no-audit', '--ignore-scripts'],
    { cwd: runtime, timeout: 120000, shell: process.platform === 'win32' },
  )
}
// Keep native inference off the commerce event loop. A timeout kills the entire
// worker and clears its context. Only one inference is admitted at a time.
export function localWorker() {
  let child,
    idle,
    status = 'preparing'
  prepare().then(
    () => {
      status = 'ready'
      console.log('Local language runtime ready')
    },
    (e) => {
      status = 'unavailable'
      console.error(
        'Optional language runtime unavailable',
        e.code || 'download',
        String(e.message).split('\n')[0].slice(0, 120),
      )
    },
  )
  function close() {
    clearTimeout(idle)
    child?.kill()
    child = undefined
  }
  function predict(text, signal) {
    if (status !== 'ready') return null
    clearTimeout(idle)
    child ??= fork(new URL('./qwen-worker.js', import.meta.url), [runtime, target], {
      env: { PATH: process.env.PATH, HOME: runtime, NODE_LLAMA_CPP_SKIP_DOWNLOAD: 'true' },
      execArgv: [],
      stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
    })
    const proc = child
    return new Promise((resolve) => {
      function clean() {
        signal.removeEventListener('abort', failed)
        proc.off('exit', failed)
        proc.off('error', failed)
        proc.off('message', done)
      }
      function failed() {
        clean()
        close()
        resolve(null)
      }
      function done(result) {
        clean()
        idle = setTimeout(close, 60000).unref()
        resolve(result)
      }
      signal.addEventListener('abort', failed, { once: true })
      proc.once('exit', failed)
      proc.once('error', failed)
      proc.once('message', done)
      proc.send(text)
    })
  }
  return { close, predict, status: () => status }
}
