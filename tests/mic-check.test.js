import { test } from 'node:test'
import assert from 'node:assert/strict'
import { recognitionStats, prompts } from '../public/mic-check.js'
import { languages } from '../src/translation.js'

test('all 22 languages, English and Hinglish have independent microphone prompts', () => {
  for (const code of [...Object.keys(languages), 'en-IN', 'hinglish']) {
    const sample = prompts[code]
    assert.ok(sample, code)
    assert.equal(recognitionStats(sample, sample).errors, 0)
  }
})

test('voice check preserves negation, quantity and script, ignores punctuation and digit styles', () => {
  assert.deepEqual(recognitionStats('दो डोसे ३०० में।', 'दो डोसे 300 में'), { words: 4, errors: 0 })
  assert.equal(recognitionStats('No peanuts!', 'peanuts').errors, 1)
  assert.equal(recognitionStats('TWO DOSAS', 'two spicy dosas').errors, 1)
  assert.equal(recognitionStats('Two dosas', 'Three dosas').errors, 1)
  assert.equal(recognitionStats('दोन डोसे', 'तीन डोसे').errors, 1)
  assert.equal(recognitionStats('एक', 'एक दो तीन').errors, 2)
})
