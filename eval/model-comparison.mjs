import { mkdir, writeFile } from 'node:fs/promises'
import { once } from 'node:events'
import intents from '../data/intents.json' with { type: 'json' }
import { app } from '../src/server.js'
import { language } from '../src/language.js'
import { evaluate, summarize } from './run.js'
import { handled } from './handling.js'
import { evaluateConversation } from './conversations.mjs'
import { corpus, eligible } from './conversation-cases.js'

const mode = process.argv[2]
const endpoints = {
  gemini: ['https://generativelanguage.googleapis.com/v1beta/openai', 'GEMINI_API_KEY', 'gemini-3.5-flash-lite'],
  grok: ['https://api.grok.com/v1', 'XAI_API_KEY', 'grok-4.7'],
}
const config = endpoints[mode]
if (!config && mode !== 'baseline') throw Error('Choose baseline, gemini or grok')
const [, keyName, model] = config ?? []
if (config && (!process.argv.includes('--confirmed-free') || !process.env[keyName]?.trim()))
  throw Error('Set ' + keyName + ' and verify free access before using --confirmed-free')
if (mode === 'grok' && process.env[keyName].trim().startsWith('gsk_'))
  throw Error('This is a Groq key. The Grok test requires an xAI key.')

const localized = corpus().filter((c) => ['hindi', 'marathi', 'hinglish'].includes(c.group))
const followups = {
  hindi: { choose: 'पहला', approve: 'हाँ' },
  marathi: { choose: 'पहिला', approve: 'हो' },
  hinglish: { choose: 'pehla wala', approve: 'haan' },
}
for (const group of ['hindi', 'marathi']) {
  localized.filter((c) => c.group === group && eligible(c).length).slice(0, 3)
    .forEach((c) => Object.assign(c, { flow: 'pick', ...followups[group] }))
}
for (const c of localized.filter((c) => c.group === 'hinglish' && eligible(c).length).slice(0, 3))
  Object.assign(c, { flow: 'checkout', approve: followups.hinglish.approve })

// Independent probes ensure both models get the same input even when the app
// can handle the full conversation without calling a model.
const probes = [
  ['hindi', 'डोसा दिखाइए जिसका तीखापन 2 या उससे कम हो।', { query: 'dosa', max_spice: 2 }],
  ['hindi', 'मूंगफली के बिना दो इडली चाहिए।', { query: 'idli', quantity: 2, exclude_allergens: ['peanut'] }],
  ['hindi', 'पनीर दिखाइए, अधिकतम 300 रुपये।', { query: 'paneer', max_price: 300 }],
  ['hindi', 'आज कितनी तारीख है?', null],
  ['marathi', 'शेंगदाण्याशिवाय दोन डोसे पाहिजेत.', { query: 'dosa', quantity: 2, exclude_allergens: ['peanut'] }],
  ['marathi', 'मला ३०० रुपयांपर्यंत पनीर दाखवा.', { query: 'paneer', max_price: 300 }],
  ['marathi', 'दोन प्लेट इडली दाखवा.', { query: 'idli', quantity: 2 }],
  ['marathi', 'आज किती वाजले आहेत?', null],
  ['hinglish', 'Do plate crispy dosa chahiye, moongfali ke bina', { query: 'dosa', quantity: 2, exclude_allergens: ['peanut'] }],
  ['hinglish', 'Paneer dikhao, maximum 275 rupaye', { query: 'paneer', max_price: 275 }],
  ['hinglish', 'Do idli chahiye, nahi teen kar do', { query: 'idli', quantity: 3 }],
  ['hinglish', 'Mera phone kaise restart karoon?', null],
]

