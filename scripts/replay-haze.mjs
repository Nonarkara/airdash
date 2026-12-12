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
  observations = [], forecasts = [], evaluation_start, evaluation_end, held_out_station_ids, synthetic = false,
} = {}) {
  const totals = Object.fromEntries(modelNames.map(name => [name, scores()]))
  const groups = new Map(), captures = new Map(), reference = new Map()
  const evaluationStart = time(evaluation_start)
  const evaluationEnd = time(evaluation_end)
  if (forecasts.length && !(evaluationStart < evaluationEnd)) throw Error('Explicit evaluation interval required')
  const holdout = held_out_station_ids ? new Set(held_out_station_ids) : null
  for (const row of observations.map(interval).filter(row => row.independent === true && pm(row.value) && row.at >= row.end)) {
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
    const p = observationsAtStation.find(row => row.at <= f.at)?.value
    const excluded = f.calibration?.excluded_station_ids
    const heldOut = Array.isArray(excluded) && excluded.includes(f.station_id)
    const trainedBefore = time(f.calibration?.training_end_at) < Math.min(evaluationStart, f.at)
    const values = { observed: o?.value, raw: f.raw, adjusted: heldOut && trainedBefore ? f.adjusted : null, persistence: p }
    capture.slots.set(f.start, values)
    const labels = [season(f.start), leadGroup((f.start - f.at) / HOUR), f.station_id,
      pm(o?.value) && o.value >= HAZE_SCREENING_PM ? 'elevated' : pm(o?.value) ? 'below screening line' : 'missing concentration',
      pm(o?.precipitation_mm) && o.precipitation_mm > 0 ? 'rain observed' : 'no paired positive rain']
    const groupKey = JSON.stringify(labels)
    if (!groups.has(groupKey)) groups.set(groupKey, Object.fromEntries(modelNames.map(name => [name, scores()])))
    for (const name of modelNames) {
      addPair(totals[name], values.observed, values[name])
      addPair(groups.get(groupKey)[name], values.observed, values[name])
    }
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
    totals: Object.fromEntries(modelNames.map(name => [name, finalize(totals[name])])),
    groups: [...groups].map(([key, value]) => ({ dimensions: JSON.parse(key),
      scores: Object.fromEntries(modelNames.map(name => [name, finalize(value[name])])) })),
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const data = process.argv[2] ? JSON.parse(readFileSync(process.argv[2], 'utf8')) : {}
  process.stdout.write(JSON.stringify(replayHaze(data), null, 2) + '\n')
}
