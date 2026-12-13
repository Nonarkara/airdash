import assert from 'node:assert/strict'
import { mock } from 'node:test'
import { setImmediate as turn } from 'node:timers/promises'
import { gzipSync } from 'node:zlib'
import { buildRoutes } from '../server/api.js'
import { openDb } from '../server/db.js'
import { forecastBias } from '../server/forecastBias.js'
import { forecastDates } from '../server/forecastDays.js'
import { HOUR_MS, isoTime, PM_UNIT } from '../server/hazeEvidence.js'
import { pollutionOutlook, provincePollutionHours } from '../server/pollutionOutlook.js'
import { allProvinces } from '../server/provinces.js'
import { createRegionalHazeOverviewReader } from '../server/regionalOverview.js'
import { REGION_CACHE_KEY } from '../server/regionalOverviewCache.js'
import { createScheduler } from '../server/scheduler.js'
import openmeteo from '../server/sources/openmeteo.js'
import { CAMS_HOURLY_KEY } from '../server/sources/openmeteo-aq.js'
import { parseProvinceHourlyWeather, provinceHourlyWeather, PROVINCE_HOURLY_WEATHER_KEY } from '../server/sources/province-hourly-weather.js'
import { createRegionalAQSource, parseRegionalAQ, regionalAQ, REGIONAL_AQ_KEY, REGIONAL_AQ_POINTS } from '../server/sources/regional-aq.js'
import { WIND_KEY } from '../server/sources/regional-wind.js'
import { probeHazeProvider, providerContract } from './check-haze-provider.mjs'
import { providerBudget } from './haze-provider-budget.mjs'

let now = Date.parse('2026-12-11T20:17:00Z') // Synthetic equivalent of the snapshot clock.
mock.timers.enable({ apis: ['Date'], now })
const realFetch = globalThis.fetch
globalThis.fetch = () => assert.fail('unexpected network')
const db = openDb(':memory:')
const clock = () => now
const setClock = next => { now = next; mock.timers.setTime(now) }

function pilotFixture(at) {
  const start = Math.floor(at / HOUR_MS) * 3600
  return REGIONAL_AQ_POINTS.map(({ lat, lng }, index) => ({
    latitude: lat + 0.1, longitude: lng - 0.1, location_id: index, utc_offset_seconds: 0,
    hourly_units: { time: 'unixtime', pm2_5: PM_UNIT },
    hourly: {
      time: Array.from({ length: 66 }, (_, slot) => start + 3600 * slot),
      pm2_5: Array.from({ length: 66 }, (_, slot) => slot === 2 ? null : slot + index),
    },
  }))
}

const initial = now
let probes = 0
for (const [body, status, wanted] of [
  [pilotFixture(now), 200, 'partial'], [{ error: true }, 200, 'provider_error'],
  [{ reason: 'sensitive fixture text' }, 429, 'http_error'],
]) {
  if (Array.isArray(body)) body[0].hourly_units.pm2_5 = 'μg/m³'
  const report = await probeHazeProvider('border', {
    clock, approvedHash: providerContract('border').schema_hash,
    transport: async (url, init) => {
      assert.equal(new URL(url).hostname, 'air-quality-api.open-meteo.com')
      assert.equal(init.redirect, 'error')
      probes++
      return Response.json(body, { status })
    },
  })
  assert.equal(report.status, wanted)
  assert.equal(report.evidence, 'synthetic')
  assert.ok(!JSON.stringify(report).includes('sensitive fixture text'))
}
await assert.rejects(probeHazeProvider('border', { transport: () => assert.fail('unapproved request') }), /approval/)
assert.equal(probes, 3)
assert.equal(providerBudget().nominal_location_requests_per_day, 868)
assert.equal(providerBudget({ border: true, hourlyWeather: true }).nominal_location_requests_per_day, 994)
assert.equal(providerBudget({ approved: true }).status, 'unknown')
const zero = { minute: 0, hour: 0, day: 0, month: 0 }
const assumed = { approved: true, other: zero, extraAttempts: zero, limits: { minute: 600, hour: 5000, day: 10000, month: 300000 },
  weights: { weather: 77, thailand_aq: 77, regional_wind: 63 } }
