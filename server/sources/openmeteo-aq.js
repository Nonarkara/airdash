import { bangkokDate, hourlyForecastSeries } from '../forecastDays.js'
// Open-Meteo Air Quality API (CAMS global model) — PM2.5/PM10/dust FORECAST
// per province. This is the "forecast" leg of the Air Watch Score: ground
// stations tell us what the air IS, CAMS tells us where it's HEADED, and the
// dust variable separates Saharan/desert advection from combustion smog.
// Free, keyless, same multi-point call pattern as the weather API.
import { forecastBias } from '../forecastBias.js'
import { forecastWarnings, raiseForecastWarnings } from '../forecastAlerts.js'
import { CONFIG } from '../config.js'
import { fetchJson } from '../util.js'
import { storeReadings } from './thaiwater-common.js'
import { allProvinces } from '../provinces.js'
import { hazeRequestHash, offerHazeCapture } from '../hazeArchiveHooks.js'

const BASE = 'https://air-quality-api.open-meteo.com/v1/air-quality'
const MAX_POINTS = 100

/** Mean of the first n finite values in an hourly array; null when empty. */
function meanNext(arr, n) {
  if (!Array.isArray(arr)) return null
  let sum = 0, count = 0
  for (let i = 0; i < Math.min(n, arr.length); i++) {
    if (Number.isFinite(arr[i])) { sum += arr[i]; count += 1 }
  }
  return count > 0 ? Math.round((sum / count) * 10) / 10 : null
}

/** Mean of hours [from, to) — the "day 2" and "day 3" windows. */
function meanWindow(arr, from, to) {
  if (!Array.isArray(arr)) return null
  let sum = 0, count = 0
  for (let i = from; i < Math.min(to, arr.length); i++) {
    if (Number.isFinite(arr[i])) { sum += arr[i]; count += 1 }
  }
  return count > 0 ? Math.round((sum / count) * 10) / 10 : null
}

export const CAMS_HOURLY_KEY = 'cams_hourly_v1'

