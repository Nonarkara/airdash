// Raw CAMS global values for a finite pilot lattice. Separate from Thai AQ.
import { evidence, forecastFresh, FORECAST_MAX_AGE_MS, HOUR_MS, isoTime, PM_UNIT, readReceipt, timeRange } from '../hazeEvidence.js'
import { fetchJson } from '../util.js'
import { hazeRequestHash, offerHazeCapture } from '../hazeArchiveHooks.js'

const BASE = 'https://air-quality-api.open-meteo.com/v1/air-quality'
export const REGIONAL_AQ_KEY = 'regional_aq_v1'
const ATTEMPT_KEY = 'regional_aq_v1_last_attempt'
const INTERVAL_MS = 12 * HOUR_MS
const FORECAST_HOURS = 66
const UTC_HOUR_SECONDS = HOUR_MS / 1000

export const REGIONAL_AQ_BOUNDS = { south: 15, north: 21, west: 96, east: 104 }
export const REGIONAL_AQ_POINTS = []
for (let lat = REGIONAL_AQ_BOUNDS.south; lat <= REGIONAL_AQ_BOUNDS.north; lat++) {
  for (let lng = REGIONAL_AQ_BOUNDS.west; lng <= REGIONAL_AQ_BOUNDS.east; lng++) {
    REGIONAL_AQ_POINTS.push({ lat, lng })
  }
}
const metadata = {
  source_id: 'regional_aq',
  scope: 'Northern Thailand and adjoining parts of Myanmar and Laos',
  units: { pm25: PM_UNIT },
  spatial_support: {
    kind: 'regular-lattice', bounds: REGIONAL_AQ_BOUNDS, sampling_degrees: 1,
    native_model_degrees: 0.4, native_model_step_hours: 3, returned_step_hours: 1,
  },
}
const method = 'Raw CAMS global via Open-Meteo. Native model 0.4° and 3-hourly, returned hourly, sampled every 1°. Model run time is unavailable.'

export function regionalAQEnabled() {
  return process.env.AIRDASH_REGIONAL_AQ_PILOT === '1'
}

export function regionalAQUrl() {
  const url = new URL(BASE)
  for (const [key, value] of Object.entries({
    latitude: REGIONAL_AQ_POINTS.map(point => point.lat).join(','),
    longitude: REGIONAL_AQ_POINTS.map(point => point.lng).join(','),
    domains: 'cams_global', hourly: 'pm2_5', forecast_hours: FORECAST_HOURS,
    timezone: 'GMT', timeformat: 'unixtime',
  })) url.searchParams.set(key, value)
  return url
}

export function parseRegionalAQ(json, fetchedAt) {
  if (!Array.isArray(json) || json.length !== REGIONAL_AQ_POINTS.length) {
    throw new Error('Regional AQ response location count mismatch')
  }
  const fetched = Date.parse(fetchedAt)
  const current = Math.floor(fetched / HOUR_MS) * UTC_HOUR_SECONDS
  const times = json[0]?.hourly?.time
  if (!Array.isArray(times) || times.length !== FORECAST_HOURS
      || !times.every((time, i) => Number.isSafeInteger(time)
        && time % UTC_HOUR_SECONDS === 0 && (!i || time - times[i - 1] === UTC_HOUR_SECONDS))
      || times[0] > current || times[0] < current - UTC_HOUR_SECONDS
      || times.at(-1) < current + 64 * UTC_HOUR_SECONDS) {
    throw new Error('Regional AQ response lacks contiguous rolling-hour coverage')
  }
  const assignments = new Set()
  let missing = false
  let currentSamples = 0
  const points = json.map((row, index) => {
    const request = REGIONAL_AQ_POINTS[index]
    const { latitude, longitude, hourly, hourly_units: units } = row ?? {}
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)
        || Math.abs(latitude - request.lat) > 0.4 || Math.abs(longitude - request.lng) > 0.4
        || (row.location_id != null && row.location_id !== index)) {
      throw new Error('Regional AQ response location order or coordinates mismatch')
    }
    const location = `${latitude},${longitude}`
    if (assignments.has(location)) throw new Error('Regional AQ response repeats a grid assignment')
    assignments.add(location)
    if (row.utc_offset_seconds !== 0 || units?.time !== 'unixtime' || units.pm2_5?.replace?.('μ', 'µ') !== PM_UNIT) {
      throw new Error('Regional AQ response has unexpected UTC offset or units')
    }
    if (!Array.isArray(hourly?.time) || hourly.time.length !== times.length
        || !hourly.time.every((time, i) => time === times[i])
        || !Array.isArray(hourly.pm2_5) || hourly.pm2_5.length !== times.length) {
      throw new Error('Regional AQ response locations do not share the same hourly axis')
    }
    const values = hourly.pm2_5.map(value => {
      if (value === null) { missing = true; return null }
      if (!Number.isFinite(value) || value < 0 || value > 1500) {
        throw new Error('Regional AQ response has an invalid PM2.5 value')
      }
      return value
    })
    if (Number.isFinite(values[times.indexOf(current)])) currentSamples++
    return { ...request, model_lat: latitude, model_lng: longitude, values }
  })
  if (currentSamples < points.length * 0.8) throw new Error('Regional AQ response lacks current PM2.5 coverage')
  return {
    schema_version: 1, fetched_at: isoTime(fetched), partial: missing,
    frames: times.map((time, index) => ({ index, time: isoTime(time * 1000) })), points,
  }
}

