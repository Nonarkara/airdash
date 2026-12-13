import { currentPmReading, displayPmReading } from './pm25Reading.js?v=2.4.148'
import { regionalRainAt, windAt, WIND_MAX_AGE } from './wind-transport.js?v=2.4.148'
import { coordinates } from './hazeGeography.js?v=2.4.148'
import { regionCountry, regionZone } from './regional-places.js?v=2.4.148'
import {
  HOUR, PM_MAX_AGE, REPORT_MAX_AGE, createHazePmSampler, createPmHourSampler, frameIndex, freshness,
  hourAt, instant, isConcentration, meanPm, modelDataset, pmMissing, pmReceipt, reportPeriod, reportStatus,
  stationDistance, verifiedProvince,
} from './hazePm.js?v=2.4.148'

export { createHazePmSampler, verifiedProvince }
export const HAZE_SCREENING_PM = 37.5
const BLOCK = 3 * HOUR
const MAX_NEARBY_KM = 30
const ICT = 'Asia/Bangkok'

/** Each block has all three hourly PM values, or an explicit gap. */
export function buildHazeBlocks({ asOfMs, hourlyAt, horizonHours = 48, missing = 'insufficient_pm_support' }) {
  const blocks = []
  if (!Number.isFinite(asOfMs) || !Number.isFinite(horizonHours)) return blocks
  const end = asOfMs + Math.max(0, Math.min(horizonHours,48))*HOUR
  for (let startMs=Math.ceil(asOfMs/BLOCK)*BLOCK; startMs+BLOCK<=end; startMs+=BLOCK) {
    const hours = [startMs,startMs+HOUR,startMs+2*HOUR]
    const samples = hours.map(timeMs => {
      const row = hourlyAt(timeMs)
      if (isConcentration(row)) return { value: row, timeMs }
      return isConcentration(row?.value) ? { ...row, timeMs } : null
    })
    const pm = samples.every(Boolean) ? meanPm(samples) : null
    blocks.push({ startMs, endMs: startMs+BLOCK, pm, elevated: pm ? pm.value >= HAZE_SCREENING_PM : null,
      missing: { pm: pm ? null : missing }, missingPmHours: hours.filter((_,i) => !samples[i]), pmHours: samples })
  }
  return blocks
}

function namedReport(row,point,status,asOfMs) {
  const observedMs = instant(row.observed_at), area = row.source_type === 'government regional reading'
  return { id: row.id, country: row.country, name: { en: row.name, th: row.name_th }, value: row.pm25, source: row.source,
    sourceType: area ? 'reporting_area' : 'station', status, observedMs, ageMs: Math.max(0,asOfMs-observedMs),
    averagingHours: reportPeriod(row), distanceKm: area ? null : stationDistance(point,row), coordinates: area ? null : coordinates(row),
    expiresMs: observedMs+REPORT_MAX_AGE }
}

function currentReports(overview, point, selection, province, asOfMs) {
  const localCountry = selection.country === 'SG' ? 'SG' : province ? 'TH' : selection.country
  const explicit = selection.monitorId
  const seen = new Set()
  const nearby = [], crossBorder = []
  let chosen = null
  const reports = (overview?.observations ?? []).filter(row =>
    ['government station','government regional reading'].includes(row.source_type) && !/gistda/i.test(row.source ?? ''))
  reports.sort((a,b) => instant(b.observed_at)-instant(a.observed_at))
  for (const row of reports) {
    if (seen.has(row.id)) continue
    const status = reportStatus(row,asOfMs)
    if (status === 'invalid') continue
    seen.add(row.id)
    const report = namedReport(row,point,status,asOfMs)
    if (row.id === explicit && (!localCountry || row.country===localCountry)) {
      chosen = report
      continue
    }
    if (status !== 'current' || report.distanceKm == null || report.distanceKm > MAX_NEARBY_KM) continue
    if (row.country === localCountry) nearby.push(report)
    else if (row.country === 'TH') crossBorder.push(report)
  }
  nearby.sort((a,b) => a.distanceKm-b.distanceKm)
  crossBorder.sort((a,b) => a.distanceKm-b.distanceKm)
  return { reported: explicit ? chosen : nearby.shift() ?? null, nearby: nearby.slice(0,3), crossBorder: crossBorder.slice(0,1) }
}