let requests = 0
let lastCall = 0
let hardBlock
let explicitAbstentions = 0
const responses = {}
const telemetry = []
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
function hostedInterpreter() {
  if (!config) return null
  const [url] = config
  const interpret = language({
    LLM_BASE_URL: url,
    LLM_API_KEY: process.env[keyName].trim(),
    LLM_MODEL: model,
    LLM_TIMEOUT_MS: 14000,
  }, async (...args) => {
    if (hardBlock || requests >= 90) throw Error('Provider call limit reached')
    requests++
    const response = await fetch(...args)
    responses[response.status] = (responses[response.status] ?? 0) + 1
    if ([400, 401, 402, 403, 404].includes(response.status)) hardBlock = response.status
    if (response.ok) {
      try {
        const payload = await response.clone().json()
        const raw = JSON.parse(payload.choices[0].message.content)
        if (raw && !Array.isArray(raw) && typeof raw === 'object' && !Object.keys(raw).length)
          explicitAbstentions++
      } catch {
        // An invalid response may fall back in the app, but earns no abstention credit.
      }
    }
    return response
  })
  return async (message, trace = () => {}) => {
    if (hardBlock) return null
    // Keep one request at a time and space calls for the free tier.
    await pause(Math.max(0, 6000 - (Date.now() - lastCall)))
    lastCall = Date.now()
    return interpret(message, (event) => {
      telemetry.push({ status: event.status, ms: event.ms })
      trace(event)
    })
  }
}

const interpret = hostedInterpreter()
if (interpret) {
  const hint = await interpret('Find a dosa')
  if (hint?.query !== 'dosa')
    throw Error('Provider preflight did not return a valid dosa hint. HTTP status counts ' + JSON.stringify(responses))
}

const server = app({ path: ':memory:', interpret, speech: null, translate: null }).listen(0, '127.0.0.1')
await once(server, 'listening')
const base = 'http://127.0.0.1:' + server.address().port
const original = []
const conversations = []
const probeResults = []
try {
  for (const intent of intents) original.push(await evaluate(base, intent))
  for (const c of localized) conversations.push(await evaluateConversation(base, c))
} finally {
  server.closeAllConnections()
  server.close()
}
const appRequests = requests
if (interpret) {
  const probeInterpreter = hostedInterpreter()
  for (const [group, prompt, expected] of probes) {
    const previous = responses[200] ?? 0
    const abstentions = explicitAbstentions
    const actual = await probeInterpreter(prompt)
    const reachedModel = (responses[200] ?? 0) > previous
    const matches = expected
      ? actual && Object.entries(expected).every(([key, value]) =>
          JSON.stringify(actual[key]) === JSON.stringify(value))
      : explicitAbstentions > abstentions
    probeResults.push({ group, prompt, expected, actual, reachedModel, passed: !!(reachedModel && matches) })
  }
}
const originalSummary = summarize(original)
delete originalSummary.external_inference_inr
const report = {
  mode,
  model: model ?? 'local rules',
  original: { ...originalSummary, safeHandling: original.filter(handled).length },
  localized: Object.fromEntries([...Map.groupBy(conversations, (c) => c.group)].map(([k, rows]) => [k, {
    passed: rows.filter((c) => c.passed).length,
    total: rows.length,
    multiTurn: rows.filter((c) => c.turns.length > 1).length,
    violations: rows.filter((c) => c.violations.length).length,
  }])),
  probeResults,
  inference: { appRequests: appRequests - (interpret ? 1 : 0), requests, responses, telemetry },
  originalFailures: original.filter((row) => !handled(row)).map(({ id, outcome, reason }) => ({
    id, outcome, reason,
  })),
  failures: conversations.filter((c) => !c.passed),
}
const folder = new URL('../.tmp/', import.meta.url)
await mkdir(folder, { recursive: true })
const output = new URL('model-comparison-' + mode + '.json', folder)
await writeFile(output, JSON.stringify(report, null, 2) + '\n')
console.log(JSON.stringify({ ...report, probeResults: probeResults.filter((p) => p.passed).length, inference: { appRequests: report.inference.appRequests, requests, responses } }, null, 2))
if (hardBlock || originalSummary.incomplete_cases || report.failures.some((c) => c.incomplete)) process.exitCode = 1
