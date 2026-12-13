import assert from 'node:assert/strict'
import { gzipSync, gunzipSync } from 'node:zlib'
import { createRegionalGaugeTransport } from '../server/regionalGaugeTransport.js'
import { createRegionalOverviewReader, REGION_CACHE_KEY } from '../server/regionalOverviewCache.js'
import { createGaugeDetailLoader } from '../public/js/regional-gauge-detail.js'

const row = { id: 'gauge-0', name_th: 'สถานีฝน', name_en: null, name: 'สถานีฝน', lat: 20.43000001, lng: 99.8,
  observed_at: '2026-12-12T00:00:00.123Z', start_at: '2026-12-11T23:00:00.123Z',
  expires_at: '2026-12-12T01:30:00.123Z', precipitation_mm: 0, interval_hours: 1 }
let now = Date.parse(row.observed_at), builds = 0
let stored
const db = { kvGet: key => (assert.equal(key, REGION_CACHE_KEY), stored), kvSet: (_, value) => { stored = value } }
const read = createRegionalOverviewReader(db, () => {
  builds++
  return { generated_at: new Date(now).toISOString(), regional_wind: {}, fires: {}, observations: [],
    rain_gauges: { available: true, status: 'available', source_id: 'thaiwater_rain', points: [row] } }
}, () => now)
const transport = createRegionalGaugeTransport(read.peek)
assert.equal(transport.detail('a'.repeat(32)), null)
assert.equal(builds, 0)
const full = await read()
const slim = transport.summary(full)
const token = slim.rain_gauges.generation
assert.equal(full.rain_gauges.points[0], row)
assert.ok(!('points' in slim.rain_gauges))
assert.equal(slim.rain_gauges.status, 'deferred')
assert.equal(transport.summary({ ...await read() }).rain_gauges.generation, token)
const detail = transport.detail(token)
assert.equal(transport.detail(token), detail)
assert.deepEqual(gunzipSync(detail.gz), Buffer.from(detail.body))
assert.deepEqual(detail.gz, gzipSync(detail.body))
assert.equal(transport.encodedSummary({ ...full }), transport.encodedSummary(full))
const retained = { ...full, overview_status: 'refresh_failed' }
assert.notEqual(transport.encodedSummary(retained), transport.encodedSummary(full))
assert.equal(JSON.parse(transport.encodedSummary(retained).body).overview_status, 'refresh_failed')

let calls = 0, rotations = 0
let resolvePending
let state = []
const loader = createGaugeDetailLoader({
  fetcher: async (url, options) => {
    assert.match(url, /^\/api\/region\/gauges\?generation=[a-f0-9]{32}$/)
    assert.equal(options.cache, 'no-store')
    calls++
    return new Promise(resolve => { resolvePending = resolve })
  },
  onChange: () => state.push(loader.status()),
  onRotation: () => { rotations++ },
})
loader.update(slim.rain_gauges)
assert.equal(calls, 0, 'selection and initial update do no gauge I/O')
const pendingA = loader.open()
await loader.open()
assert.equal(calls, 1)
resolvePending(new Response(detail.body))
await pendingA
assert.deepEqual(loader.receipt().points, [row])
assert.deepEqual(state, ['loading', 'ready'])
await loader.open()
assert.equal(calls, 1)

const other = 'b'.repeat(32)
const newest = 'c'.repeat(32)
loader.update({ ...slim.rain_gauges, generation: other })
const pendingB = loader.open()
const oldResolve = resolvePending
loader.update({ ...slim.rain_gauges, generation: newest })
const pendingC = loader.open()
oldResolve(new Response(detail.body))
await pendingB
assert.equal(loader.status(), 'loading')
assert.equal(loader.receipt(), null)
resolvePending(new Response(null, { status: 409 }))
await pendingC
assert.equal(loader.status(), 'rotated')
assert.equal(rotations, 1)
await loader.open()
assert.equal(calls, 3)
const retry = loader.open(true)
resolvePending(new Response(null, { status: 503 }))
await retry
assert.equal(loader.status(), 'error')
assert.equal(rotations, 1)

now += 20 * 60_000
assert.equal(transport.detail(token), null)
assert.equal(builds, 1, 'an expired detail never initiates refresh')
const changed = transport.summary(await read())
assert.notEqual(changed.rain_gauges.generation, token)
assert.equal(transport.detail(token), null)
assert.equal(builds, 2)
console.log('PASS snapshot-only gauge detail, no classic shape change, zero and millisecond parity, coalescing, stale and late responses')