assert.equal(providerBudget(assumed).totals.minute.worst, 868)
assert.equal(providerBudget(assumed).status, 'over_budget')
let calls = 0
const disabled = createRegionalAQSource({ enabled: false, clock })
assert.deepEqual(createScheduler({ db, sources: [disabled] }).health(), {})
await disabled.run({ db })
assert.equal(regionalAQ(db, now, false).status, 'disabled')

const pilot = createRegionalAQSource({ enabled: true, clock, fetcher: async (href, options) => {
  const params = new URL(href).searchParams
  assert.equal(params.get('domains'), 'cams_global')
  assert.equal(params.get('forecast_hours'), '66')
  assert.equal(params.get('latitude').split(',').length, 63)
  assert.equal(params.get('timeformat'), 'unixtime')
  assert.equal(options.maxRetries, 0)
  calls++
  return pilotFixture(now)
} })
assert.equal((await pilot.run({ db })).added, 63)
const receipt = db.kvGet(REGIONAL_AQ_KEY)
const feed = regionalAQ(db, now, true)
assert.equal(feed.status, 'partial')
assert.equal(feed.model_run_at, null)
assert.equal(feed.points[0].values[0], 0)
assert.equal(feed.points[0].values[2], null)
assert.equal(feed.points[0].model_lat, 15.1)
assert.equal(feed.frames[3].time, '2026-12-11T23:00:00.000Z')
assert.equal(feed.frames[4].time, '2026-12-12T00:00:00.000Z')
assert.equal(Date.parse(feed.expires_at) - now, 13 * HOUR_MS)
assert.equal(regionalAQ(db, now + 13 * HOUR_MS + 1, true).status, 'stale')
assert.equal(regionalAQ({ kvGet: () => '{"schema_version":1}' }, now, true).available, false)

setClock(initial + 12 * HOUR_MS - 1)
await pilot.run({ db })
assert.equal(calls, 1, 'a restart or scheduler jitter cannot spend a second batch early')
const lateErrors = ['timeout', 'HTTP 429']
for (const [index, message] of lateErrors.entries()) {
  setClock(initial + (index + 1) * 12 * HOUR_MS)
  let failures = 0
  const failing = createRegionalAQSource({ enabled: true, clock, fetcher: async () => { failures++; throw Error(message) } })
  await assert.rejects(failing.run({ db }), { message })
  await failing.run({ db })
  assert.equal(failures, 1)
  assert.equal(db.kvGet(REGIONAL_AQ_KEY), receipt, 'failed optional ingestion cannot overwrite prior receipt')
}
for (const [mutation, expected] of [
  [rows => { rows[0].hourly_units.pm2_5 = 'ppm' }, /offset or units/],
  [rows => { rows[0].utc_offset_seconds = 25_200 }, /offset or units/],
  [rows => { rows[1].latitude += 1 }, /order or coordinates/],
  [rows => { [rows[0], rows[1]] = [rows[1], rows[0]] }, /order or coordinates/],
  [rows => { rows[0].hourly.time.pop() }, /rolling-hour coverage/],
  [rows => { rows[1].hourly.time[15] += 60 }, /share the same hourly axis/],
  [rows => { for (const row of rows.slice(0, 15)) row.hourly.pm2_5[0] = null }, /current PM2.5 coverage/],
]) {
  const rows = pilotFixture(now)
  mutation(rows)
  assert.throws(() => parseRegionalAQ(rows, isoTime(now)), expected)
}
let transportRequests = 0
globalThis.fetch = async () => {
  transportRequests++
  return new Response(JSON.stringify({ error: true, reason: 'Daily API request limit exceeded' }), { status: 200 })
}
setClock(initial + 36 * HOUR_MS)
const quotaPilot = createRegionalAQSource({ enabled: true, clock })
await assert.rejects(quotaPilot.run({ db }), /daily quota exhausted/)
await quotaPilot.run({ db })
assert.equal(transportRequests, 1, 'the adapter reuses the shared quota breaker and spends one transport attempt')
globalThis.fetch = () => assert.fail('unexpected network')