function provinceContext(row, asOfMs) {
  const recent = currentPmReading(row,asOfMs), display = recent ?? displayPmReading(row,asOfMs)
  if (!display) return { report: null, estimate: null }
  const observedMs = instant(display.observed_at)
  const estimate = /gistda/i.test(display.source ?? '')
  const report = { value: display.value, name: { en: row.province_en, th: row.province_th },
    station: { en: row.pm25_station_en, th: row.pm25_station_th }, source: display.source,
    sourceType: estimate ? 'gistda' : 'province_context', status: recent ? 'current' : Number.isFinite(observedMs) ? 'stale' : 'unknown',
    observedMs, expiresMs: observedMs+REPORT_MAX_AGE, ageMs: Number.isFinite(observedMs) ? Math.max(0,asOfMs-observedMs) : null,
    averagingHours: display.averaging_hours, distanceKm: null }
  return estimate ? { report: null, estimate: report } : { report, estimate: null }
}

function monitorHistory(receipt,selected) {
  if (!selected || selected.sourceType !== 'station' || !receipt?.available) return null
  const ending = hourAt(selected.observedMs), byHour = new Map()
  for (const row of receipt.samples ?? []) {
    const timeMs = instant(row.observed_at), hourMs = hourAt(timeMs)
    if (!Number.isFinite(timeMs) || timeMs > selected.observedMs || !isConcentration(row.pm25)) continue
    if (!byHour.has(hourMs) || byHour.get(hourMs).timeMs < timeMs) byHour.set(hourMs,{ timeMs, value: row.pm25 })
  }
  if (!byHour.has(ending)) byHour.set(ending,{ timeMs: selected.observedMs, value: selected.value })
  const slots = [3,2,1,0].map(delta => ending-delta*HOUR).map(hourMs => ({ hourMs,sample: byHour.get(hourMs) ?? null }))
  const values = slots.map(slot => slot.sample?.value)
  const trend = selected.status === 'current' && values.every(isConcentration)
    ? Math.max(...values)-Math.min(...values) <= 1 ? 'little_change' : null
    : null
  return { slots, trend, source: receipt.source_id ?? selected.source }
}

function weatherForBlock(receipt, code, point, startMs, asOfMs) {
  if (!code || !point || freshness(receipt,asOfMs,PM_MAX_AGE)) return null
  const row = receipt.byCode?.[code]
  const distanceKm = stationDistance(point,row)
  if (distanceKm == null) return null
  const hours = [startMs+HOUR,startMs+2*HOUR,startMs+3*HOUR]
  const samples = hours.map(endMs => {
    const index = frameIndex(receipt,endMs)
    return { endMs, amountMm: row.precipitation_mm?.[index], probability: row.precipitation_probability?.[index] }
  })
  const windIndex = frameIndex(receipt,startMs), speed = row.wind_speed_10m?.[windIndex], from = row.wind_direction_10m?.[windIndex]
  const provincialWind = Number.isFinite(speed) && Number.isFinite(from)
    ? { speed, from, towards: (from+180)%360, level: 'surface', timeMs: startMs, calm: speed < .5 } : null
  const amountMm = samples.every(row => isConcentration(row.amountMm)) ? samples.reduce((sum,row) => sum+row.amountMm,0) : null
  const probability = samples.every(row => Number.isFinite(row.probability)) ? Math.max(...samples.map(row => row.probability)) : null
  return { startMs, endMs: startMs+BLOCK, amountMm, probability, provincialWind, distanceKm, source: receipt.source_id,
    scope: 'province_sample', sample: { lat: row.lat, lng: row.lng, model_lat: row.model_lat, model_lng: row.model_lng }, samples }
}

