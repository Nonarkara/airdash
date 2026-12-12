import { allProvinces } from './provinces.js'
import { CAMS_HOURLY_KEY } from './sources/openmeteo-aq.js'
import { parseAirObservationTime } from './observationCoverage.js'
import { evidence, forecastFresh, FORECAST_MAX_AGE_MS, HOUR_MS, isoTime, PM_UNIT, readReceipt, timeRange } from './hazeEvidence.js'

const metadata = {
  source_id: 'openmeteo_aq',
  scope: 'Thailand province-centroid samples',
  units: { pm25: PM_UNIT },
  spatial_support: { kind: 'province-centroids', country: 'TH', returned_step_hours: 1 },
}
const method = 'Hourly province-centroid model output. Display interpolation uses province samples. Model run time is unavailable.'

function seriesByCode(receipt, code, bias) {
  const raw = receipt?.byCode?.[code]
  if (!Array.isArray(raw)) return null
  const raw_values = raw.slice(0, 72).map(value => Number.isFinite(value) && value >= 0 ? value : null)
  const calibration = bias?.ratioFor?.(code)
  const bias_scope = calibration?.scope ?? (bias?.adjust ? 'unknown' : 'none')
  const adjust = bias?.adjustUnrounded ?? bias?.adjust
  const values = adjust && bias_scope !== 'none'
    ? raw_values.map(value => Number.isFinite(value) ? adjust(code, value) : null)
    : raw_values
  return { raw_values, values, bias_scope, ...(calibration && { bias_ratio: calibration.ratio, bias_pair_days: calibration.n }) }
}

function receiptTimes(receipt) {
  const fetched = Date.parse(receipt?.fetched_at ?? receipt?.issued_at)
  return {
    fetched_at: isoTime(fetched), issued_at: receipt?.issued_at ?? null,
    expires_at: isoTime(fetched + FORECAST_MAX_AGE_MS),
    start: parseAirObservationTime(receipt?.start_local),
  }
}

function framesFrom(start, length) {
  return Array.from({ length }, (_, index) => ({ index, time: isoTime(start + index * HOUR_MS) }))
}

/** The province forecast route keeps the legacy hourly shape, including null when stale. */
export function provincePollutionHours(db, code, bias, now = Date.now()) {
  const receipt = readReceipt(db, CAMS_HOURLY_KEY)
  const { start, fetched_at, issued_at, expires_at } = receiptTimes(receipt)
  if (!Number.isFinite(start) || !forecastFresh(fetched_at, now)) return null
  const series = seriesByCode(receipt, code, bias)
  if (!series?.values.some(Number.isFinite)) return null
  const frames = framesFrom(start, series.values.length)
  const status = series.values.some(value => value === null) ? 'partial' : 'available'
  return {
    ...evidence({ ...metadata, fetched_at, expires_at, status,
      valid_times: timeRange(frames.map(frame => frame.time)) }),
    code, start_local: receipt.start_local, issued_at, ...series, frames,
  }
}

/** Pre-ingested hourly values for the map. Cached-only bias is chosen by callers. */
export function pollutionOutlook(db, bias, now = Date.now()) {
  const receipt = readReceipt(db, CAMS_HOURLY_KEY)
  const { start, fetched_at, issued_at, expires_at } = receiptTimes(receipt)
  const empty = (status, reason_code) => ({
    ...evidence({ ...metadata, fetched_at, expires_at, status,
      reason: 'Hourly CAMS unavailable or older than 13 hours' }),
    issued_at, reason_code, frames: [], points: [],
  })
  if (!fetched_at || !Number.isFinite(start)) return empty('unavailable', 'thailand_aq_missing')
  if (!forecastFresh(fetched_at, now)) return empty('stale', 'thailand_aq_stale')

  const provinces = allProvinces()
  const points = provinces.flatMap(province => {
    const code = province.province_code
    const series = seriesByCode(receipt, code, bias)
    return series ? [{ code, name: province.province_en, lat: province.lat, lng: province.lng, ...series }] : []
  })
  const frames = framesFrom(start, Math.max(0, ...points.map(point => point.values.length)))
    .filter(frame => Date.parse(frame.time) >= now - HOUR_MS && Date.parse(frame.time) <= now + 48 * HOUR_MS)
  if (!frames.some(({ index }) => points.some(point => Number.isFinite(point.values[index])))) {
    return empty('unavailable', 'thailand_aq_no_supported_hours')
  }
  const stationAdjusted = points.some(point => point.bias_scope !== 'none')
  const partial = points.length < provinces.length
    || frames.some(({ index }) => points.some(point => !Number.isFinite(point.values[index])))
  return {
    ...evidence({ ...metadata, fetched_at, expires_at, status: partial ? 'partial' : 'available',
      reason: partial ? 'thailand_aq_missing_hours' : null, valid_times: timeRange(frames.map(frame => frame.time)) }),
    issued_at, frames, points, calibration: stationAdjusted ? 'station-adjusted' : 'raw-model',
    source: stationAdjusted ? 'CAMS via Open-Meteo, station bias-adjusted' : 'CAMS via Open-Meteo, unadjusted model',
    method,
  }
}
