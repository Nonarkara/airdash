import { interpolatePreparedPm, preparePmPoints } from './layers/pollution-field.js?v=2.4.147'
import { kmBetween } from './wind-transport.js?v=2.4.147'
import { coordinates, hazeProvince } from './hazeGeography.js?v=2.4.147'

export const HOUR = 3600000
export const PM_MAX_AGE = 13 * HOUR
export const REPORT_MAX_AGE = 90 * 60000
const FUTURE_SLACK = 5 * 60000
const THAI_SUPPORT = { radiusKm: 160, nearestKm: 80, minPoints: 3 }
const frameIndexes = new WeakMap()

export function instant(value) {
  if (Number.isFinite(value)) return value
  return typeof value === 'string' && /(?:Z|[+-]\d\d:\d\d)$/i.test(value) ? Date.parse(value) : NaN
}

export function isConcentration(value) { return Number.isFinite(value) && value >= 0 }
export function hourAt(time) { return Math.floor(time / HOUR) * HOUR }

export function freshness(receipt, asOfMs, maxAge) {
  if (receipt?.status === 'disabled') return 'disabled'
  if (receipt?.status === 'stale') return 'stale'
  const fetched = instant(receipt?.fetched_at ?? receipt?.issued_at)
  const expires = instant(receipt?.expires_at)
  if (Number.isFinite(expires) && asOfMs > expires) return 'stale'
  if (Number.isFinite(fetched) && fetched > asOfMs + FUTURE_SLACK) return 'unavailable'
  if (Number.isFinite(fetched) && asOfMs - fetched > maxAge) return 'stale'
  return receipt?.available && Number.isFinite(fetched) ? null : 'unavailable'
}

export function frameIndex(receipt, time) {
  if (!Array.isArray(receipt?.frames)) return undefined
  if (!frameIndexes.has(receipt)) {
    frameIndexes.set(receipt, new Map(receipt.frames.map(f => [instant(f.time), f.index])))
  }
  return frameIndexes.get(receipt).get(time)
}

export function reportStatus(row, asOfMs) {
  const at = instant(row?.observed_at)
  if (!isConcentration(row?.pm25) || row?.pm25 > 1500 || !Number.isFinite(at) || at > asOfMs + FUTURE_SLACK) return 'invalid'
  return asOfMs - at > REPORT_MAX_AGE ? 'stale' : 'current'
}

export function reportPeriod(row) {
  if (Number.isFinite(row?.averaging_hours) && row.averaging_hours > 0) return row.averaging_hours
  const match = row?.averaging_period?.match(/^(\d+(?:\.\d+)?)\s*(?:h|hours?)$/i)
  return match && Number(match[1]) > 0 ? Number(match[1]) : null
}

function groupedReports(overview, asOfMs) {
  const groups = new Map()
  for (const row of overview?.observations ?? []) {
    const period = reportPeriod(row)
    const documentedWindow = period != null
    const air4ThaiWindowUnknown = row.country === 'TH' && /air4thai/i.test(row.source ?? '')
    if (!coordinates(row) || reportStatus(row, asOfMs) !== 'current' || (!documentedWindow && !air4ThaiWindowUnknown) ||
        row.source_type !== 'government station' || /gistda/i.test(row.source ?? '')) continue
    const key = [row.country, row.source, period ?? 'source-window-unavailable'].join('|')
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(row)
  }
  return Array.from(groups.values(), rows => preparePmPoints(rows.sort((a,b) => instant(b.observed_at) - instant(a.observed_at))))
}

function reportedSampler(overview, geojson, asOfMs) {
  const groups = groupedReports(overview, asOfMs)
  return (lat,lng,detail=true) => {
    let best = null
    for (const rows of groups) {
      const sample = interpolatePreparedPm(lat,lng,rows,{ includeSupport: true })
      if (!sample || (best && sample.nearestDistanceKm >= best.nearestDistanceKm)) continue
      if (rows[0]?.country === 'TH' && !hazeProvince(geojson,lat,lng)) continue
      best = { ...sample, basis: 'report_interpolation', source: rows[0].source, averagingHours: reportPeriod(rows[0]) }
    }
    if (!best || detail) return best
    return { value: best.value, alpha: best.alpha }
  }
}

function thaiPoints(outlook,index) {
  return preparePmPoints((outlook.points ?? []).map(point => ({
    id: point.code, code: point.code, name: point.name, lat: point.lat, lng: point.lng,
    pm25: point.values?.[index], raw: point.raw_values?.[index] ?? null,
    biasScope: point.bias_scope ?? (outlook.calibration === 'raw-model' ? 'none' : 'unknown'),
  })))
}

function thaiHourSampler(outlook,time) {
  const index = frameIndex(outlook,time)
  if (!Number.isInteger(index)) return null
  const points = thaiPoints(outlook,index)
  return (lat,lng,detail) => {
    const sample = interpolatePreparedPm(lat,lng,points,{ ...THAI_SUPPORT, includeSupport: detail })
    if (!sample || !detail) return sample
    return { ...sample, timeMs: time, basis: 'thailand_interpolation', source: outlook.source }
  }
}

const latticeIndexes = new WeakMap()
function pilotIndex(receipt) {
  if (!latticeIndexes.has(receipt)) {
    latticeIndexes.set(receipt, new Map((receipt.points ?? []).map(point => [`${point.lat},${point.lng}`,point])))
  }
  return latticeIndexes.get(receipt)
}