function contextualRain(wind,point,startMs,asOfMs) {
  if (!point) return null
  const samples = [1,2,3].map(delta => regionalRainAt(wind,point.lat,point.lng,startMs+delta*HOUR,asOfMs))
  if (!samples.every(Boolean)) return null
  return { amountMm: samples.reduce((sum,row) => sum+row.amountMm,0), startMs, endMs: startMs+BLOCK,
    scope: 'regional', source: wind.source_id ?? wind.provider, samples }
}

function dailyRain(receipt,code,asOfMs) {
  const rows = receipt?.byCode?.[code] ?? []
  return rows.filter(row => {
    const start = instant(row.start_at), end = instant(row.end_at), expiry = instant(row.expires_at)
    return Number.isFinite(start) && Number.isFinite(end) && Number.isFinite(expiry) && end>asOfMs && start<asOfMs+48*HOUR &&
      expiry>=asOfMs && (isConcentration(row.precipitation_mm) || Number.isFinite(row.precipitation_probability))
  }).map(row => ({ ...row, source: receipt.source_id, zone: ICT }))
}

const gaugeNeighbors = new WeakMap()

function nearbyGauges(receipt,point) {
  const prior = gaugeNeighbors.get(receipt)
  if (prior?.lat === point.lat && prior.lng === point.lng) return prior.rows
  const rows = []
  for (const row of receipt.points ?? []) {
    const distanceKm = stationDistance(point,row)
    if (distanceKm === null || distanceKm > MAX_NEARBY_KM
      || !isConcentration(row.precipitation_mm) || !(row.interval_hours > 0)) continue
    rows.push({ ...row, distanceKm, observedMs: instant(row.observed_at), expiresMs: instant(row.expires_at) })
  }
  // Retain the original input order at equal distances.
  rows.sort((a,b) => a.distanceKm - b.distanceKm)
  gaugeNeighbors.set(receipt, { lat: point.lat, lng: point.lng, rows })
  return rows
}

function gaugeRain(receipt,point,report,history,asOfMs,localGauge) {
  if (!point || !receipt?.available) return null
  const gauge = nearbyGauges(receipt,point).find(row => row.observedMs <= asOfMs+5*60000 && row.expiresMs >= asOfMs)
  if (!gauge) return null
  const startMs = gauge.observedMs-gauge.interval_hours*HOUR
  const before = history?.slots.map(slot => slot.sample).filter(row => row && row.timeMs <= startMs).at(-1)
  const after = history?.slots.map(slot => slot.sample).find(row => row && row.timeMs >= gauge.observedMs)
  const monitorDistance = stationDistance(report?.coordinates,gauge)
  const pairing = localGauge && gauge.precipitation_mm>0 && before && after && after.timeMs>before.timeMs &&
    monitorDistance != null && monitorDistance<=MAX_NEARBY_KM
    ? { before, after, station: report.name, stationId: report.id } : null
  return { ...gauge, startMs, pairing, localGauge, source: receipt.source_id }
}

function getEpisode(blocks) {
  const elevatedRuns = [], gaps = []
  let peak = null, lastSupported = null, lower = null, lull = null
  for (let i=0; i<blocks.length; i++) {
    const b = blocks[i], prev = blocks[i-1]
    if (!b.pm) {
      if (gaps.at(-1)?.endMs === b.startMs) gaps.at(-1).endMs = b.endMs
      else gaps.push({ startMs: b.startMs,endMs: b.endMs })
      continue
    }
    lastSupported = b
    if (!peak || b.pm.value > peak.pm.value) peak = b
    if (b.elevated) {
      if (prev?.elevated) elevatedRuns.at(-1).endMs = b.endMs
      else elevatedRuns.push({ startMs: b.startMs, endMs: b.endMs, boundedStart: prev?.elevated === false })
    }
    if (prev?.elevated && b.elevated === false) {
      if (blocks[i+1]?.elevated === false && !lower) {
        let j=i+1
        while (blocks[j+1]?.elevated === false) j++
        lower = { startMs: b.startMs, endMs: blocks[j].endMs, boundedEnd: blocks[j+1]?.elevated === true }
      } else if (blocks[i+1]?.elevated !== false && !lull) {
        lull = { startMs: b.startMs, endMs: b.endMs }
      }
    }
  }
  const byStart = new Map(blocks.map(block => [block.startMs,block]))
  for (const run of elevatedRuns) {
    run.endReason = byStart.get(run.endMs)?.elevated === false ? 'lower'
      : run.endMs === lastSupported?.endMs ? 'forecast_end' : 'gap'
  }
  const rebound = lower ? elevatedRuns.find(run => run.startMs >= lower.endMs) ?? null : null
  return { peak, lastSupported, elevatedRuns, lower, rebound, lull, gaps }
}

