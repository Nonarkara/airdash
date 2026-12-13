// Read a private prototype capture store. Reference measurements come from a
// separately reviewed source with documented support and availability.
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { pathToFileURL } from 'node:url'
import { gunzipSync } from 'node:zlib'
import { createPmHourSampler, stationDistance, verifiedProvince } from '../public/js/hazePm.js'
import { referenceManifest } from './replay-haze.mjs'

const HOUR = 3_600_000
const iso = value => new Date(value).toISOString()
const epoch = value => typeof value === 'string' && /(?:Z|[+-]\d\d:\d\d)$/.test(value) ? Date.parse(value) : NaN

function groupCapture(rows) {
  const captures = new Map()
  for (const row of rows) {
    const key = JSON.stringify([row.kind, row.captured, row.fetched, row.receipt, row.revision])
    if (!captures.has(key)) captures.set(key, [])
    captures.get(key).push(row)
  }
  return captures
}

function asOverview(rows, border) {
  const { payload, fetched } = rows[0]
  const points = rows.map(row => border ? row.payload : { ...row.payload, values: row.payload.raw_values })
  const source = { ...payload, points, available: true, fetched_at: iso(fetched),
    expires_at: payload.expires_at ?? iso(fetched + 13 * HOUR),
    frames: payload.frames.map(([index, time]) => ({ index, time: iso(time) })) }
  return border ? { regional_pm: source } : { pollution_outlook: source }
}

export function exportReplay({ rows, manifest, observations = [], boundaries }) {
  const from = epoch(manifest?.evaluation_start), to = epoch(manifest?.evaluation_end)
  if (!(from < to)) throw Error('Expected a verified evaluation period')
  const sites = referenceManifest(manifest)
  const forecastRows = rows.filter(row => row.kind === 'regional_basis' || row.kind === 'border')
  const forecasts = []
  const gauges = new Map()
  for (const row of rows) {
    if (row.kind !== 'thaiwater_rain') continue
    const key = JSON.stringify([row.point, row.payload.start, row.payload.end])
    const prior = gauges.get(key)
    if (!prior || row.fetched < prior.fetched) gauges.set(key, row)
  }
  for (const [capture_id, samples] of groupCapture(forecastRows)) {
    const { kind, captured, fetched } = samples[0]
    const border = kind === 'border'
    const overview = asOverview(samples, border)
    const dataset = border ? 'border' : 'thailand'
    const start = Math.ceil(captured / HOUR) * HOUR
    const samplers = new Map()
    for (let at = start; at <= captured + 48 * HOUR; at += HOUR) {
      samplers.set(at, createPmHourSampler(overview, boundaries, dataset, captured, at))
    }
    for (const ref of sites.values()) {
      if (!Number.isFinite(ref.lat) || !Number.isFinite(ref.lng) || ref.dataset !== dataset
        || (!border && !verifiedProvince(boundaries, ref))) continue
      for (let at = start; at + HOUR <= captured + 48 * HOUR; at += HOUR) {
        if (at < from || at + HOUR > to) continue
        const left = samplers.get(at)?.(ref.lat, ref.lng, true)
        const right = samplers.get(at + HOUR)?.(ref.lat, ref.lng, true)
        // A missing endpoint is a missing interval. The served instant-based
        // blocks and archived adjustments do not qualify as a held-out mean.
        forecasts.push({ station_id: ref.station_id, capture_id, available_at: iso(captured), retrieved_at: iso(fetched),
          start_at: iso(at), end_at: iso(at + HOUR), averaging_hours: 1, temporal_operator: 'mean_of_hour_endpoints',
          raw: left && right ? (left.value + right.value) / 2 : null, adjusted: null })
      }
    }
  }
  const pairedObservations = observations.map(observation => {
    const ref = sites.get(observation.station_id)
    const row = gauges.get(JSON.stringify([ref?.gauge_id, epoch(observation.start_at), epoch(observation.end_at)]))
    const distance = stationDistance(ref, row?.payload)
    const precipitation_mm = distance !== null && distance <= 10 ? row.payload.value : null
    return { ...observation, precipitation_mm }
  })
  return { manifest, evaluation_start: manifest.evaluation_start, evaluation_end: manifest.evaluation_end,
    held_out_station_ids: [...sites.keys()], observations: pairedObservations, forecasts }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [path, manifestPath, referencePath, geoPath] = process.argv.slice(2)
  if (!path || !manifestPath || !referencePath || !geoPath) throw Error('Provide archive, manifest, reference and boundaries paths')
  const load = file => JSON.parse(readFileSync(file, 'utf8'))
  const manifest = load(manifestPath)
  const from = epoch(manifest.evaluation_start), to = epoch(manifest.evaluation_end)
  if (!(from < to) || to - from > 31 * 24 * HOUR) throw Error('Export one evaluation window of at most 31 days')
  const db = new DatabaseSync(path, { readOnly: true })
  try {
    const captures = db.prepare(`SELECT kind,point,captured,fetched,receipt,revision,body FROM capture
      WHERE kind IN ('regional_basis','border','thaiwater_rain') AND captured >= ? AND captured <= ?
      ORDER BY captured, kind, point`).iterate(from - 48 * HOUR, to)
    const rows = Array.from(captures, ({ body, ...row }) => ({ ...row, payload: JSON.parse(gunzipSync(body)) }))
    console.log(JSON.stringify(exportReplay({ rows, manifest, observations: load(referencePath), boundaries: load(geoPath) })))
  } finally { db.close() }
}