export function withinPilot(point,receipt) {
  const b = receipt?.bounds
  return Boolean(b && point && point.lat >= b.south && point.lat <= b.north && point.lng >= b.west && point.lng <= b.east)
}

function borderHourSampler(receipt,time) {
  const index = frameIndex(receipt,time), step = receipt.grid_degrees
  if (!Number.isInteger(index) || !Number.isFinite(step) || step <= 0) return null
  const points = pilotIndex(receipt), b = receipt.bounds
  return (lat,lng,detail) => {
    if (!withinPilot({lat,lng},receipt)) return null
    const south = Math.min(b.north - step,b.south + Math.floor((lat-b.south)/step)*step)
    const west = Math.min(b.east - step,b.west + Math.floor((lng-b.west)/step)*step)
    const x = (lng-west)/step, y = (lat-south)/step
    const corners = [
      [south,west,(1-x)*(1-y)], [south,west+step,x*(1-y)],
      [south+step,west,(1-x)*y], [south+step,west+step,x*y],
    ]
    let value = 0, baseline = null
    const support = []
    for (const [latitude,longitude,weight] of corners) {
      const point = points.get(`${latitude},${longitude}`), pm25 = point?.values?.[index]
      if (!isConcentration(pm25)) return null
      baseline ??= pm25
      value += (pm25-baseline)*weight
      if (detail) support.push({lat: latitude,lng: longitude,model_lat: point.model_lat,model_lng: point.model_lng,pm25,weight})
    }
    value += baseline
    if (!detail) return { value, alpha: 1 }
    return { value, alpha: 1, timeMs: time, basis: 'border_raw', source: receipt.source_id, support, gridDegrees: step }
  }
}

export function modelDataset(value) {
  if (value === 'model') return 'thailand'
  return ['reported','thailand','border','off'].includes(value) ? value : 'off'
}

export function pmReceipt(overview,dataset) {
  if (dataset === 'border') return overview?.regional_pm ?? overview?.regional_pm_status
  return dataset === 'thailand' ? overview?.pollution_outlook : null
}

export function pmMissing(overview,geojson,dataset,asOfMs,point,centroidCode) {
  if (dataset === 'off' || dataset === 'reported') return dataset === 'off' ? 'layer_off' : 'reports_only'
  const receipt = pmReceipt(overview,dataset), state = freshness(receipt, asOfMs, PM_MAX_AGE)
  if (state) return state
  if (dataset === 'thailand' && !centroidCode && !point?.province) return geojson ? 'outside_thailand' : 'province_boundaries_missing'
  if (dataset === 'border' && !withinPilot(point,receipt)) return 'outside_pilot'
  return 'insufficient_pm_support'
}

// Each hourly lookup keeps the original frame.index from the cached receipt.
export function createPmHourSampler(overview,geojson,dataset,asOfMs,time,{ centroids=false }={}) {
  const receipt = pmReceipt(overview,dataset)
  if (freshness(receipt,asOfMs,PM_MAX_AGE)) return null
  if (dataset === 'border') return borderHourSampler(receipt,time)
  if (dataset !== 'thailand') return null
  const index = frameIndex(receipt,time)
  if (!Number.isInteger(index)) return null
  if (centroids) {
    const points = new Map(thaiPoints(receipt,index).map(point => [point.code,point]))
    return code => {
      const point = points.get(code)
      return point ? { value: point.pm25, alpha: 1, timeMs: time, basis: 'thailand_centroid', source: receipt.source, support: [{ ...point, weight: 1 }] } : null
    }
  }
  return thaiHourSampler(receipt,time)
}

export function meanPm(samples) {
  const mean = samples.reduce((sum,row) => sum + row.value,0)/samples.length
  return { value: mean, alpha: Math.min(...samples.map(row => row.alpha ?? 1)), sampleCount: samples.length,
    samples, support: samples[0].support, basis: samples[0].basis, source: samples[0].source,
    gridDegrees: samples[0].gridDegrees }
}

/** A single PM sampler for the canvas and point readout. Omit support details when painting pixels. */
export function createHazePmSampler(overview,geojson,dataset,asOfMs,startMs=null) {
  const layer = modelDataset(dataset)
  if (layer === 'off') return () => null
  if (layer === 'reported') return startMs == null ? reportedSampler(overview,geojson,asOfMs) : () => null
  const hours = startMs == null ? [hourAt(asOfMs)] : [startMs,startMs+HOUR,startMs+2*HOUR]
  const sampleHours = hours.map(time => createPmHourSampler(overview,geojson,layer,asOfMs,time))
  if (sampleHours.some(hour => !hour)) return () => null
  return (lat,lng,detail=true) => {
    if (!coordinates({lat,lng}) || (layer === 'thailand' && !hazeProvince(geojson,lat,lng))) return null
    const samples = []
    for (const sample of sampleHours) {
      const row = sample(lat,lng,detail)
      if (!row) return null
      samples.push(row)
    }
    return samples.length === 1 ? samples[0] : meanPm(samples)
  }
}

export function verifiedProvince(geojson,point) {
  return point ? hazeProvince(geojson,point.lat,point.lng) : null
}

export function stationDistance(point,station) {
  const coords = coordinates(station)
  return point && coords ? kmBetween(point,coords) : null
}
