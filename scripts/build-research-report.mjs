import { DatabaseSync } from 'node:sqlite'
import { writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { regionOf } from '../server/patterns.js'

const DAY = 86_400_000
const HOUR_MIN = 18
const DAY_SHARE = .75
const SOURCES = ['air4thai', 'gistda_pm25', 'openmeteo_aq', 'openmeteo', 'thaiwater_rain']
const stamp = (time) => new Date(time).toISOString().slice(0, 10)
const round = (value) => Math.round(value * 100) / 100

function checkedDay(value) {
  const time = Date.parse(value + 'T00:00:00Z')
  if (!Number.isFinite(time) || stamp(time) !== value) throw new Error('Use a valid ISO calendar date')
  return time
}

function quantile(values, fraction) {
  if (!values.length) return null
  const sorted = values.toSorted((a, b) => a - b)
  const index = (sorted.length - 1) * fraction
  const lower = Math.floor(index)
  return round(sorted[lower] + (sorted[Math.ceil(index)] - sorted[lower]) * (index - lower))
}

export function buildReport(db, { from, until, runFrom, edition }) {
  const first = checkedDay(from), end = checkedDay(until), firstRun = checkedDay(runFrom)
  checkedDay(edition)
  if (end <= first || firstRun < first || firstRun >= end || end - first > 366 * DAY) {
    throw new Error('Expected a report window of up to one year, with the run window starting inside it')
  }
  const days = new Map(), periods = new Map()
  for (let time = first; time < end; time += DAY) {
    const date = stamp(time), month = date.slice(0, 7)
    days.set(date, { date, stationHours: 0, reporting: 0, qualifying: 0 })
    if (!periods.has(month)) periods.set(month, { month, first: date, days: 0, last: date, stationHours: 0,
      qualifyingDays: 0, reportingStations: 0, provinces: 0, air: {}, runs: {} })
    periods.get(month).days++
    periods.get(month).last = date
  }
  // Stored observation time and rollup hours are Bangkok local. Select one
  // value per station-hour. Raw values take precedence when tiers overlap.
  const stationDays = db.prepare(`
    WITH raw AS (
      SELECT station_key, substr(obs_time, 1, 13) as hr, AVG(value) AS pm
        FROM readings
       WHERE source = 'air4thai' AND metric = 'pm25' AND obs_time >= ?1 AND obs_time < ?2
         AND value BETWEEN 0 AND 1200
       GROUP BY station_key, hr
    ), tiers AS (
      SELECT station_key, hr, pm, 1 AS is_raw FROM raw
      UNION ALL
      SELECT station_key, hour, v_avg, 0 FROM readings_hourly
       WHERE source = 'air4thai' AND metric = 'pm25' AND hour >= ?1 AND hour < ?2
         AND v_avg BETWEEN 0 AND 1200
    ), combined AS (
      SELECT station_key, hr, COALESCE(MAX(CASE WHEN is_raw THEN pm END), MAX(pm)) AS pm
        FROM tiers GROUP BY station_key, hr
    )
    SELECT c.station_key, s.province_code AS code, substr(c.hr,1,10) AS day,
           COUNT(*) AS hours, AVG(c.pm) AS pm
      FROM combined c
      LEFT JOIN stations s ON s.source = 'air4thai' AND s.station_key = c.station_key
     GROUP BY c.station_key, day ORDER BY day, c.station_key
  `).all(from, until)
  const stations = new Map(), monthStations = new Map(), monthProvinces = new Map()
  for (const row of stationDays) {
    const day = days.get(row.day)
    if (!day) continue
    const month = row.day.slice(0, 7)
    const period = periods.get(month)
    day.stationHours += row.hours
    day.reporting++
    period.stationHours += row.hours
    if (!monthStations.has(month)) { monthStations.set(month, new Set()); monthProvinces.set(month, new Set()) }
    monthStations.get(month).add(row.station_key)
    const code = /^\d{2}$/.test(row.code ?? '') ? row.code : null
    if (code) monthProvinces.get(month).add(code)
    if (row.hours < HOUR_MIN) continue
    day.qualifying++
    period.qualifyingDays++
    if (!stations.has(row.station_key)) stations.set(row.station_key, { code, months: new Map() })
    const months = stations.get(row.station_key).months
    if (!months.has(month)) months.set(month, { sum: 0, days: 0 })
    const part = months.get(month)
    part.sum += row.pm
    part.days++
  }
  const windows = [...periods.values()]
  const cohort = [...stations.values()].filter(({ months }) =>
    windows.every(({ month, days }) => (months.get(month)?.days ?? 0) >= Math.ceil(DAY_SHARE * days)))
  const cohorts = { all: cohort, north: [], northeast: [], central: [], east: [], south: [] }
  for (const site of cohort) if (site.code) cohorts[regionOf(site.code)].push(site)
  for (const period of windows) {
    period.reportingStations = monthStations.get(period.month)?.size ?? 0
    period.provinces = monthProvinces.get(period.month)?.size ?? 0
    period.partial = period.first.slice(8) !== '01' || !stamp(checkedDay(period.last) + DAY).endsWith('-01')
    for (const [region, sites] of Object.entries(cohorts)) {
      const values = sites.map(({ months }) => {
        const sample = months.get(period.month)
        return sample.sum / sample.days
      })
      period.air[region] = {
        stations: sites.length, q25: quantile(values, .25), median: quantile(values, .5), q75: quantile(values, .75),
      }
    }
  }
  // Ingestion logs have a shorter retained window than observations.
  const byMonth = db.prepare(`
    SELECT strftime('%Y-%m', started_at, '+7 hours') AS month, source,
           COUNT(*) AS total, SUM(CASE WHEN ok=1 THEN 1 ELSE 0 END) AS ok,
           SUM(CASE WHEN ok=1 AND rows_new>0 THEN 1 ELSE 0 END) AS added
      FROM ingest_runs WHERE started_at >= ? AND started_at < ?
        AND source IN (${SOURCES.map(() => '?').join(',')})
     GROUP BY month, source ORDER BY month, source
  `).all(new Date(firstRun - 7 * 3_600_000).toISOString(), new Date(end - 7 * 3_600_000).toISOString(), ...SOURCES)
  for (const row of byMonth) {
    periods.get(row.month).runs[row.source] = { total: row.total, ok: row.ok, added: row.added }
  }
  return {
    schema: 1, timeZone: 'Asia/Bangkok', from, through: stamp(end - DAY), runFrom, edition,
    method: { stationDayMinHours: HOUR_MIN, periodMinDayShare: DAY_SHARE, rawPreferred: true },
    periods: windows, days: [...days.values()],
  }
}

export function reportCsv(report) {
  const header = 'period_start,period_end,period_partial,group,cohort_stations,pm25_q25_ug_m3,pm25_median_ug_m3,pm25_q75_ug_m3,reporting_stations_all,provinces_all,station_hours_all,qualified_station_days_all'
  const rows = report.periods.flatMap(period => Object.entries(period.air).map(([group, row]) => [
    period.first, period.last, period.partial, group, row.stations, row.q25, row.median, row.q75,
    period.reportingStations, period.provinces, period.stationHours, period.qualifyingDays,
  ].join(',')))
  return [header, ...rows, ''].join('\n')
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [input, from, until, runFrom, edition, output] = process.argv.slice(2)
  if (!output) throw new Error('Run with DB_COPY FROM UNTIL RUN_FROM EDITION OUTPUT_PREFIX. UNTIL is exclusive.')
  const db = new DatabaseSync(input, { readOnly: true })
  try {
    const report = buildReport(db, { from, until, runFrom, edition })
    writeFileSync(output + '.json', JSON.stringify(report) + '\n')
    writeFileSync(output + '.csv', reportCsv(report))
  } finally { db.close() }
}