function rainContext(blocks,lower) {
  const wet = blocks.filter(block => block.provinceWeather?.amountMm>0)
  const paired = lower ? wet.filter(block => block.endMs>=lower.startMs && block.startMs<lower.endMs) : []
  if (paired.length) return { reason: 'rain_near_lower', blocks: paired }
  const elevated = wet.filter(block => block.elevated)
  if (elevated.length) return { reason: 'rain_with_elevated', blocks: elevated }
  return null
}

function recheckAt(episode,blocks,current,receipt,asOfMs,disagreement) {
  if (!episode.peak) return { timeMs: null, reason: 'before_leaving' }
  const next = blocks[0]?.startMs
  const firstHigh = episode.elevatedRuns[0]?.startMs
  const expiry = Math.min(...[
    current?.status === 'current' ? current.expiresMs : NaN,
    instant(receipt?.expires_at ?? null), instant(receipt?.fetched_at ?? receipt?.issued_at)+PM_MAX_AGE,
  ].filter(time => Number.isFinite(time) && time >= asOfMs))
  const ahead = episode.gaps[0]?.startMs, lower = episode.lower?.startMs
  const uncertainty = disagreement || (episode.lull && (!lower || episode.lull.startMs<lower)) ||
    ahead<=Math.min(firstHigh??Infinity,lower??Infinity)
  const nextBoundary = { timeMs: next>asOfMs ? next : next+BLOCK, reason: 'next_block' }
  const relevant = uncertainty ? nextBoundary : [
    { timeMs: firstHigh, reason: 'elevated_starts' }, { timeMs: lower, reason: 'lower_starts' },
  ].filter(row => Number.isFinite(row.timeMs) && row.timeMs>asOfMs && (row.reason!=='elevated_starts'||row.timeMs!==next))
    .sort((a,b) => a.timeMs-b.timeMs)[0] ?? nextBoundary
  if (!relevant || expiry<=relevant.timeMs) return Number.isFinite(expiry) ? { timeMs: expiry, reason: 'evidence_expires' } : { timeMs: null, reason: 'before_leaving' }
  return relevant.timeMs>asOfMs ? relevant : { timeMs: next+BLOCK, reason: 'next_block' }
}

function selectionZone(selection,country) {
  return regionZone(selection.zone ?? regionCountry(country)?.zone ?? (selection.regional ? 'UTC' : ICT))
}

function comparisonFor(overview,geojson,selection,point,selected,asOfMs,home) {
  const other=selection.scenarioOrigin,away = coordinates(other)
  if (!point || !away || (!selection.regional && selection.dataset !== 'border')) return null
  const now = selected.startMs == null
  const border=selection.dataset==='border'
  const awayPm = border ? createHazePmSampler(overview,geojson,'border',asOfMs,selected.startMs)(away.lat,away.lng) : null
  const homeKey = border && gridKey(home), awayKey = gridKey(awayPm)
  const nearProvince=verifiedProvince(geojson,point), awayProvince=verifiedProvince(geojson,away)
  const readings=(location,position,province)=>currentReports(overview,position,location,province,asOfMs).reported
  return { border, home: { ...point, pm: border ? home : null, zone: selection.zone,label: selection.label,
      report: readings(selection,point,nearProvince) },
    away: { ...away, pm: awayPm, zone: selectionZone({...other,regional:selection.regional},other.country??(awayProvince?'TH':null)),
      label: other.label, report: readings(other,away,awayProvince) },
    startMs: now ? hourAt(asOfMs) : selected.startMs, endMs: now ? hourAt(asOfMs)+HOUR : selected.endMs,
    sharedSupport: homeKey && awayKey ? homeKey===awayKey : false,
    missing: { home: border && !home ? pmMissing(overview,geojson,'border',asOfMs,point) : null,
      away: border && !awayPm ? pmMissing(overview,geojson,'border',asOfMs,away) : null } }
}