export function regionalAQ(db, now = Date.now(), enabled = regionalAQEnabled()) {
  if (!enabled) return evidence({ ...metadata, status: 'disabled', reason: 'regional_aq_disabled' })
  const receipt = readReceipt(db, REGIONAL_AQ_KEY)
  if (receipt?.schema_version !== 1 || !Number.isFinite(Date.parse(receipt.fetched_at))
      || !Array.isArray(receipt.frames) || receipt.frames.length !== FORECAST_HOURS
      || !receipt.frames.every((frame, index) => frame?.index === index && Number.isFinite(Date.parse(frame.time)))
      || !Array.isArray(receipt.points) || receipt.points.length !== REGIONAL_AQ_POINTS.length
      || !receipt.points.every((point, index) => point?.lat === REGIONAL_AQ_POINTS[index].lat
        && point.lng === REGIONAL_AQ_POINTS[index].lng && Number.isFinite(point.model_lat)
        && Number.isFinite(point.model_lng) && point.values?.length === FORECAST_HOURS && Array.isArray(point.values))) {
    return evidence({ ...metadata, reason: 'regional_aq_missing' })
  }
  const { fetched_at, frames, points, partial } = receipt
  const expires_at = isoTime(Date.parse(fetched_at) + FORECAST_MAX_AGE_MS)
  const valid_times = timeRange(frames.map(({ time }) => time))
  const status = forecastFresh(fetched_at, now) ? partial ? 'partial' : 'available' : 'stale'
  const reason = status === 'stale' ? 'regional_aq_stale' : partial ? 'regional_aq_missing_hours' : null
  const feed = evidence({ ...metadata, fetched_at, valid_times, expires_at, status, reason })
  return {
    ...feed, bounds: REGIONAL_AQ_BOUNDS, grid_degrees: 1, method,
    frames: feed.available ? frames : [], points: feed.available ? points : [],
  }
}

export function createRegionalAQSource({ enabled = regionalAQEnabled(), fetcher = fetchJson, clock = Date.now } = {}) {
  return {
    name: 'regional_aq', version: 1, enabled, intervalMs: INTERVAL_MS, jitterPct: 0,
    label_th: 'ฝุ่นรายชั่วโมงแนวชายแดนตอนเหนือ (นำร่อง)',
    label_en: 'Northern border hourly PM2.5 pilot',
    async run({ db, hazeArchive }) {
      if (!enabled) return { seen: 0, added: 0 }
      const at = clock()
      const last = Number(db.kvGet(ATTEMPT_KEY) ?? -Infinity)
      if (at - last < INTERVAL_MS) return { seen: 0, added: 0 }
      // Persist attempts, including failures, to prevent retries across restarts.
      db.kvSet(ATTEMPT_KEY, String(at))
      const url = regionalAQUrl()
      const receipt = parseRegionalAQ(await fetcher(url.href, { timeoutMs: 60_000, maxRetries: 0 }), isoTime(clock()))
      db.kvSet(REGIONAL_AQ_KEY, JSON.stringify(receipt))
      if (hazeArchive) offerHazeCapture(hazeArchive, 'border', {
        receipt: { ...receipt, ...metadata, bounds: REGIONAL_AQ_BOUNDS, grid_degrees: 1 },
        request_hash: hazeRequestHash(url.href),
      })
      return { seen: receipt.points.length, added: receipt.points.length }
    },
  }
}

export default createRegionalAQSource()
