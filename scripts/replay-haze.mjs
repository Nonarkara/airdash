// Offline scoring of archived forecast captures, against independently matched
// observation intervals. Run with: node scripts/replay-haze.mjs evidence.json
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { buildHazeBlocks, HAZE_SCREENING_PM } from '../public/js/hazeBrief.js'

const HOUR = 3_600_000
const time = value => typeof value === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/i.test(value) ? Date.parse(value) : NaN
const pm = value => Number.isFinite(value) && value >= 0 && value <= 1500
const iso = ms => new Date(ms).toISOString()
const modelNames = ['raw', 'adjusted', 'persistence']

const comparisons = () => ({ raw_vs_persistence: { count: 0, difference: 0 },
  adjusted_vs_raw: { count: 0, difference: 0 }, adjusted_vs_persistence: { count: 0, difference: 0 } })

function addComparisons(group, values) {
  for (const [name, row] of Object.entries(group)) {
    const [a, b] = name.split('_vs_')
    if (![values.observed, values[a], values[b]].every(pm)) continue
    row.count++
    row.difference += Math.abs(values[a] - values.observed) - Math.abs(values[b] - values.observed)
  }
}

const differences = values => Object.fromEntries(Object.entries(values).map(([name, row]) =>
  [name, { count: row.count, mean_absolute_error_difference: row.count ? row.difference / row.count : null }]))

export function referenceManifest(manifest) {
  const stations = new Map()
  if (manifest?.schema_version !== 1 || !manifest.study_id || !Array.isArray(manifest.stations)
    || manifest.stations.length > 24) return stations
  for (const ref of manifest.stations) {
    if (ref.station_id && ref.cluster_id && ref.observation_source && ref.independence_evidence
      && ref.temporal_evidence && ref.averaging_hours === 1 && ref.reuse_evidence
      && ref.reference_role === 'held_out') stations.set(ref.station_id, ref)
  }
  return stations
}

function interval(row) {
  const start = time(row.start_at)
  const end = time(row.end_at)
  const at = time(row.available_at)
  if (!row.station_id || !Number.isFinite(start) || !Number.isFinite(at)
      || !Number.isFinite(row.averaging_hours) || row.averaging_hours <= 0
      || end - start !== row.averaging_hours * HOUR) throw Error('Invalid station, explicit UTC timestamp, or averaging interval')
  return { ...row, start, end, at }
}

function scores() {
  return { expected: 0, count: 0, absoluteError: 0, error: 0,
    episodes: { assessed: 0, signalled: 0, falseLower: 0, missedLower: 0, timingCount: 0, timingErrorHours: 0, censored: 0 } }
}

function finalize(value) {
  const { expected, count, absoluteError, error, episodes } = value
  return { expected, count, missing: expected - count,
    mae: count ? absoluteError / count : null, bias: count ? error / count : null,
    episodes: { ...episodes, meanAbsoluteTimingErrorHours: episodes.timingCount ? episodes.timingErrorHours / episodes.timingCount : null } }
}

function addPair(series, reference, candidate) {
  series.expected++
  if (!pm(reference) || !pm(candidate)) return
  series.count++
  series.absoluteError += Math.abs(candidate - reference)
  series.error += candidate - reference
}

function firstLower(blocks) {
  return blocks.find((block, index) => block.elevated === false
    && blocks[index - 1]?.elevated === true && blocks[index + 1]?.elevated === false)
}

function compareEpisodes(scoresForModel, observed, predicted) {
  const stats = scoresForModel.episodes
  const lower = firstLower(predicted)
  const actual = firstLower(observed)
  if (observed.length < 3 || observed.some(block => block.elevated === null) || predicted.some(block => block.elevated === null)) {
    stats.censored++
    return
  }
  stats.assessed++
  if (lower) {
    stats.signalled++
    const index = observed.findIndex(block => block.startMs === lower.startMs)
    if (observed[index]?.elevated !== false || observed[index + 1]?.elevated !== false) stats.falseLower++
    if (actual) {
      stats.timingCount++
      stats.timingErrorHours += Math.abs(lower.startMs - actual.startMs) / HOUR
    }
  } else if (actual) stats.missedLower++
}