setClock(initial)
const provinces = allProvinces()
const weatherRows = (at, hourlyEnabled = true) => {
  const dates = forecastDates(at)
  const start = Date.parse(dates[0] + 'T00:00:00Z')
  return provinces.map((p, index) => ({
    latitude: p.lat, longitude: p.lng, location_id: index, utc_offset_seconds: 25_200,
    daily: { time: dates, precipitation_sum: [0, 5, 20], precipitation_probability_max: [0, 25, 80] },
    current: { temperature_2m: 23 },
    ...(hourlyEnabled && {
      hourly_units: { time: 'iso8601', precipitation: 'mm', precipitation_probability: '%',
        wind_speed_10m: 'km/h', wind_direction_10m: '°' },
      hourly: {
        time: Array.from({ length: 72 }, (_, slot) => isoTime(start + slot * HOUR_MS).slice(0, 16)),
        precipitation: Array.from({ length: 72 }, (_, slot) => slot === 5 ? null : 0),
        precipitation_probability: Array(72).fill(0), wind_speed_10m: Array(72).fill(16),
        wind_direction_10m: Array(72).fill(359),
      },
    }),
  }))
}
const probeWeather = await probeHazeProvider('weather', {
  approvedHash: providerContract('weather').schema_hash, clock,
  transport: async () => Response.json(weatherRows(now)),
})
assert.equal(probeWeather.status, 'partial')
assert.equal(probeWeather.points, 77)
const collectWeather = async (flag, rows) => {
  let requests = 0
  const result = await openmeteo.run({ db, bus: { publish() {} }, alerts: { considerReading() {} } }, {
    clock, hourlyWeather: flag, fetcher: async href => {
      requests++
      assert.equal(new URL(href).searchParams.has('hourly'), flag)
      return rows
    },
  })
  assert.equal(requests, 1)
  return result
}
assert.ok((await collectWeather(false, weatherRows(now, false))).added)
assert.equal(provinceHourlyWeather(db, now, null, false).status, 'disabled')
setClock(now + HOUR_MS)
assert.ok((await collectWeather(true, weatherRows(now, false))).added, 'missing optional hourly slots leave daily writes working')
assert.equal(db.kvGet(PROVINCE_HOURLY_WEATHER_KEY), null)
const displaced = weatherRows(now)
displaced[0].location_id = -1
await assert.rejects(collectWeather(true, displaced), /location or timezone/)
let recoveryCalls = 0
await openmeteo.run({ db, bus: { publish() {} }, alerts: { considerReading() {} } }, {
  clock, hourlyWeather: true, fetcher: async href => {
    recoveryCalls++
    assert.equal(new URL(href).searchParams.has('hourly'), false)
    return weatherRows(now, false)
  },
})
assert.equal(recoveryCalls, 1)
const malformed = weatherRows(now)
malformed[0].hourly_units.precipitation = 'inch'
malformed[1].longitude += 2
malformed[2].hourly.time[0] = '2026-12-13T00:00'
const on = parseProvinceHourlyWeather(malformed, provinces, now, now)
assert.equal(Object.keys(on.byCode).length, 74, 'bad coordinates, units and dates fail closed per sample')
assert.equal(on.partial, true)

const weatherAfterPM = initial + 12 * HOUR_MS + 57 * 60_000
setClock(weatherAfterPM)
assert.ok((await collectWeather(true, weatherRows(now))).added)
const weather = provinceHourlyWeather(db, now, '10', true)
assert.equal(weather.fetched_at, isoTime(now))
assert.equal(weather.frames[0].time, '2026-12-11T17:00:00.000Z')
assert.equal(weather.byCode['10'].precipitation_mm[0], 0)
assert.equal(weather.byCode['10'].precipitation_mm[5], null)
assert.equal(provinceHourlyWeather({ kvGet: () => '{"schema_version":1}' }, now, null, true).available, false)

