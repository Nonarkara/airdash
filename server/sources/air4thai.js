// PCD Air4Thai national AQI network (~200 stations) — AirDash's PRIMARY source.
// Full pollutant set: PM2.5, PM10, O3, CO, NO2, SO2 + composite AQI.
// Units upstream: PM µg/m³ · O3/NO2/SO2 ppb · CO ppm.
// Fetched via curl because the upstream serves an incomplete TLS chain Node's
// fetch rejects (see util.js).
import { CONFIG } from '../config.js'
import { curlJson, log, num, str, validNum } from '../util.js'
import { storeReadings } from './thaiwater-common.js'
import { provinceByName } from '../provinces.js'
import { AIR_FUTURE_SLACK_MS, isCurrentAirObservation, parseAirObservationTime } from '../observationCoverage.js'
import { hazeArchiveAcceptsSample, offerHazeSample } from '../hazeArchiveHooks.js'

const URL = 'https://air4thai.pcd.go.th/services/getNewAQI_JSON.php'

/** "ต.ปากน้ำ อ.เมือง, กระบี่" → "กระบี่" (province is the segment after the last comma). */
function provinceFromArea(area) {
  const s = str(area)
  if (!s) return null
  const parts = s.split(',')
  return str(parts.at(-1))
}

/** Air4Thai reports missing values as -1 or "-1", and on rare occasions
 *  ships a wildly out-of-range value when a station's sensor hangs at
 *  full scale (a 9,999 µg/m³ PM2.5 reading is a hardware fault, not
 *  the worst air day in history). Combine the upstream's "missing"
 *  sentinel with AirDash's per-metric sanity bound. */
function reading(x, metric) {
  const n = num(x)
  if (n === null || n < 0) return null
  return validNum(n, metric, 'air4thai')
}

export default {
  name: 'air4thai',
  version: 1,
  label_th: 'คุณภาพอากาศ คพ. (Air4Thai)',
  label_en: 'Air4Thai AQI network',
  intervalMs: CONFIG.intervals.air4thai,
  enabled: true,

  async run({ db, bus, alerts, hazeArchive }, fetchStations = () => curlJson(URL)) {
    const json = await fetchStations()
    const rows = json?.stations
    if (!Array.isArray(rows)) throw new Error('unexpected Air4Thai payload shape')

    const fetched_at = new Date().toISOString()
    const now = fetched_at
    const collectedAt = Date.parse(fetched_at)
    let added = 0, unhealthy = 0, rejected = 0
    let worst = null
    const archiveRows = hazeArchive ? [] : null

    db.tx(() => {
      for (const row of rows) {
        const key = str(row?.stationID)
        const last = row?.AQILast
        const date = str(last?.date)
        const time = str(last?.time)
        const obs_time = `${date}T${time}`
        const observedAt = parseAirObservationTime(obs_time)
        if (!key || !Number.isFinite(observedAt) || observedAt > collectedAt + AIR_FUTURE_SLACK_MS) {
          rejected++
          continue
        }

        const metrics = {
          pm25: reading(last?.PM25?.value, 'pm25'),
          pm10: reading(last?.PM10?.value, 'pm10'),
          o3: reading(last?.O3?.value, 'o3'),
          co: reading(last?.CO?.value, 'co'),
          no2: reading(last?.NO2?.value, 'no2'),
          so2: reading(last?.SO2?.value, 'so2'),
          aqi: reading(last?.AQI?.aqi, 'aqi'),
        }
        // Upstream only ships a Thai/English area string — resolve it against
        // the DOPA province registry so every station carries a province_code
        // (the join key for scores, forecasts, and washout).
        const province_th = provinceFromArea(row.areaTH)
        const province_en = provinceFromArea(row.areaEN)
        const prov = provinceByName(province_th, province_en)

        const station = {
          station_key: key,
          name_th: str(row.nameTH) ?? key,
          name_en: str(row.nameEN) ?? key,
          province_th: prov?.province_th ?? province_th,
          province_en: prov?.province_en ?? province_en,
          province_code: prov?.province_code ?? null,
          region_th: null, region_en: null, basin_th: null, basin_en: null,
          lat: num(row.lat), lng: num(row.long),
          meta_json: JSON.stringify({ type: str(row.stationType) }),
        }

        added += storeReadings({
          db, alerts, source: 'air4thai', station,
          metrics, obs_time, fetched_at, now,
          onLatest(metric, value) {
            if (!isCurrentAirObservation(obs_time, collectedAt)) return
            if (metric === 'aqi' && value > CONFIG.thresholds.aqiUnhealthy) unhealthy++
            if (metric === 'pm25' && (!worst || value > worst.pm25)) {
              worst = { pm25: value, name_th: station.name_th, name_en: station.name_en, observedAt }
            }
          },
        })
        if (archiveRows && metrics.pm25 !== null && hazeArchiveAcceptsSample(hazeArchive, 'air4thai', key)) {
          archiveRows.push([station, new Date(observedAt).toISOString(), metrics.pm25])
        }
      }
    })
    for (const [station, observed, value] of archiveRows ?? []) {
      offerHazeSample(hazeArchive, 'air4thai', station, observed, fetched_at, value)
    }

    if (rejected) log('warn', 'Air4Thai rows with invalid station or observation time skipped', { rejected })
    if (added > 0) {
      bus.publish({
        kind: 'batch', source: 'air4thai',
        severity: unhealthy > 0 ? 1 : 0,
        title_th: `คุณภาพอากาศ +${added} ค่าใหม่ จาก ${rows.length} สถานี${unhealthy ? ` · เกินเกณฑ์ ${unhealthy} สถานี` : ''}`,
        title_en: `Air quality: +${added} new readings from ${rows.length} stations${unhealthy ? ` · ${unhealthy} unhealthy` : ''}`,
        payload: { seen: rows.length, added, unhealthy },
      })
      if (worst && worst.pm25 >= CONFIG.thresholds.pm25Unhealthy) {
        bus.publish({
          kind: 'datum', source: 'air4thai', severity: worst.pm25 >= CONFIG.thresholds.pm25VeryUnhealthy ? 2 : 1,
          title_th: `PM2.5 ค่าใหม่สูงสุด ${worst.pm25.toFixed(0)} µg/m³ ที่ ${worst.name_th}`,
          title_en: `Highest new PM2.5 ${worst.pm25.toFixed(0)} µg/m³ at ${worst.name_en}`,
          payload: { pm25: worst.pm25, obs_time: new Date(worst.observedAt).toISOString() },
        })
      }
    }

    return { seen: rows.length, added, rejected }
  },
}
