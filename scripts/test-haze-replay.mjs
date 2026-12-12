import assert from 'node:assert/strict'
import { replayHaze } from './replay-haze.mjs'

const start = Date.parse('2026-12-11T21:00:00Z')
const H = 3_600_000
const at = hour => new Date(start + hour * H).toISOString()
// One as-retrieved synthetic capture, with hourly paired reference samples.
const observations = [-1, ...Array.from({ length: 12 }, (_, i) => i)].map(hour => ({
  station_id: 'held-out-monitor', independent: true, available_at: at(hour + 1),
  start_at: at(hour), end_at: at(hour + 1), averaging_hours: 1,
  value: hour < 3 ? 52 : hour < 9 ? 20 : 63,
  precipitation_mm: hour === 3 ? 5 : 0,
}))
const forecasts = Array.from({ length: 12 }, (_, hour) => ({
  station_id: 'held-out-monitor', capture_id: 'synthetic-Bangkok',
  available_at: at(0), start_at: at(hour), end_at: at(hour + 1), averaging_hours: 1,
  raw: hour < 3 ? 50 : hour < 9 ? 22 : 65,
  adjusted: hour < 3 ? 51 : hour < 9 ? 21 : 64,
  calibration: { training_end_at: at(-24), excluded_station_ids: ['held-out-monitor'] },
}))
const args = { synthetic: true, evaluation_start: at(0), evaluation_end: at(12), observations, forecasts }
const score = replayHaze(args)
assert.equal(score.status, 'synthetic-only')
assert.equal(score.totals.raw.count, 12)
assert.equal(score.totals.raw.mae, 2)
assert.equal(score.totals.raw.bias, 1)
assert.equal(score.totals.adjusted.mae, 1)
assert.equal(score.totals.persistence.mae, 18.75)
assert.equal(score.totals.raw.episodes.signalled, 1)
assert.equal(score.totals.raw.episodes.meanAbsoluteTimingErrorHours, 0)
assert.equal(score.totals.persistence.episodes.missedLower, 1)
assert.ok(score.groups.some(row => row.dimensions.includes('rain observed')))
const gap = replayHaze({ ...args, observations: observations.filter(row => row.start_at !== at(4)) })
assert.equal(gap.totals.raw.missing, 1)
assert.equal(gap.totals.raw.episodes.censored, 1)
const stayedElevated = replayHaze({ ...args, observations: observations.map(row => ({ ...row, value: 52 })) })
assert.equal(stayedElevated.totals.raw.episodes.falseLower, 1)
const noPersistence = replayHaze({ ...args, observations: observations.slice(1) })
assert.equal(noPersistence.totals.persistence.count, 0)
for (const calibration of [
  { training_end_at: at(0), excluded_station_ids: ['held-out-monitor'] },
  { training_end_at: at(-24), excluded_station_ids: [] },
]) {
  const invalid = replayHaze({ ...args, forecasts: forecasts.map(row => ({ ...row, calibration })) })
  assert.equal(invalid.totals.adjusted.count, 0)
  assert.equal(invalid.totals.adjusted.episodes.censored, 1)
}
assert.equal(replayHaze({ ...args, observations: observations.map(row => ({ ...row, independent: false })) }).totals.raw.count, 0)
assert.equal(replayHaze().status, 'insufficient-paired-evidence')
assert.throws(() => replayHaze({ ...args, forecasts: [...forecasts, forecasts[0]] }), /Duplicate/)
console.log('PASS offline replay uses comparable independent intervals, as-retrieved lead, held-out pre-evaluation adjustment, persistence, missingness and lower-window validation')
