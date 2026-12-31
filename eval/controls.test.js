import test from 'node:test'
import assert from 'node:assert/strict'
import { verifyControl } from './controls.js'
test('a no-op and a missing second approval cannot earn positive control credit', () => {
  assert.throws(() => verifyControl(6, [{ reply: { kind: 'unavailable' } }]), /preview/)
  assert.throws(
    () => verifyControl(5, [{ reply: { kind: 'preview' } }, { reply: { kind: 'ordered' } }]),
    /second/,
  )
})
