import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { buildReport, reportCsv } from './build-research-report.mjs'

const db = new DatabaseSync(':memory:')
db.exec(`
 CREATE TABLE readings(source, station_key, metric, value, obs_time);
 CREATE TABLE readings_hourly(source, station_key, metric, v_avg, hour);
 CREATE TABLE stations(source, station_key, province_code);
 CREATE TABLE ingest_runs(source, started_at, ok, rows_new);
 INSERT INTO stations VALUES ('air4thai', 'a', '50'), ('air4thai', 'b', '10');
`)
const raw = db.prepare("INSERT INTO readings VALUES('air4thai',?,'pm25',?,?)")
const hourly = db.prepare("INSERT INTO readings_hourly VALUES('air4thai',?,'pm25',?,?)")
for (const day of ['2026-08-31', '2026-09-01']) {
  for (let i = 0; i < 18; i++) raw.run('a', day.endsWith('31') ? 0 : 10, day + 'T' + String(i).padStart(2, '0') + ':00')
  for (let i = 0; i < 17; i++) hourly.run('b', 40, day + 'T' + String(i).padStart(2, '0'))
}
hourly.run('a', 100, '2026-08-31T00') // Overlaps the raw zero.
hourly.run('a', 50, '2026-09-02T00')  // Exclusive bound.
db.exec(`INSERT INTO ingest_runs VALUES
 ('air4thai','2026-08-31T17:00:00.000Z',1,1),
 ('air4thai','2026-08-31T17:30:00.000Z',1,0),
 ('air4thai','2026-08-31T18:00:00.000Z',0,0),
 ('air4thai','2026-09-01T17:00:00.000Z',1,1),
 ('private', '2026-08-31T19:00:00.000Z',1,1)
`)
const result = buildReport(db, { from: '2026-08-31', until: '2026-09-02', runFrom: '2026-08-31', edition: '2026-09-02' })
db.close()
assert.deepEqual(result.periods.map(p => p.air.all.median), [0, 10])
assert.deepEqual(result.periods.map(p => p.air.north.stations), [1, 1])
assert.deepEqual(result.periods.map(p => p.air.central.median), [null, null])
assert.deepEqual(result.days.map(p => p.stationHours), [35, 35])
assert.deepEqual(result.days.map(p => p.reporting), [2, 2])
assert.deepEqual(result.days.map(p => p.qualifying), [1, 1])
assert.equal(result.periods[0].runs.air4thai, undefined)
assert.deepEqual(result.periods[1].runs.air4thai, { total: 3, ok: 2, added: 1 })
assert.equal(result.periods[1].runs.private, undefined)
assert.ok(result.periods.every(p => p.partial))

const input = new URL('../public/reports/operations-2026-12.json', import.meta.url)
const released = JSON.parse(readFileSync(input, 'utf8'))
const csv = readFileSync(new URL('../public/reports/operations-2026-12.csv', import.meta.url), 'utf8')
assert.equal(reportCsv(released), csv)
assert.deepEqual(released.days.map(x => x.date), Array.from({ length: 149 }, (_, i) =>
  new Date(Date.parse(released.from) + i * 86_400_000).toISOString().slice(0, 10)))
for (const group of ['all', 'north', 'northeast', 'central', 'east', 'south']) {
  const sizes = released.periods.map(p => p.air[group].stations)
  assert.ok(sizes.every(size => size === sizes[0]))
}
assert.equal(released.days.reduce((sum, row) => sum + row.stationHours, 0),
  released.periods.reduce((sum, row) => sum + row.stationHours, 0))
assert.ok(released.days.every(row => row.qualifying <= row.reporting && row.stationHours >= row.qualifying * 18))
assert.ok(released.periods.every(p => typeof p.air.all.median === 'number' && p.air.all.q25 <= p.air.all.median && p.air.all.median <= p.air.all.q75))
console.log('PASS report overlap, fixed cohort, Bangkok run boundaries, partial dates and released aggregate consistency')