function gridKey(pm) {
  return pm?.support?.map(point => `${point.model_lat ?? point.lat},${point.model_lng ?? point.lng}`).sort().join('|') ?? null
}

function receiptEvidence(receipt, sourceId, maxAge, asOfMs) {
  const fetchedMs = instant(receipt?.fetched_at ?? receipt?.issued_at), expiresMs = instant(receipt?.expires_at)
  return { schemaVersion: receipt?.schema_version ?? null, source: receipt?.source_id ?? receipt?.source ?? receipt?.provider ?? sourceId,
    scope: receipt?.scope ?? null, units: receipt?.units ?? null, spatialSupport: receipt?.spatial_support ?? null,
    fetchedMs, runMs: instant(receipt?.model_run_at), expiresMs: Number.isFinite(expiresMs) ? expiresMs : fetchedMs+maxAge,
    status: freshness(receipt,asOfMs,maxAge) ?? receipt?.status ?? 'available', reason: receipt?.reason ?? null, bounds: receipt?.bounds ?? null }
}

/** Purely derive what the same cached evidence can say about one place and time. */
export function buildHazeBrief(evidence={}, selection={}, asOfMs=Date.now()) {
  const overview = evidence.overview ?? {}
  const geojson = evidence.provincesGeojson ?? null
  const position = coordinates(selection)
  const province = !selection.country || selection.country==='TH' ? verifiedProvince(geojson,position) : null
  const explicitProvince = selection.mode === 'province' && /^\d\d$/.test(selection.provinceCode ?? '') ? String(selection.provinceCode) : null
  const provinceCode = explicitProvince ?? province?.code ?? null
  const dataset = modelDataset(selection.dataset ?? (explicitProvince ? 'thailand' : 'off'))
  const outlook = overview.pollution_outlook
  const provinceRow = evidence.provinceReading ?? overview.province_current?.byCode?.[provinceCode]
  const centroid = outlook?.points?.find(row => row.code === provinceCode)
  const point = position ?? (explicitProvince ? coordinates(centroid) : null)
  const country=selection.country??(province||explicitProvince?'TH':null)
  const zone = selectionZone(selection,country)
  const screening=!selection.regional || country==='TH'
  const place = { ...selection, ...(point ?? {}), zone, dataset, provinceCode,
    label: selection.label ?? province?.name ?? (explicitProvince ? { th: provinceRow?.province_th,en: provinceRow?.province_en ?? centroid?.name } : null) }
  const reports = currentReports(overview,point,place,province,asOfMs)
  const regionalReport = reports.reported?.status === 'current' ? reports.reported : null
  const context = provinceContext(provinceRow,asOfMs)
  const actionable = regionalReport ?? (explicitProvince && context.report?.status === 'current' ? context.report : null)
  const chosen = reports.reported ?? (explicitProvince ? context.report : null)
  const history = monitorHistory(evidence.stationHistory ?? overview.station_history?.byStation?.[reports.reported?.id],reports.reported)

  const receipt = pmReceipt(overview,dataset), wind = evidence.wind ?? overview.regional_wind
  const localWeather = evidence.provinceWeather ?? overview.province_weather
  const useCentroid = Boolean(explicitProvince && dataset === 'thailand')
  const missingPm = pmMissing(overview,geojson,dataset,asOfMs,point ? {...point,province} : null,useCentroid ? provinceCode : null)
  const hourlyAt = time => {
    if (dataset === 'thailand' && !useCentroid && !province) return null
    const sample = createPmHourSampler(overview,geojson,dataset,asOfMs,time,{centroids: useCentroid})
    return useCentroid ? sample?.(provinceCode) : point ? sample?.(point.lat,point.lng,true) : null
  }
  const modelNow = hourlyAt(hourAt(asOfMs)) ?? null
  const reportEstimate = point ? createHazePmSampler(overview,geojson,'reported',asOfMs)(point.lat,point.lng) : null
  const blocks = buildHazeBlocks({asOfMs,hourlyAt,missing: missingPm,horizonHours: selection.horizonHours ?? 48})
  const level = selection.windLevel === 'aloft' ? 'aloft' : 'surface'
  const windState = freshness(wind,asOfMs,WIND_MAX_AGE)
  for (const block of blocks) {
    block.wind = point ? windAt(wind,point.lat,point.lng,block.startMs,level,asOfMs,true) : null
    block.regionalRain = contextualRain(wind,point,block.startMs,asOfMs)
    block.provinceWeather = weatherForBlock(localWeather,provinceCode,point,block.startMs,asOfMs)
    block.rain = Number.isFinite(block.provinceWeather?.amountMm) ? block.provinceWeather : block.regionalRain
    block.missing.wind = block.wind ? null : windState ?? 'insufficient_wind_support'
    block.missing.rain = block.rain ? null : windState ?? 'insufficient_rain_support'
  }
  const episode = getEpisode(blocks)
  const selectedTime = instant(selection.validTime)
  const selectedBlock = blocks.find(block => block.startMs === selectedTime)
  const now = { startMs: null, endMs: null,
    pm: dataset === 'reported' ? reportEstimate : modelNow,
    wind: point ? windAt(wind,point.lat,point.lng,asOfMs,level,asOfMs,true) : null,
    rain: null, missing: { pm: missingPm, wind: windState ?? 'insufficient_wind_support', rain: 'now_is_reports' } }
  const selected = selectedBlock ?? now
  const firstModel = modelNow ?? blocks.find(block => block.pm)?.pm
  const disagreement = Boolean(screening && actionable?.value>=HAZE_SCREENING_PM && firstModel && firstModel.value<HAZE_SCREENING_PM)
  const coverage = { supported: blocks.filter(block => block.pm).length, expected: blocks.length }
  const localGauge = Boolean(province || explicitProvince || (selection.regional&&selection.country==='TH'))
    && (!selection.country || selection.country === 'TH')
  return {
    schemaVersion: 1, asOfMs, selection: place, blocks, now, selected, coverage, screening, ...episode,
    current: { ...reports, reported: chosen, estimate: reportEstimate, provinceContext: context.report, provinceEstimate: context.estimate,
      model: modelNow, history, status: chosen?.status==='current' ? 'current' : 'no_current_local_report',
      action: screening && actionable?.value>=HAZE_SCREENING_PM ? 'protect' : null, disagreement, disagreementModel: disagreement ? firstModel : null },
    recheck: recheckAt(episode,blocks,actionable,receipt,asOfMs,disagreement),
    rainContext: rainContext(blocks,episode.lower),
    dailyRain: dailyRain(evidence.dailyWeather ?? overview.daily_weather,provinceCode,asOfMs),
    gauge: !selection.regional || localGauge ? gaugeRain(evidence.rainGauges ?? overview.rain_gauges,point,reports.reported,history,asOfMs,localGauge) : null,
    comparison: comparisonFor(overview,geojson,place,point,selected,asOfMs,selected.pm),
    reasons: { pm: missingPm, wind: windState ?? selected.missing.wind, rain: selected.missing.rain },
    evidence: { generatedMs: instant(overview.generated_at), retained: Boolean(overview.retained ?? overview.cache?.retained ?? (overview.overview_status==='refresh_failed' || overview.overview_status==='refreshing')),
      pm: receiptEvidence(receipt,'PM2.5',PM_MAX_AGE,asOfMs),
      wind: receiptEvidence(wind,'Open-Meteo',WIND_MAX_AGE,asOfMs),
      provinceWeather: receiptEvidence(localWeather,'Open-Meteo',PM_MAX_AGE,asOfMs) },
  }
}
