import assert from 'node:assert/strict'
import { mock } from 'node:test'
import { openDb } from '../server/db.js'
import { buildRoutes } from '../server/api.js'
import { createRisk } from '../server/risk.js'
import { alignForecastRows, hourlyForecastSeries, dailyForecastSeries } from '../server/forecastDays.js'
import { createLiveReader, snapshotResponse } from '../public/js/liveRead.js'
import { pmCoverage } from '../public/js/feedAge.js'
import { currentPmReading } from '../public/js/pm25Reading.js'

const now = Date.parse('2026-12-13T01:25:00+07:00')
assert.deepEqual(pmCoverage({ air: [{ pm25: 80, pm25_time: '2026-12-12T22:00',
  obs_time: '2026-12-13T01:20' }], rain: [{ obs_time: '2026-12-13T01:21' }] }, now), { count: 0, newest: null })
assert.equal(pmCoverage({ air: [{ pm25: 0, pm25_time: '2026-12-13T01:30' }] }, now).count, 1)
assert.equal(pmCoverage({ air: [{ pm25: 22, pm25_time: '2026-12-13T01:31' }] }, now).count, 0)
assert.equal(pmCoverage({ air: [{ pm25: 30, pm25_time: '2026-12-13T02:00' }] }, now).count, 0)
for (const [age, expected] of [[89.999, true], [90, true], [90.001, false]]) {
  const observed_at = new Date(now - age * 60_000).toISOString()
  assert.equal(!!currentPmReading({ pm25_current: { value: 0, observed_at } }, now), expected)
}

const updates = [], statuses = []
const originalFetch = globalThis.fetch
let requests = 0
let finish
const reader = createLiveReader({
  url: '/api/snapshot', timeout: 30_000, generation: body => body?.now, accepts: snapshotResponse,
  paint: body => updates.push(body.now), status: mode => statuses.push(mode),
})
function response(offset, mode = 'live') {
  return Response.json({ now: new Date(now + offset).toISOString(), risk: { provinces: [] } },
    { headers: { 'x-airdash-data-mode': mode } })
}
try {
  globalThis.fetch = () => { requests++; return new Promise(resolve => { finish = resolve }) }
  const first = reader.refresh()
  for (let i = 0; i < 20; i++) assert.equal(reader.refresh(), first)
  assert.equal(requests, 1)
  finish(response(0))
  await first
  const older = reader.refresh()
  finish(response(-60_000, 'edge-cache'))
  await older
  assert.equal(updates.length, 1)
  assert.equal(statuses.at(-1), 'retained')
  const newer = reader.refresh()
  finish(response(60_000))
  await newer
  assert.equal(updates.length, 2)
  globalThis.fetch = async () => { throw new Error('offline fixture') }
  await assert.rejects(reader.refresh(), /offline fixture/)
  assert.equal(statuses.at(-1), 'retained')
} finally { globalThis.fetch = originalFetch }

const old = Date.parse('2026-12-12T23:59:30+07:00')
const next = old + 60_000
assert.equal(dailyForecastSeries(['2026-12-12', '2026-12-13'], old, next), '2026-12-12T23:00')
assert.equal(dailyForecastSeries(['2026-12-13', '2026-12-14'], old, next), '2026-12-13T00:00')
assert.equal(dailyForecastSeries(['2026-12-12', '2026-12-14'], old, next), null)
assert.equal(hourlyForecastSeries(['2026-12-12T00:00', '2026-12-12T02:00'], old, next), null)
const atYear = Date.parse('2027-01-01T01:00:00+07:00')
assert.equal(alignForecastRows([{ metric: 'pm25_fc_48h', obs_time: '2026-12-31T21:00', value: 5 }], atYear)[0].metric, 'pm25_fc_24h')
assert.equal(alignForecastRows([{ metric: 'pm25_fc_24h', obs_time: '2026-12-31T11:59', value: 5 }], atYear).length, 0)

mock.timers.enable({ apis: ['Date'], now })
const db = openDb(':memory:')
function insert(source, station_key, metric, value, obs_time) {
  db.upsertStation({ source, station_key, province_code: '52', province_th: 'ลำปาง', province_en: 'Lampang',
    name_th: station_key, name_en: station_key, now: new Date().toISOString() })
  db.insertReading({ source, station_key, metric, value, obs_time, fetched_at: new Date().toISOString() })
}
const riskEngine = createRisk(db)
const routes = buildRoutes({ db, riskEngine })
function get(path, query = '') {
  let body
  routes['GET ' + path]({}, { writeHead() {}, end(payload) { body = JSON.parse(payload) } },
    new URL(path + query, 'http://example.test'))
  return body
}
insert('air4thai', 'station-a', 'pm25', 41, '2026-12-13T00:00')
insert('air4thai', 'station-a', 'pm25', 76, '2026-12-13T01:00')
insert('gistda_pm25', 'pv_52', 'pm25', 47, '2026-12-13T01:00')
insert('air4thai', 'station-b', 'pm25', 0, '2026-12-12T23:00')
insert('air4thai', 'station-c', 'pm25', 104, '2026-12-13T02:00')
const daily = get('/api/series/daily', '?days=2')
assert.equal(daily.unhealthy[0].unhealthy, 3, 'legacy reading count')
assert.deepEqual(daily.ground[0], { date: '2026-12-13', max_ug: 76, reporting: 1, above_watch: 1, above_high: 1 })
assert.equal(daily.ground[1].max_ug, 0)
assert.equal(get('/api/forecast').provinces[0].forecast.available[2], false)
for (const [offset, value] of [[24, 10], [48, 20], [72, 30]]) {
  insert('openmeteo_aq', '52', `pm25_fc_${offset}h`, value, '2026-12-12T20:00')
}
riskEngine.invalidate()
const outlook = get('/api/forecast')
const projected = outlook.provinces.find(p => p.code === '52').forecast
assert.deepEqual(outlook.target_dates, ['2026-12-13', '2026-12-14', '2026-12-15'])
assert.deepEqual([projected.pm25_d0, projected.pm25_d1, projected.pm25_d2], [20, 30, null])
assert.deepEqual(projected.available, [true, true, false])
assert.equal(riskEngine.get().provinces.find(p => p.province_code === '52').pm25_fc_24h, 20)
mock.timers.reset()
console.log('PASS PM freshness, parallel refresh and retained responses, Bangkok calendar and distinct ground stations')
