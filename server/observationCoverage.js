// Observation timestamps determine coverage and eligibility for live PM claims.
export const AIR_OBSERVATION_WINDOW_MS = 90 * 60_000
export const AIR_FUTURE_SLACK_MS = 5 * 60_000

export function parseAirObservationTime(raw) {
  if (typeof raw !== 'string') return NaN
  const match = /^(\d{4}-\d{2}-\d{2})[T ](?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})?$/i.exec(raw)
  if (!match) return NaN
  const midnight = Date.parse(match[1] + 'T00:00:00Z')
  if (!Number.isFinite(midnight) || new Date(midnight).toISOString().slice(0, 10) !== match[1]) return NaN
  return Date.parse(raw.replace(' ', 'T') + (match[2] ? '' : '+07:00'))
}

export function isCurrentAirObservation(raw, now = Date.now()) {
  const age = now - parseAirObservationTime(raw)
  return age >= -AIR_FUTURE_SLACK_MS && age <= AIR_OBSERVATION_WINDOW_MS
}

// Reads the small latest table only; never scans the multi-million-row history.
export function summarizePmCoverage(rows, now = Date.now()) {
  const sources = {}
  for (const row of rows) {
    const summary = sources[row.source] ??= { total: 0, current: 0, stale: 0, invalid: 0, newest_at: null }
    summary.total++
    const at = parseAirObservationTime(row.obs_time)
    const age = now - at
    if (!Number.isFinite(row.value) || row.value < 0 || !Number.isFinite(at) || age < -AIR_FUTURE_SLACK_MS) {
      summary.invalid++
      continue
    }
    if (age <= AIR_OBSERVATION_WINDOW_MS) summary.current++
    else summary.stale++
    if (!summary.newest_at || at > Date.parse(summary.newest_at)) summary.newest_at = new Date(at).toISOString()
  }
  return { metric: 'pm25', fresh_window_minutes: AIR_OBSERVATION_WINDOW_MS / 60_000,
    checked_at: new Date(now).toISOString(), sources }
}

export function pmObservationCoverage(db, now = Date.now()) {
  return summarizePmCoverage(db.all("SELECT source,value,obs_time FROM latest WHERE metric='pm25'"), now)
}

/** Keep the value and the timestamp from the selected row together. */
export function pmObservation(row, source) {
  const at = parseAirObservationTime(row?.obs_time)
  return Number.isFinite(at) && Number.isFinite(row?.value)
    ? { value: row.value, observed_at: new Date(at).toISOString(), source,
        averaging_hours: row.metric === 'pm25_avg24h' ? 24 : source === 'gistda' ? 1 : null }
    : null
}

export function canUseAirObservation(raw, now = Date.now()) {
  const at = parseAirObservationTime(raw)
  return Number.isFinite(at) && at <= now + AIR_FUTURE_SLACK_MS
}
