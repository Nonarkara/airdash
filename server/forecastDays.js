import { parseAirObservationTime } from './observationCoverage.js'

const DAY_MS = 86_400_000
export const forecastDates = (now = Date.now()) =>
  [0, 1, 2].map(offset => bangkokDate(now + offset * DAY_MS))

export function bangkokDate(time = Date.now()) {
  return new Date(time + 7 * 3_600_000).toISOString().slice(0, 10)
}

const families = [
  ['pm25_fc_24h', 'pm25_fc_48h', 'pm25_fc_72h'],
  ['precip_fc_d0', 'precip_fc_d1', 'precip_fc_d2'],
  ['precip_prob_d0', 'precip_prob_d1', 'precip_prob_d2'],
  ['precip_prob_24h'],
  ['wind_dir_d0', 'wind_dir_d1'],
  ['pm10_fc_24h'],
  ['dust_fc_24h'],
  ['wind_fc_kmh'],
  ['precip_fc_48h'],
  ['precip_prob_48h'],
]
const metricFamily = new Map(families.flatMap(metrics => metrics.map(metric => [metric, metrics])))

// Stored metric names encode offsets from the run's Bangkok calendar day.
// Project them onto today's calendar before combining rows from distinct runs.
export function alignForecastRows(rows, now = Date.now()) {
  const dates = forecastDates(now)
  const selected = new Map()
  const other = []
  for (const row of rows) {
    const family = metricFamily.get(row.metric)
    if (!family) { other.push(row); continue }
    const issued = parseAirObservationTime(row.obs_time)
    const age = now - issued
    if (!(age >= -300_000 && age <= 13 * 3_600_000)) continue
    const base = Date.parse(bangkokDate(issued))
    const target = new Date(base + family.indexOf(row.metric) * DAY_MS).toISOString().slice(0, 10)
    const metric = family[dates.indexOf(target)]
    if (!metric) continue
    const key = `${row.source ?? ''}|${row.station_key ?? row.province_code}|${metric}`
    const prior = selected.get(key)
    if (!prior || prior.issued < issued) selected.set(key, { issued, row: { ...row, metric } })
  }
  return [...other, ...Array.from(selected.values(), item => item.row)]
}

// The provider may build its response after Bangkok midnight. Anchor it to
// the first date actually in the payload and keep the hour from that day.
export function forecastRunHour(firstDay, requestedAt, receivedAt) {
  const requestedDay = bangkokDate(requestedAt)
  const receivedDay = bangkokDate(receivedAt)
  const clock = firstDay === requestedDay ? requestedAt : firstDay === receivedDay ? receivedAt : null
  return clock === null ? null : new Date(clock + 7 * 3_600_000).toISOString().slice(0, 13) + ':00'
}

export function dailyForecastSeries(times, requestedAt, receivedAt) {
  if (!Array.isArray(times) || !times.length || times.length > 3) return null
  const run = forecastRunHour(times[0], requestedAt, receivedAt)
  if (!run) return null
  const first = Date.parse(times[0])
  return times.every((date, offset) => date === new Date(first + offset * DAY_MS).toISOString().slice(0, 10))
    ? run : null
}

export function hourlyForecastSeries(times, requestedAt, receivedAt) {
  if (!Array.isArray(times) || !times.length || times.length > 72) return null
  const run = forecastRunHour(times[0]?.slice(0, 10), requestedAt, receivedAt)
  if (!run) return null
  const midnight = Date.parse(times[0].slice(0, 10))
  return times.every((hour, offset) => hour === new Date(midnight + offset * 3_600_000).toISOString().slice(0, 16))
    ? run : null
}