function measurement(source, key, metric, value, time, lat, lng, code = '57') {
  db.upsertStation({ source, station_key: key, province_code: code,
    name_th: key, name_en: key, province_th: code, province_en: code, lat, lng, now: isoTime(now) })
  db.insertReading({ source, station_key: key, metric, value, obs_time: time, fetched_at: isoTime(now) })
}
for (const [time, value] of [
  ['2026-12-12T00:00', 35.2], ['2026-12-12T01:00', 35.0], ['2026-12-12T02:00', 35.0], ['2026-12-12T03:00', 35.1],
]) measurement('air4thai', '73t', 'pm25', value, time, 20.43, 99.88)
measurement('air4thai', '76t', 'pm25', 33.7, '2026-12-11T17:00', 16.72, 98.57, '63')
measurement('air4thai', 'bkk-samyan', 'pm25', 63.2, '2026-12-12T03:00', 13.73, 100.53, '10')
measurement('air4thai', 'bkk-bangrak', 'pm25', 48.3, '2026-12-12T03:00', 13.731, 100.53, '10')
measurement('thaiwater_rain', 'rain-wet', 'rain_1h', 7, '2026-12-12T16:00', 20.43, 99.88)
measurement('thaiwater_rain', 'rain-zero', 'rain_1h', 0, '2026-12-12T16:00', 20.4, 99.91)
measurement('thaiwater_rain', 'rain-old', 'rain_1h', 7, '2026-12-12T13:00', 20.43, 99.88)
const raw = Array.from({ length: 72 }, (_, index) => index === 5 ? null : 37.49)
db.kvSet(CAMS_HOURLY_KEY, JSON.stringify({ issued_at: isoTime(initial), start_local: '2026-12-12T00:00', byCode: { '10': raw } }))
db.kvSet(WIND_KEY, JSON.stringify({ fetched_at: isoTime(weatherAfterPM - 9 * HOUR_MS + 120_000), points: [
  { hours: [{ time: isoTime(Math.floor(now / HOUR_MS) * HOUR_MS), surface: [0, 359], aloft: [null, null], rain_mm: 0 }] },
] }))
db.kvSet('risk_snapshot_cache', JSON.stringify({ updated: isoTime(now), provinces: [{
  province_code: '10', pm25_current: { value: 63.2, source: 'air4thai', observed_at: '2026-12-11T20:00:00Z' },
}] }))

assert.equal(forecastBias({ all: () => assert.fail('cold historical read') }, { cachedOnly: true }), null)
const noAdjustment = forecastBias({ all: () => [] })
const fetched = weather.fetched_at
const thailand = pollutionOutlook(db, noAdjustment, now)
assert.equal(thailand.calibration, 'raw-model', 'a cached no-bias object does not mean adjusted')
assert.equal(thailand.points[0].values[0], 37.49)
assert.equal(thailand.points[0].bias_scope, 'none')
assert.equal(thailand.fetched_at, isoTime(initial))
assert.equal(thailand.issued_at, isoTime(initial))
assert.equal(thailand.model_run_at, null)
assert.equal(provincePollutionHours(db, '10', noAdjustment, now).raw_values[5], null)

const sql = []
const all = db.all
db.all = (query, ...parameters) => {
  sql.push({ query, parameters })
  return all(query, ...parameters)
}
let singaporeCalls = 0
const singapore = async () => {
  singaporeCalls++
  return { available: false, fetched_at: null, readings: [] }
}
const region = createRegionalHazeOverviewReader(db, { clock, singapore, border: true, hourlyWeather: true })
const coldStart = performance.now()
const overview = await region()
const coldMs = performance.now() - coldStart
const coldReads = sql.length
assert.equal(overview.regional_pm.fetched_at, isoTime(initial))
assert.equal(overview.province_weather.fetched_at, fetched)
assert.equal(overview.pollution_outlook.fetched_at, isoTime(initial))
assert.deepEqual(overview.station_history.byStation['TH:73t'].samples.map(sample => sample.pm25), [35.2, 35, 35, 35.1])
assert.equal(overview.station_history.byStation['TH:76t'].reason, 'station_history_gap')
assert.equal(overview.province_current.byCode['10'].pm25_current.value, 63.2)
assert.equal(overview.daily_weather.byCode['10'][0].date, '2026-12-12')
assert.equal(overview.daily_weather.byCode['10'][0].precipitation_mm, 0)
assert.equal(overview.daily_weather.byCode['10'][0].precipitation_probability, 0)
assert.equal(overview.rain_gauges.points[0].id, 'rain-wet')
assert.equal(overview.rain_gauges.points.length, 2)
assert.equal(overview.rain_gauges.points.find(point => point.id === 'rain-zero').precipitation_mm, 0)

