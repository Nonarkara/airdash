export const HOUR_MS = 3_600_000
export const FORECAST_MAX_AGE_MS = 13 * HOUR_MS
export const FORECAST_FUTURE_SLACK_MS = 5 * 60_000
export const PM_UNIT = 'µg/m³'

export function isoTime(ms) {
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null
}

export function forecastFresh(fetchedAt, now, maxAge = FORECAST_MAX_AGE_MS) {
  const age = now - Date.parse(fetchedAt)
  return age >= -FORECAST_FUTURE_SLACK_MS && age <= maxAge
}

export function timeRange(times) {
  return times.length ? { first_at: times[0], last_at: times.at(-1) } : null
}

export function evidence({
  source_id, scope, units, spatial_support, fetched_at = null, model_run_at = null,
  valid_times = null, expires_at = null, status = 'unavailable', reason = null,
}) {
  return { schema_version: 1, source_id, scope, units, spatial_support, fetched_at,
    model_run_at, valid_times, expires_at, available: status === 'available' || status === 'partial', status, reason }
}

export function readReceipt(db, key) {
  try { return JSON.parse(db.kvGet(key) ?? 'null') } catch { return null }
}
