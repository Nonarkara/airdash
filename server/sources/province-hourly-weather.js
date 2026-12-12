import { hourlyForecastSeries } from '../forecastDays.js'
import { evidence, forecastFresh, FORECAST_MAX_AGE_MS, HOUR_MS, isoTime, readReceipt, timeRange } from '../hazeEvidence.js'

export const PROVINCE_HOURLY_WEATHER_KEY = 'province_hourly_weather_v1'
export const PROVINCE_HOURLY_FIELDS = ['precipitation', 'precipitation_probability', 'wind_speed_10m', 'wind_direction_10m']
const columns = [
  ['precipitation', 'precipitation_mm', 'mm', 500],
  ['precipitation_probability', 'precipitation_probability', '%', 100],
  ['wind_speed_10m', 'wind_speed_10m', 'km/h', 300],
  ['wind_direction_10m', 'wind_direction_10m', '°', 360],
]
const metadata = {
  source_id: 'openmeteo',
  scope: 'Thailand hourly weather at province-centroid sample points',
  units: Object.fromEntries(columns.map(([, name, unit]) => [name, unit])),
  spatial_support: { kind: 'province-centroids', returned_step_hours: 1, wind_height_m: 10 },
}
const method = 'Hourly weather forecast at province sample points. Precipitation amount and probability describe the preceding hour. Probability concerns precipitation.'

export function provinceHourlyWeatherEnabled() {
  return process.env.AIRDASH_PROVINCE_HOURLY_WEATHER === '1'
}

export function parseProvinceHourlyWeather(results, provinces, requestedAt, receivedAt) {
  const groups = new Map()
  provinces.forEach((province, index) => {
    const { latitude, longitude, hourly, hourly_units: units, utc_offset_seconds, location_id } = results[index] ?? {}
    const lat = Number(province.lat.toFixed(3))
    const lng = Number(province.lng.toFixed(3))
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)
        || Math.abs(latitude - lat) > 0.4 || Math.abs(longitude - lng) > 0.4
        || (location_id != null && location_id !== index) || utc_offset_seconds !== 25_200
        || units?.time !== 'iso8601' || typeof hourly?.time?.[0] !== 'string'
        || !hourlyForecastSeries(hourly.time, requestedAt, receivedAt)
        || columns.some(([field, , unit]) => units[field] !== unit
          || !Array.isArray(hourly[field]) || hourly[field].length !== hourly.time.length)) return

    const times = hourly.time.map(time => isoTime(Date.parse(time + '+07:00')))
    if (!times.some(time => Date.parse(time) >= receivedAt - HOUR_MS)) return
    const key = times[0] + '|' + times.length
    let group = groups.get(key)
    if (!group) {
      group = { times, byCode: {}, missing: false }
      groups.set(key, group)
    }
    const sample = { lat, lng, model_lat: latitude, model_lng: longitude }
    for (const [field, name, , max] of columns) {
      sample[name] = hourly[field].map(value => {
        if (Number.isFinite(value) && value >= 0 && value <= max) return value
        group.missing = true
        return null
      })
    }
    if (columns.some(([, name]) => sample[name].some(Number.isFinite))) group.byCode[province.province_code] = sample
  })

  const best = [...groups.values()].filter(group => Object.keys(group.byCode).length)
    .sort((a, b) => b.times[0].localeCompare(a.times[0])
      || Object.keys(b.byCode).length - Object.keys(a.byCode).length || b.times.length - a.times.length)[0]
  if (!best) return null
  return {
    schema_version: 1, fetched_at: isoTime(receivedAt), byCode: best.byCode,
    frames: best.times.map((time, index) => ({ index, time })),
    partial: best.missing || best.times.length < 72 || Object.keys(best.byCode).length < provinces.length,
  }
}

export function provinceHourlyWeather(db, now = Date.now(), code = null, enabled = provinceHourlyWeatherEnabled()) {
  const empty = (status, reason, timestamps = {}) => ({
    ...evidence({ ...metadata, ...timestamps, status, reason }), frames: [], byCode: {}, method,
  })
  if (!enabled) return empty('disabled', 'province_hourly_weather_disabled')
  const receipt = readReceipt(db, PROVINCE_HOURLY_WEATHER_KEY)
  if (receipt?.schema_version !== 1 || !Number.isFinite(Date.parse(receipt.fetched_at))
      || !Array.isArray(receipt.frames) || !receipt.frames.length || receipt.frames.length > 72
      || !receipt.frames.every((frame, index) => frame?.index === index && Number.isFinite(Date.parse(frame.time)))
      || !receipt.byCode || typeof receipt.byCode !== 'object' || Array.isArray(receipt.byCode)) {
    return empty('unavailable', 'province_hourly_weather_missing')
  }
  const { fetched_at, frames, partial } = receipt
  const timestamps = {
    fetched_at, expires_at: isoTime(Date.parse(fetched_at) + FORECAST_MAX_AGE_MS),
    valid_times: timeRange(frames.map(frame => frame.time)),
  }
  if (!forecastFresh(fetched_at, now)) return empty('stale', 'province_hourly_weather_stale', timestamps)
  const byCode = Object.fromEntries(Object.entries(receipt.byCode).filter(([sampleCode, sample]) =>
    (code === null || sampleCode === code) && Number.isFinite(sample?.lat) && Number.isFinite(sample?.lng)
    && columns.every(([, name]) => Array.isArray(sample[name]) && sample[name].length === frames.length)))
  if (!Object.keys(byCode).length) return empty('unavailable', 'province_hourly_weather_no_sample', timestamps)
  return {
    ...evidence({ ...metadata, ...timestamps, status: partial ? 'partial' : 'available',
      reason: partial ? 'province_hourly_weather_missing_hours' : null }),
    frames, byCode, method,
  }
}