const stationHistoryQuery = sql.find(entry => entry.query.includes('json_each'))
const stationHistoryPlan = all('EXPLAIN QUERY PLAN ' + stationHistoryQuery.query, ...stationHistoryQuery.parameters)
assert.ok(stationHistoryPlan.some(row => /SEARCH r USING INDEX sqlite_autoindex_readings_1/.test(row.detail)))
assert.ok(!stationHistoryPlan.some(row => /SCAN r\b/.test(row.detail)))
const dailyQuery = sql.find(entry => entry.query.includes('r.fetched_at') && entry.query.includes('FROM latest'))
const dailyPlan = all('EXPLAIN QUERY PLAN ' + dailyQuery.query, ...dailyQuery.parameters)
assert.ok(!dailyPlan.some(row => /SCAN r\b/.test(row.detail)))
assert.ok(!sql.some(entry => entry.query.includes('GROUP BY s.province_code')), 'regional read does not start historical calibration')

const warmStart = performance.now()
await region()
const warmMs = performance.now() - warmStart
assert.equal(sql.length, coldReads)
assert.equal(singaporeCalls, 1)
setClock(now + 4 * 60_000)
const expired = await region()
assert.equal(expired.generated_at, overview.generated_at)
assert.equal(expired.regional_pm.status, 'stale')
assert.equal(expired.regional_pm.fetched_at, isoTime(initial))
assert.equal(expired.pollution_outlook.status, 'stale')
assert.equal(expired.regional_wind.status, 'stale')
assert.equal(expired.regional_wind.points.length, 0)
assert.equal(expired.province_weather.available, true)
const unavailable = createRegionalHazeOverviewReader(db, {
  clock, border: true, hourlyWeather: true, singapore: async () => { throw Error('relay timeout') },
})
setClock(now + 2 * 60_000)
assert.equal((await unavailable()).overview_status, 'refreshing')
await turn()
assert.equal((await unavailable()).overview_status, 'refresh_failed')
assert.equal((await unavailable()).generated_at, overview.generated_at)

const disabledRegion = createRegionalHazeOverviewReader(db, { clock, singapore, border: false, hourlyWeather: false })
const off = await disabledRegion()
assert.equal(off.regional_pm, undefined, 'changing the feed switch invalidates the cached enabled representation')
assert.equal(off.regional_pm_status.status, 'disabled')
assert.equal(off.province_weather.status, 'disabled')
assert.equal(JSON.parse(db.kvGet(REGION_CACHE_KEY)).generated_at, off.generated_at)

const midnight = Date.parse('2026-12-12T17:03:00Z')
setClock(midnight)
const routes = buildRoutes({ db, riskEngine: { get: () => ({ provinces: [] }) },
  regionalDependencies: { singapore, clock, border: false, hourlyWeather: false } })
const get = async route => {
  let status, payload
  const res = { writeHead: value => { status = value }, end: value => { payload = JSON.parse(value) } }
  const [path] = route.split('?')
  await routes['GET ' + path](null, res, new URL('http://localhost' + route))
  assert.equal(status, 200)
  return payload
}
const point = await get('/api/forecast?code=10')
assert.equal(point.target_dates[0], '2026-12-13')
assert.equal(point.daily_weather.byCode['10'][0].date, '2026-12-13')
assert.equal(point.daily_weather.byCode['10'][0].precipitation_mm, 5)
assert.equal(point.hourly, null)
assert.equal((await get('/api/outlook')).status, 'stale')
assert.equal((await get('/api/region')).regional_pm_status.status, 'disabled')

const size = value => {
  const raw = JSON.stringify(value)
  return { raw: Buffer.byteLength(raw), gzip: gzipSync(raw).length }
}
console.log(JSON.stringify({ fixture: 'synthetic northern border and Thai weather', coldReads, warmReads: 0,
  coldMs: +coldMs.toFixed(2), warmMs: +warmMs.toFixed(2), enabledBytes: size(overview), disabledBytes: size(off) }))
console.log('PASS offline collectors, quota and attempt caps, UTC slots, dated weather, indexed monitor history, and independent retained-feed expiry')
globalThis.fetch = realFetch
mock.timers.reset()
