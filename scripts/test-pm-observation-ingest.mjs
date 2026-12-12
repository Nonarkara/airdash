import assert from 'node:assert/strict'
import { mock } from 'node:test'
import { openDb } from '../server/db.js'
import { createAlerts } from '../server/alerts.js'
import gistda from '../server/sources/gistda-pm25.js'
import air4thai from '../server/sources/air4thai.js'

const start = Date.parse('2026-12-12T17:02:00Z') // 00:02 in Bangkok
mock.timers.enable({ apis: ['Date'], now: start })
const db = openDb(':memory:')
const events = []
const bus = { publish: (event) => events.push(event) }
const alerts = createAlerts(db, bus)
const stamps = (minutes) => new Date(Date.now() + (420 + minutes) * 60_000).toISOString()
const read = (pv_idn, pm25, minutes) => ({
  pv_idn, pm25, ...(minutes === undefined ? {} : { dt: stamps(minutes) }),
})
let upstream
mock.method(globalThis, 'fetch', async () => Response.json({ data: upstream }))
async function collect(rows) {
  upstream = rows
  events.length = 0
  return gistda.run({ db, bus, alerts })
}
const named = (row) => ({ pv_tn: 'ทดสอบ', pv_en: 'Fixture', ...row })
const latest = (id) => db.get("SELECT value FROM latest WHERE source='gistda_pm25' AND station_key=? AND metric='pm25'", 'pv_' + id)?.value
const alertValues = () => db.all("SELECT value FROM alerts WHERE rule='pm25_level' ORDER BY id").map(({ value }) => value)

try {
  assert.equal((await collect([named(read(10, 52))])).added, 0, 'undated data cannot become current')
  assert.equal(latest(10), undefined)
  assert.deepEqual(alertValues(), [])
  assert.equal((await collect([read(10, 10, 0), { pv_idn: 999, pm25: 48, dt: stamps(0) }])).added, 1)
  assert.equal(latest(10), 10, 'registry resolves a row without names')
  assert.equal(latest(999), undefined)
  assert.equal((await collect([read(13, 20, 30), { ...read(14, 55, 0), dt: '2026-02-30T00:00:00.000Z' }])).added, 0)
  assert.equal((await collect([read(13, 52, 0)])).added, 1)
  assert.equal(latest(13), 52)
  assert.deepEqual(alertValues(), [52])

  assert.equal((await collect([read(11, 99, -180), read(12, 15, 0)])).added, 2)
  assert.equal(latest(11), 99, 'valid late history is kept')
  assert.ok(events.every((event) => event.kind !== 'datum'))
  assert.equal((await collect([read(12, 60, -5)])).added, 1)
  assert.equal(latest(12), 15)
  assert.ok(events.every((event) => event.kind !== 'datum'), 'out-of-order high cannot win the summary')
  assert.equal((await collect([read(12, 60, -5)])).added, 0)
  assert.deepEqual(events, [], 'duplicate batch emits nothing')

  await collect([read(15, 53, -90), read(16, 54, -91), read(17, 55, 5), read(18, 56, 6), read(19, 0, 0)])
  assert.deepEqual(alertValues(), [52, 53, 55], 'both freshness boundaries are inclusive')
  assert.equal(latest(18), undefined)
  assert.equal(latest(19), 0)
  assert.equal(events.find((event) => event.kind === 'datum')?.payload.pm25, 55)
  assert.equal(events.find((event) => event.kind === 'datum')?.payload.obs_time, '2026-12-12T17:07:00.000Z')

  // Re-create a legacy future entry through the old generic DB path.
  db.insertReading({ source: 'gistda_pm25', station_key: 'pv_13', metric: 'pm25',
    value: 20, obs_time: '2026-12-13T00:32', fetched_at: new Date().toISOString() })
  await collect([read(13, 59, 1)])
  assert.equal(latest(13), 20)
  assert.ok(events.every((event) => event.kind !== 'datum'))
  mock.timers.tick(31 * 60_000)
  await collect([read(13, 61, 0)])
  assert.equal(latest(13), 61, 'an accepted post-expiry observation resumes regular storage')

  const station = (stationID, value, minutes) => ({
    stationID, AQILast: { date: stamps(minutes).slice(0, 10), time: stamps(minutes).slice(11, 16),
      PM25: { value }, AQI: { aqi: value } },
  })
  events.length = 0
  await air4thai.run({ db, bus, alerts }, async () => ({
    stations: [station('stale', 99, -180), station('now', 50, 0), station('future', 88, 30)],
  }))
  const ground = events.filter((event) => event.source === 'air4thai')
  assert.equal(ground.find((event) => event.kind === 'datum')?.payload.pm25, 50)
  assert.equal(db.get("SELECT value FROM latest WHERE source='air4thai' AND station_key='future'"), undefined)
  console.log('PASS real collector paths preserve observation time and gate current summaries and warnings')
} finally {
  mock.restoreAll()
  mock.timers.reset()
}
