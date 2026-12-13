import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { createServer, get, Agent } from 'node:http'
import { once } from 'node:events'
import { monitorEventLoopDelay, performance } from 'node:perf_hooks'
import { gunzipSync } from 'node:zlib'
import { buildRoutes } from '../server/api.js'
import { allProvinces } from '../server/provinces.js'
import { REGION_CACHE_KEY } from '../server/regionalOverviewCache.js'
import { WIND_KEY, WIND_POINTS } from '../server/sources/regional-wind.js'
import { REGIONAL_AQ_KEY, REGIONAL_AQ_POINTS } from '../server/sources/regional-aq.js'
import { PROVINCE_HOURLY_WEATHER_KEY } from '../server/sources/province-hourly-weather.js'

const [snapshot, asOf = '2026-12-12T03:17:00+07:00'] = process.argv.slice(2)
if (!snapshot || !Number.isFinite(Date.parse(asOf))) throw Error('Provide a read-only backup path and timestamp')
const disk = new DatabaseSync(snapshot, { readOnly: true })
const HOUR = 3_600_000
const now = Date.parse(asOf), hour = Math.floor(now / HOUR) * HOUR
const iso = time => new Date(time).toISOString()
const frames = length => Array.from({ length }, (_, index) => ({ index, time: iso(hour + index * HOUR) }))
let seed = 10089
const random = max => Math.round(((seed = Math.imul(1_664_525, seed) + 1_013_904_223 | 0) >>> 0) / 2 ** 32 * max * 100) / 100
const values = (length, max) => Array.from({ length }, () => random(max))
const windFixture = JSON.stringify({ fetched_at: iso(now), grid_degrees: 6, points: WIND_POINTS.map(p => ({
  ...p, model_lat: p.lat, model_lng: p.lng, hours: frames(24).map(f => ({
    time: f.time, surface: [random(40), random(360)], aloft: [random(65), random(360)], rain_mm: random(10),
  })),
})) })
const borderFixture = JSON.stringify({ schema_version: 1, fetched_at: iso(now), frames: frames(66),
  points: REGIONAL_AQ_POINTS.map(p => ({ ...p, model_lat: p.lat, model_lng: p.lng, values: values(66, 100) })) })
const weatherFixture = JSON.stringify({ schema_version: 1, fetched_at: iso(now), frames: frames(72),
  byCode: Object.fromEntries(allProvinces().map(p => [p.province_code, {
    lat: p.lat, lng: p.lng, precipitation_mm: values(72, 30), precipitation_probability: values(72, 100),
    wind_speed_10m: values(72, 50), wind_direction_10m: values(72, 360),
  }])) })

