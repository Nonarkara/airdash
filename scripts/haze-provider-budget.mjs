import { pathToFileURL } from 'node:url'
import { CONFIG } from '../server/config.js'
import { allProvinces } from '../server/provinces.js'
import { REGIONAL_AQ_POINTS } from '../server/sources/regional-aq.js'
import { WIND_POINTS } from '../server/sources/regional-wind.js'

const HOUR = 3_600_000
const windows = { minute: [1 / 60, 600], hour: [1, 5000], day: [24, 10000], month: [31 * 24, 300000] }

export function providerBudget({ border = false, hourlyWeather = false, backfill = false,
  approved = false, weights = {}, other = {}, extraAttempts = {}, limits = {} } = {}) {
  const count = allProvinces().length
  const sources = [
    { id: hourlyWeather ? 'weather_hourly' : 'weather', points: count, hours: CONFIG.intervals.openmeteo / HOUR, attempts: 4 },
    { id: 'thailand_aq', points: count, hours: CONFIG.intervals.openmeteo_aq / HOUR, attempts: 4 },
    { id: 'regional_wind', points: WIND_POINTS.length, hours: 6, attempts: 4 },
    ...(border ? [{ id: 'border_aq', points: REGIONAL_AQ_POINTS.length, hours: 12, attempts: 1 }] : []),
    ...(backfill ? [{ id: 'history_first', points: Math.ceil(count / 2), hours: 24, attempts: 4 },
      { id: 'history_second', points: Math.floor(count / 2), hours: 24, attempts: 4 }] : []),
  ]
  const valid = v => Number.isFinite(v) && v >= 0
  const known = approved && sources.every(row => valid(weights[row.id]) && weights[row.id] > 0)
    && Object.keys(windows).every(key => valid(other[key]) && valid(extraAttempts[key]) && limits[key] > 0)
  const totals = Object.fromEntries(Object.entries(windows).map(([key, [hours, freeCeiling]]) => {
    const limit = limits[key] ?? freeCeiling
    const worst = known ? other[key] + sources.reduce((cost, row) => cost + weights[row.id]
      * row.attempts * Math.ceil(hours / row.hours), 0) + extraAttempts[key] * Math.max(...sources.map(row => weights[row.id])) : null
    return [key, { limit, margin_ceiling: limit * 0.7, worst }]
  }))
  return { status: !known ? 'unknown' : Object.values(totals).every(x => x.worst <= x.margin_ceiling) ? 'within_budget' : 'over_budget',
    nominal_location_requests_per_day: sources.reduce((cost, row) => cost + row.points * 24 / row.hours, 0),
    sources, totals }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify({
    existing: providerBudget(),
    both_pilots: providerBudget({ border: true, hourlyWeather: true }),
    both_and_backfill: providerBudget({ border: true, hourlyWeather: true, backfill: true }),
  }, null, 2))
}