export default {
  name: 'openmeteo_aq',
  version: 3, // bump when the fetch/parse logic changes → runs at next boot
  label_th: 'พยากรณ์ฝุ่น CAMS',
  label_en: 'CAMS PM2.5 forecast',
  intervalMs: CONFIG.intervals.openmeteo_aq,
  enabled: true,

  async run({ db, bus, alerts, hazeArchive }) {
    const provinces = allProvinces().slice(0, MAX_POINTS)

    const lats = provinces.map((p) => p.lat.toFixed(3)).join(',')
    const lngs = provinces.map((p) => p.lng.toFixed(3)).join(',')
    const hourly = 'pm2_5,pm10,dust'
    const url = `${BASE}?latitude=${lats}&longitude=${lngs}&hourly=${hourly}&forecast_days=3&timezone=Asia%2FBangkok`
    const requestedAt = Date.now()
    const json = await fetchJson(url, { timeoutMs: 45_000 })
    const results = Array.isArray(json) ? json : [json]
    if (results.length !== provinces.length) throw new Error(`Open-Meteo AQ returned ${results.length} points for ${provinces.length} provinces`)

    const fetched_at = new Date().toISOString()
    const now = fetched_at
    const receivedAt = Date.parse(fetched_at)
    const runs = results.map(result => hourlyForecastSeries(result?.hourly?.time, requestedAt, receivedAt))
    const acceptable = runs.filter(Boolean)
    if (!acceptable.length) throw new Error('CAMS response has no valid hourly dates')
    const baseDay = acceptable.sort().at(-1).slice(0, 10)
    const hourlyByRun = (result, i) => runs[i]?.startsWith(baseDay) ? result?.hourly : null
    const validHours = (h, metric) => Array.isArray(h[metric]) ? h[metric].slice(0, h.time.length) : null
    let added = 0
    const rising = []

    db.tx(() => {
      provinces.forEach((p, i) => {
        const h = hourlyByRun(results[i], i)
        if (!h) return

        const pm25_24 = meanNext(validHours(h, 'pm2_5'), 24)
        const pm25_48 = meanWindow(validHours(h, 'pm2_5'), 24, 48)
        const pm25_72 = meanWindow(validHours(h, 'pm2_5'), 48, 72)
        const pm10_24 = meanNext(validHours(h, 'pm10'), 24)
        const dust_24 = meanNext(validHours(h, 'dust'), 24)

        if (pm25_24 !== null && pm25_48 !== null &&
            pm25_48 >= CONFIG.thresholds.pm25Unhealthy && pm25_48 > pm25_24 * 1.25) {
          rising.push({ p, from: pm25_24, to: pm25_48 })
        }

        const station = {
          station_key: p.province_code,
          name_th: p.province_th, name_en: p.province_en,
          province_th: p.province_th, province_en: p.province_en,
          province_code: p.province_code,
          region_th: null, region_en: null,
          basin_th: null, basin_en: null,
          lat: p.lat, lng: p.lng,
          meta_json: JSON.stringify({ model: 'cams_global' }),
        }

        added += storeReadings({
          db, alerts, source: 'openmeteo_aq', station,
          metrics: {
            pm25_fc_24h: pm25_24, pm25_fc_48h: pm25_48, pm25_fc_72h: pm25_72,
            pm10_fc_24h: pm10_24, dust_fc_24h: dust_24,
          },
          obs_time: runs[i], fetched_at, now,
        })
      })
    })

    // Keep the hourly series (it used to be averaged into 3 daily means and
    // discarded). The citizen "best time" card showed made-up segments
    // (daily mean × 0.85 / × 1.15); with the real hours it can say when.
    // Hour 0 = local midnight today (timezone=Asia/Bangkok). ~30 KB.
    try {
      const byCode = {}
      provinces.forEach((p, i) => {
        const h = hourlyByRun(results[i], i)
        const values = h && validHours(h, 'pm2_5')
        if (Array.isArray(values)) byCode[p.province_code] = values.map((v) => Number.isFinite(v) && v >= 0 ? v : null)
      })
      const receipt = { issued_at: fetched_at, fetched_at, start_local: `${baseDay}T00:00`, byCode }
      db.kvSet(CAMS_HOURLY_KEY, JSON.stringify(receipt))
      if (hazeArchive) {
        const points = Object.fromEntries(provinces.map((p, i) => [p.province_code, {
          lat: Number(p.lat.toFixed(3)), lng: Number(p.lng.toFixed(3)),
          model_lat: results[i]?.latitude ?? null, model_lng: results[i]?.longitude ?? null,
        }]))
        offerHazeCapture(hazeArchive, 'thailand', { receipt, points, request_hash: hazeRequestHash(url) })
      }
    } catch { /* best effort — daily means above are the contract */ }

    // Forecast warnings on the bias-corrected values (raw CAMS reads ~1.5×
    // low here, so a raw threshold would almost never fire).
    if (added > 0 && alerts?.raise) {
      const bias = forecastBias(db)
      const shift = baseDay === bangkokDate(receivedAt) ? 0 : 24
      const entries = provinces.map((p, i) => {
        const h = hourlyByRun(results[i], i)
        return h ? {
          code: p.province_code, province_th: p.province_th, province_en: p.province_en,
          tomorrow: bias.adjust(p.province_code, meanWindow(validHours(h, 'pm2_5'), 24 + shift, 48 + shift)),
          dayAfter: bias.adjust(p.province_code, meanWindow(validHours(h, 'pm2_5'), 48 + shift, 72 + shift)),
        } : null
      }).filter(Boolean)
      raiseForecastWarnings(alerts, forecastWarnings(entries))
    }

    if (added > 0) {
      bus.publish({
        kind: 'batch', source: 'openmeteo_aq',
        severity: rising.length > 0 ? 1 : 0,
        title_th: `พยากรณ์ฝุ่น CAMS ${provinces.length} จังหวัด${rising.length ? ` · แนวโน้มแย่ลง ${rising.length} จังหวัด` : ''}`,
        title_en: `CAMS dust forecast for ${provinces.length} provinces${rising.length ? ` · worsening in ${rising.length}` : ''}`,
        payload: { provinces: provinces.length, added, worsening: rising.length },
      })
      for (const { p, from, to } of rising.sort((a, b) => b.to - a.to).slice(0, 3)) {
        bus.publish({
          kind: 'datum', source: 'openmeteo_aq', station_key: p.province_code, severity: 1,
          title_th: `คาด PM2.5 จ.${p.province_th} เพิ่มจาก ${from.toFixed(0)} เป็น ${to.toFixed(0)} µg/m³ ใน 48 ชม.`,
          title_en: `PM2.5 in ${p.province_en} forecast to rise ${from.toFixed(0)} → ${to.toFixed(0)} µg/m³ within 48h`,
          payload: { pm25_fc_24h: from, pm25_fc_48h: to },
        })
      }
    }

    return { seen: provinces.length, added }
  },
}