let api, cache, reads, builds, fixture
const db = {
  all(sql, ...args) { reads++; return disk.prepare(sql).all(...args) },
  get(sql, ...args) { reads++; return disk.prepare(sql).get(...args) },
  kvGet(key) { return cache.has(key) ? cache.get(key) : this.get('SELECT value FROM kv WHERE key=?', key)?.value },
  kvSet(key, data) { assert.equal(key, REGION_CACHE_KEY); cache.set(key, data); builds++ },
}
function reset({ wind = false, border = false, weather = false } = {}) {
  reads = 0
  builds = 0
  cache = new Map([[REGION_CACHE_KEY, null]])
  if (wind) cache.set(WIND_KEY, windFixture)
  if (border) cache.set(REGIONAL_AQ_KEY, borderFixture)
  if (weather) cache.set(PROVINCE_HOURLY_WEATHER_KEY, weatherFixture)
  api = buildRoutes({ db, regionalDependencies: { clock: () => now, border, hourlyWeather: weather,
    singapore: async () => ({ available: false, fetched_at: null, readings: [] }) } })
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL('http://127.0.0.1' + req.url)
    const handler = api['GET ' + url.pathname]
    if (!handler) return res.writeHead(404).end()
    await handler(req, res, url)
  } catch { res.writeHead(500).end() }
})
const agent = new Agent({ keepAlive: true })
const full = '/api/region', slim = full + '?view=haze-v1'
function request(path, encoding = 'gzip') {
  const start = performance.now()
  return new Promise((resolve, reject) => {
    const req = get({ host: '127.0.0.1', port: server.address().port, path, agent,
      headers: { 'Accept-Encoding': encoding } }, res => {
      const chunks = []
      res.on('data', chunk => chunks.push(chunk))
      res.on('error', reject)
      res.on('end', () => resolve({ ms: performance.now() - start, code: res.statusCode, headers: res.headers,
        body: Buffer.concat(chunks), header_bytes: res.rawHeaders.join('\r\n').length }))
    })
    req.on('error', reject)
  })
}
const decoded = res => JSON.parse(res.headers['content-encoding'] === 'gzip' ? gunzipSync(res.body) : res.body)
const round = x => +x.toFixed(2)
const stats = values => {
  const sorted = values.toSorted((a, b) => a - b)
  return Object.fromEntries([50, 95].map(p => ['p' + p, round(sorted[Math.ceil(p / 100 * sorted.length) - 1])]))
}
async function latency(route, parallel, encoding, cold) {
  const delays = monitorEventLoopDelay({ resolution: 2 })
  delays.enable()
  const cpu = process.cpuUsage()
  let peakRss = 0, highReads = 0, highBuilds = 0
  const samples = [], batches = cold ? 20 : Math.ceil(100 / parallel)
  if (!cold) { reset(fixture); await request(route, encoding); reads = builds = 0 }
  for (let i = 0; i < batches; i++) {
    if (cold) reset(fixture)
    const results = await Promise.all(Array.from({ length: cold ? parallel : Math.min(parallel, 100 - i * parallel) },
      () => request(route, encoding)))
    for (const result of results) {
      assert.equal(result.code, 200)
      samples.push(result.ms)
    }
    highReads = Math.max(highReads, reads)
    highBuilds = Math.max(highBuilds, builds)
    peakRss = Math.max(peakRss, process.memoryUsage.rss())
  }
  delays.disable()
  const use = process.cpuUsage(cpu)
  return { ...stats(samples), n: samples.length, queries: highReads, rebuilds: highBuilds,
    event_loop_p95_ms: round(delays.percentile(95) / 1e6), cpu_ms: round((use.user + use.system) / 1000),
    observed_peak_rss_mib: round(peakRss / (1024 * 1024)) }
}
try {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const sizes = []
  for (fixture of [{}, { wind: true }, { wind: true, border: true }, { wind: true, weather: true }, { wind: true, border: true, weather: true }]) {
    reset(fixture)
    const [all, summary, identity] = await Promise.all([request(full), request(slim), request(slim, 'identity')])
    const classic = decoded(all), projected = decoded(summary)
    const { rain_gauges: gauge, ...core } = classic
    const { rain_gauges: meta, ...core2 } = projected
    assert.deepEqual(core2, core)
    assert.deepEqual(decoded(identity), projected)
    const detail = await request(full + '/gauges?generation=' + meta.generation)
    assert.equal(detail.code, 200)
    assert.equal(decoded(detail).points.length, gauge.points.length)
    assert.equal((await request(full + '/gauges?generation=' + 'a'.repeat(32))).code, 409)
    assert.equal((await request(full + '/gauges?generation=invalid')).code, 400)
    sizes.push({ fixture: { ...fixture }, stations: classic.observations.length, gauges: gauge.points.length,
      full_gzip: all.body.length, summary_gzip: summary.body.length, summary_raw: identity.body.length,
      detail_gzip: detail.body.length, opened_gzip: summary.body.length + detail.body.length,
      summary_headers: summary.header_bytes, decoded_json_bytes: Buffer.byteLength(JSON.stringify(projected)),
      reduction: round(1 - summary.body.length / all.body.length) })
  }
  const performanceResults = {}
  fixture = {}
  if (!process.env.AIRDASH_HAZE_SIZE_ONLY) for (const encoding of ['gzip', 'identity']) {
    for (const concurrency of [1, 8]) for (const [mode, route] of [['full', full], ['summary', slim]]) {
      performanceResults[`${encoding} ${concurrency} ${mode}`] = {
        warm: await latency(route, concurrency, encoding, false),
        cold: await latency(route, concurrency, encoding, true),
      }
    }
  }
  const archive = sizes[0], wind = sizes[1], both = sizes.at(-1)
  const gates = { archived_bytes: archive.summary_gzip <= 55_000 && archive.summary_raw <= 500_000 && archive.opened_gzip <= 125_000,
    wind_bytes: wind.reduction >= 0.3, both_pilots_bytes: both.summary_gzip <= 160_000 }
  console.log(JSON.stringify({ sizes, performance: performanceResults, gates }, null, 2))
} finally {
  agent.destroy()
  server.close()
  disk.close()
}
