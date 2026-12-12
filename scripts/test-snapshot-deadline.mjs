import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createLiveReader } from '../public/js/liveRead.js'
const main = readFileSync(new URL('../public/js/main.js', import.meta.url), 'utf8')
const proxy = readFileSync(new URL('../functions/api/[[path]].js', import.meta.url), 'utf8')
const timeout = source => Number(source.match(/const SNAPSHOT_TIMEOUT_MS = ([\d_]+)/)[1].replaceAll('_', ''))
assert.ok(timeout(main) >= 2 * timeout(proxy) + 5000, 'client allows both upstream attempts and fallback transfer')
assert.ok(/timeout: SNAPSHOT_TIMEOUT_MS/.test(main) && /setTimeout\(reveal, 6000\)/.test(main))
const fetchOriginal = globalThis.fetch
const timeoutOriginal = AbortSignal.timeout
let requested
try {
  AbortSignal.timeout = ms => { requested = ms; return timeoutOriginal(ms) }
  globalThis.fetch = async () => Response.json({ now: '2026-12-13T00:00:00Z' })
  const reader = createLiveReader({ url: '/api/snapshot', timeout: timeout(main),
    generation: body => body.now, accepts: () => true, paint() {} })
  await reader.refresh()
  assert.equal(requested, timeout(main))
} finally { AbortSignal.timeout = timeoutOriginal; globalThis.fetch = fetchOriginal }
console.log('PASS coalesced snapshot request permits edge fallback and keeps early escape')