function leadGroup(hours) {
  return hours < 6 ? '0–6h' : hours < 12 ? '6–12h' : hours < 24 ? '12–24h' : hours < 48 ? '24–48h' : '48h+'
}

function season(ms) {
  const month = new Date(ms + 7 * HOUR).getUTCMonth() + 1
  return month >= 5 && month <= 10 ? 'May–October' : 'November–April'
}

/** Input. Observations identify their station, half-open start/end, averaging
 * period, independent=true, value, and when the value was publicly available.
 * Forecasts carry those same support fields, capture_id, a single available_at
 * per capture, and raw/adjusted values. available_at is the archived retrieval
 * time used to calculate lead, since the original model run may be unknown.
 * For adjusted scoring, the forecast must record calibration.training_end_at
 * and excluded_station_ids. Evaluation starts strictly after training ends.
 * Synthetic input exercises the algorithm and is labelled in the report.
 */
export function replayHaze({
  observations = [], forecasts = [], evaluation_start, evaluation_end, held_out_station_ids, synthetic = false, manifest,
} = {}) {
  const totals = Object.fromEntries(modelNames.map(name => [name, scores()]))
  const paired = comparisons(), missingReasons = {}
  const reasons = reason => { missingReasons[reason] = (missingReasons[reason] ?? 0) + 1 }
  const groups = new Map(), captures = new Map(), reference = new Map()
  const references = referenceManifest(manifest)
  const evaluationStart = time(evaluation_start)
  const evaluationEnd = time(evaluation_end)
  if (forecasts.length && !(evaluationStart < evaluationEnd)) throw Error('Explicit evaluation interval required')
  const holdout = held_out_station_ids ? new Set(held_out_station_ids) : null
  for (const row of observations.map(interval).filter(row => {
    const ref = references.get(row.station_id)
    return (synthetic ? row.independent === true : ref && row.source === ref.observation_source
      && row.averaging_hours === ref.averaging_hours && row.qc === 'valid' && row.temporal_support === 'interval_mean')
      && pm(row.value) && row.at >= row.end
  })) {
    const list = reference.get(row.station_id) ?? []
    list.push(row)
    reference.set(row.station_id, list)
  }
  for (const rows of reference.values()) rows.sort((a, b) => b.end - a.end || a.at - b.at)

  for (const f of forecasts.map(interval)) {
    if (f.start < evaluationStart || f.end > evaluationEnd || f.at > f.start || (holdout && !holdout.has(f.station_id))) continue
    if (!f.capture_id) throw Error('Forecast capture_id required')
    const key = JSON.stringify([f.capture_id, f.station_id, f.averaging_hours])
    let capture = captures.get(key)
    if (!capture) {
      capture = { at: f.at, scale: f.averaging_hours, slots: new Map() }
      captures.set(key, capture)
    }
    if (capture.at !== f.at || capture.slots.has(f.start)) throw Error('Duplicate or inconsistent forecast capture slot')

    const observationsAtStation = (reference.get(f.station_id) ?? []).filter(row => row.averaging_hours === f.averaging_hours)
    const o = observationsAtStation.find(row => row.start === f.start && row.end === f.end)
    const p = observationsAtStation.find(row => row.at <= f.at && f.at - row.end <= 90 * 60_000)?.value
    const excluded = f.calibration?.excluded_station_ids
    const heldOut = Array.isArray(excluded) && excluded.includes(f.station_id)
    const trainedBefore = time(f.calibration?.training_end_at) < Math.min(evaluationStart, f.at)
    const ref = references.get(f.station_id)
    const compatible = synthetic || (ref && f.averaging_hours === ref.averaging_hours
      && f.temporal_operator === 'mean_of_hour_endpoints')
    const keepAdjustment = heldOut && trainedBefore && (synthetic || (
      Array.isArray(f.calibration?.excluded_cluster_ids) && f.calibration.excluded_cluster_ids.includes(ref?.cluster_id)
      && typeof f.calibration?.training_manifest_hash === 'string' && /^[a-f0-9]{64}$/.test(f.calibration.training_manifest_hash)))
    const values = { observed: o?.value, raw: compatible ? f.raw : null,
      adjusted: compatible && keepAdjustment ? f.adjusted : null, persistence: compatible ? p : null }
    if (!o) reasons(ref || synthetic ? 'reference_missing' : 'reference_unverified')
    if (!compatible) reasons('temporal_support_unverified')
    else if (!pm(f.raw)) reasons('forecast_missing')
    if (!pm(values.adjusted)) reasons('adjustment_unavailable_or_not_held_out')
    if (!pm(values.persistence)) reasons('persistence_missing_or_expired')
    capture.slots.set(f.start, values)
    addComparisons(paired, values)
    const retrieved = time(f.retrieved_at)
    const leadFrom = Number.isFinite(retrieved) && retrieved <= f.at ? retrieved : f.at
    const labels = [season(f.start), leadGroup((f.start - leadFrom) / HOUR), f.station_id,
      pm(o?.value) && o.value >= HAZE_SCREENING_PM ? 'elevated' : pm(o?.value) ? 'below screening line' : 'missing concentration',
      pm(o?.precipitation_mm) ? o.precipitation_mm > 0 ? 'rain observed' : 'zero rain observed' : 'rain unknown']
    for (const [dimension, label] of labels.entries()) {
      const key = JSON.stringify([dimension, label])
      if (!groups.has(key)) groups.set(key, { scores: Object.fromEntries(modelNames.map(name => [name, scores()])),
        paired: comparisons(), stationDays: new Set(), locations: new Set() })
      const group = groups.get(key)
      if (pm(values.observed) && pm(values.raw)) {
        group.stationDays.add(JSON.stringify([f.station_id, iso(f.start + 7 * HOUR).slice(0, 10)]))
        group.locations.add(ref?.cluster_id ?? f.station_id)
      }
      for (const name of modelNames) addPair(group.scores[name], values.observed, values[name])
      addComparisons(group.paired, values)
    }
    for (const name of modelNames) addPair(totals[name], values.observed, values[name])
  }
  for (const { at, scale, slots } of captures.values()) {
    if (scale !== 1) continue
    const horizonHours = (Math.max(...slots.keys()) + HOUR - at) / HOUR
    const blocks = name => buildHazeBlocks({ asOfMs: at, horizonHours, hourlyAt: ms => slots.get(ms)?.[name] })
    const observed = blocks('observed')
    for (const name of modelNames) compareEpisodes(totals[name], observed, blocks(name))
  }
  return {
    status: synthetic ? 'synthetic-only' : totals.raw.count ? 'matched' : 'insufficient-paired-evidence',
    evaluation_start: Number.isFinite(evaluationStart) ? iso(evaluationStart) : null,
    evaluation_end: Number.isFinite(evaluationEnd) ? iso(evaluationEnd) : null,
    calibration_gate: 'Adjusted scores require a held-out station and training completed before evaluation and retrieval.',
    group_dimensions: ['Bangkok season', 'lead from archived retrieval', 'station', 'observed elevated period', 'paired observed rain'],
    missing_reasons: missingReasons,
    paired_differences: differences(paired),
    totals: Object.fromEntries(modelNames.map(name => [name, finalize(totals[name])])),
    groups: [...groups].map(([key, group]) => {
      const [dimension, label] = JSON.parse(key)
      const raw = group.scores.raw
      const enough = group.stationDays.size >= 30 && group.locations.size >= 3 && raw.count >= raw.expected * 0.8
      return { dimension, dimensions: [label], station_days: group.stationDays.size, independent_clusters: group.locations.size,
        reporting_status: enough ? 'review_eligible' : 'below_reporting_floor',
        scores: Object.fromEntries(modelNames.map(name => {
          const score = finalize(group.scores[name])
          return [name, synthetic || enough ? score : { expected: score.expected, count: score.count, missing: score.missing }]
        })),
        ...(synthetic || enough ? { paired_differences: differences(group.paired) } : {}),
      }
    }),
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const data = process.argv[2] ? JSON.parse(readFileSync(process.argv[2], 'utf8')) : {}
  process.stdout.write(JSON.stringify(replayHaze(data), null, 2) + '\n')
}
