import { test } from 'node:test'
import { app } from '../src/server.js'
import { smoke } from './client.js'
test('official TypeScript SDK can use all eight tools', async (t) => {
  const server = app({ path: ':memory:' })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  await smoke('http://127.0.0.1:' + server.address().port)
})
