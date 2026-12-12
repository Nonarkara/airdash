import { SERIES_INDEX } from './db.js'
import { alignForecastRows, forecastDates } from './forecastDays.js'
import { evidence, FORECAST_MAX_AGE_MS, HOUR_MS, isoTime, PM_UNIT, readReceipt, timeRange } from './hazeEvidence.js'
import { AIR_OBSERVATION_WINDOW_MS, parseAirObservationTime } from './observationCoverage.js'
import { isThaiProvinceCode } from './provinces.js'
import { observationStatus } from './region.js'

const localHour = at => isoTime(at + 7 * HOUR_MS).slice(0, 16)
const inRange = (value, max) => Number.isFinite(value) && value >= 0 && value <= max

export function stationHistory(db, stations, now) {
  const byStation = {}
  const hoursByStation = new Map()
  const windows = stations.filter(station => station.country === 'TH').map(station => {
    const hour = Math.floor(Date.parse(station.observed_at) / HOUR_MS) * HOUR_MS
    byStation[station.id] = { available: false, samples: [], reason: 'station_history_unavailable' }
    return { id: station.id.slice(3), from: localHour(hour - 3 * HOUR_MS), to: localHour(hour + HOUR_MS) }
  })
  const rows = windows.length ? db.all(`
    SELECT r.station_key, r.obs_time, r.value, r.fetched_at
    FROM json_each(?) scope
    CROSS JOIN readings r INDEXED BY ${SERIES_INDEX}
    WHERE r.source = 'air4thai' AND r.station_key = json_extract(scope.value, '$.id')
      AND r.metric = 'pm25'
      AND r.obs_time >= json_extract(scope.value, '$.from') AND r.obs_time < json_extract(scope.value, '$.to')
    ORDER BY r.station_key, r.obs_time DESC`, JSON.stringify(windows)) : []
  const fetched = []
  const observed = []
  for (const row of rows) {
    const id = 'TH:' + row.station_key
    const time = parseAirObservationTime(row.obs_time)
    if (!Number.isFinite(time) || observationStatus(isoTime(time), now) === 'invalid' || !inRange(row.value, 1500)) continue
    const hour = Math.floor(time / HOUR_MS)
    const hours = hoursByStation.get(id) ?? new Set()
    if (hours.has(hour) || hours.size === 4) continue
    hours.add(hour)
    hoursByStation.set(id, hours)
    const observed_at = isoTime(time)
    const fetched_at = isoTime(Date.parse(row.fetched_at))
    byStation[id].samples.unshift({ observed_at, pm25: row.value, fetched_at })
    observed.push(observed_at)
    if (fetched_at) fetched.push(fetched_at)
  }
  for (const history of Object.values(byStation)) {
    const count = history.samples.length
    history.available = count > 0
    history.reason = count === 4 ? null : count ? 'station_history_gap' : 'station_history_unavailable'
  }
  return {
    ...evidence({ source_id: 'air4thai', scope: 'Last four clock slots through each station’s latest report',
      units: { pm25: PM_UNIT }, spatial_support: { kind: 'station' },
      valid_times: timeRange(observed.sort()), fetched_at: fetched.sort().at(-1),
      status: observed.length ? 'available' : 'unavailable', reason: observed.length ? null : 'station_history_unavailable' }),
    byStation,
  }
}

const dailyMetrics = ['precip_fc_d0', 'precip_fc_d1', 'precip_fc_d2', 'precip_prob_d0', 'precip_prob_d1', 'precip_prob_d2']

export function dailyProvinceWeather(db, now, code = null) {
  const dates = forecastDates(now)
  const cutoff = localHour(now - FORECAST_MAX_AGE_MS)
  const rows = alignForecastRows(db.all(`
    SELECT l.source, l.station_key, l.metric, l.value, l.obs_time, r.fetched_at
    FROM latest l
    LEFT JOIN readings r INDEXED BY ${SERIES_INDEX}
      ON r.source = l.source AND r.station_key = l.station_key
      AND r.metric = l.metric AND r.obs_time = l.obs_time
    WHERE l.source = 'openmeteo' AND l.obs_time >= ?
      AND l.metric IN (${dailyMetrics.map(metric => "'" + metric + "'").join(',')})
      ${code === null ? '' : 'AND l.station_key = ?'}`, cutoff, ...(code === null ? [] : [code])), now)
  const days = new Map()
  for (const row of rows) {
    if (!isThaiProvinceCode(row.station_key)) continue
    const issued = parseAirObservationTime(row.obs_time)
    const date = dates[Number(row.metric.at(-1))]
    const start = Date.parse(date + 'T00:00:00+07:00')
    const key = row.station_key + '|' + date
    const probability = row.metric.startsWith('precip_prob_')
    if (!inRange(row.value, probability ? 100 : 1500)) continue
    const prior = days.get(key)
    if (prior?.issued > issued) continue
    const entry = prior?.issued === issued ? prior.entry : {
      date, start_at: isoTime(start), end_at: isoTime(start + 24 * HOUR_MS),
      fetched_at: isoTime(Date.parse(row.fetched_at)), expires_at: isoTime(issued + FORECAST_MAX_AGE_MS),
      precipitation_mm: null, precipitation_probability: null,
    }
    entry[probability ? 'precipitation_probability' : 'precipitation_mm'] = row.value
    days.set(key, { issued, code: row.station_key, entry })
  }
  const byCode = {}
  const fetched = []
  const intervals = []
  for (const { code: sampleCode, entry } of days.values()) {
    (byCode[sampleCode] ??= []).push(entry)
    intervals.push(entry.start_at, entry.end_at)
    if (entry.fetched_at) fetched.push(entry.fetched_at)
  }
  for (const entries of Object.values(byCode)) entries.sort((a, b) => a.date.localeCompare(b.date))
  const partial = [...days.values()].some(({ entry }) => entry.precipitation_mm === null || entry.precipitation_probability === null)
  return {
    ...evidence({ source_id: 'openmeteo', scope: 'Daily weather at Thai province-centroid samples',
      units: { precipitation_mm: 'mm', precipitation_probability: '%' },
      spatial_support: { kind: 'province-centroids', calendar_zone: 'Asia/Bangkok' },
      fetched_at: fetched.sort().at(-1), valid_times: timeRange(intervals.sort()),
      status: days.size ? partial ? 'partial' : 'available' : 'unavailable',
      reason: days.size ? partial ? 'daily_weather_missing_values' : null : 'daily_weather_unavailable' }),
    target_dates: dates, byCode,
    precipitation_basis: 'Bangkok calendar-day total and maximum hourly precipitation probability',
  }
}

export function provinceCurrent(db) {
  const snapshot = readReceipt(db, 'risk_snapshot_cache')
  const byCode = Object.fromEntries((Array.isArray(snapshot?.provinces) ? snapshot.provinces : [])
    .filter(row => isThaiProvinceCode(row?.province_code))
    .map(row => [row.province_code, {
      province_code: row.province_code, province_th: row.province_th, province_en: row.province_en,
      pm25: row.pm25, pm25_current: row.pm25_current, pm25_observed_at: row.pm25_observed_at,
      pm25_source: row.pm25_source, pm25_averaging_hours: row.pm25_averaging_hours,
      pm25_station_th: row.pm25_station_th, pm25_station_en: row.pm25_station_en,
    }]))
  const available = Object.keys(byCode).length > 0
  return {
    ...evidence({ source_id: 'risk_snapshot', scope: 'Province-wide context from the latest risk snapshot',
      units: { pm25: PM_UNIT }, spatial_support: { kind: 'province' },
      status: available ? 'available' : 'unavailable', reason: available ? null : 'province_current_unavailable' }),
    generated_at: snapshot?.updated ?? null, byCode,
  }
}

export function observedRainGauges(db, now) {
  const cutoff = localHour(now - AIR_OBSERVATION_WINDOW_MS)
  const rows = db.all(`
    SELECT l.station_key, s.name_th, s.name_en, s.lat, s.lng, l.value, l.obs_time
    FROM latest l
    JOIN stations s ON s.source = l.source AND s.station_key = l.station_key
    WHERE l.source = 'thaiwater_rain' AND l.metric = 'rain_1h' AND l.obs_time >= ?
      AND l.value >= 0 AND l.value <= 500 AND s.lat IS NOT NULL AND s.lng IS NOT NULL`, cutoff)
  const points = rows.flatMap(row => {
    const at = parseAirObservationTime(row.obs_time)
    if (observationStatus(isoTime(at), now) !== 'current' || !Number.isFinite(row.lat) || !Number.isFinite(row.lng)) return []
    return [{
      id: row.station_key, name: row.name_en ?? row.name_th ?? row.station_key,
      name_th: row.name_th, name_en: row.name_en, lat: row.lat, lng: row.lng,
      observed_at: isoTime(at), start_at: isoTime(at - HOUR_MS), expires_at: isoTime(at + AIR_OBSERVATION_WINDOW_MS),
      interval_hours: 1, precipitation_mm: row.value,
    }]
  })
  return {
    ...evidence({ source_id: 'thaiwater_rain', scope: 'Fresh gauge measurements of rainfall in the preceding hour',
      units: { precipitation_mm: 'mm' }, spatial_support: { kind: 'gauge' },
      valid_times: timeRange(points.map(point => point.observed_at).sort()),
      status: points.length ? 'available' : 'unavailable', reason: points.length ? null : 'no_recent_rain_reports' }),
    points,
  }
}
