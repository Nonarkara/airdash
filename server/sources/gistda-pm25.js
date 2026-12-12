// GISTDA PM2.5 real-time feed — satellite-derived PM2.5 fused with ground
// stations (their own words: "วิเคราะห์จากข้อมูลดาวเทียมร่วมกันข้อมูลจากสถานี
// ภาคพื้นดิน"). Free, keyless, JSON, hourly update.
//
// This is the SECOND independent PM2.5 source alongside Air4Thai. It is
// especially useful in provinces where the PCD ground network is sparse
// (much of the country) — GISTDA's grid coverage is contiguous. The
// server stores both `pm25` (current hour) and `pm25_avg24h` (24-hour
// rolling average) per province.
//
// Listed on data.go.th as:
//   https://opendata.gistda.or.th/dataset/pm2-5  (9 resources, all JSON)
//   Live app: https://pm25.gistda.or.th/
//
// Endpoints we use:
//   /rest/getPm25byProvince              — current hour + 24h avg, all 77 provinces
//   /rest/getPM25byProvince24hrs?pv_idn  — 24 hourly values for one province
//
// Cadence: 1 hour. GISTDA itself refreshes hourly; we poll hourly with a
// small jitter so we don't hammer the same minute.
import { CONFIG } from '../config.js'
import { fetchJson, log, num, validNum } from '../util.js'
import { storeReadings } from './thaiwater-common.js'
import { allProvinces } from '../provinces.js'

import { AIR_FUTURE_SLACK_MS, isCurrentAirObservation, parseAirObservationTime } from '../observationCoverage.js'

const URL_ALL = 'https://pm25.gistda.or.th/rest/getPm25byProvince'

export default {
  name: 'gistda_pm25',
  version: 1,
  label_th: 'GISTDA ฝุ่น PM2.5 (ดาวเทียม+ภาคพื้นดิน)',
  label_en: 'GISTDA PM2.5 (satellite + ground fusion)',
  intervalMs: CONFIG.intervals.gistda_pm25,
  enabled: true,

  async run({ db, bus, alerts }) {
    const json = await fetchJson(URL_ALL, { timeoutMs: 20_000 })
    const rows = json?.data
    if (!Array.isArray(rows)) throw new Error('unexpected GISTDA PM2.5 payload shape')

    const fetched_at = new Date().toISOString()
    const now = fetched_at
    const collectedAt = Date.parse(fetched_at)
    const registry = new Map(allProvinces().map((p) => [p.province_code, p]))
    let added = 0, updated = 0, worst = null, rejected = 0

    db.tx(() => {
      for (const row of rows) {
        const pvIdn = num(row?.pv_idn)
        const prov = registry.get(String(pvIdn).padStart(2, '0'))
        // GISTDA labels Bangkok wall time with Z. Validate before truncating
        // to the existing minute-resolution storage format.
        const rawTime = typeof row?.dt === 'string' ? row.dt.replace(/Z$/i, '') : ''
        const observedAt = /[+-]\d{2}:\d{2}$/.test(rawTime) ? NaN : parseAirObservationTime(rawTime)
        if (!prov || !Number.isFinite(observedAt) || observedAt > collectedAt + AIR_FUTURE_SLACK_MS) {
          rejected++
          continue
        }
        const obs_time = rawTime.replace(' ', 'T').slice(0, 16)
        // Sanity-bound the PM2.5 values: GISTDA's satellite+ground fusion
        // occasionally returns a wildly out-of-range value (a hung sensor
        // at a single ground station can spike a province to 9999 µg/m³).
        // 1200 µg/m³ is comfortably above the worst real-world observation
        // we know of, so anything past the bound is dropped, not stored.
        const pm25 = validNum(row.pm25, 'pm25', 'gistda_pm25')
        const pm25Avg24h = validNum(row.pm25Avg24hr, 'pm25', 'gistda_pm25')
        if (pm25 === null && pm25Avg24h === null) continue

        const station = {
          // GISTDA returns one row per province; we use the numeric id as
          // station_key (matches the DOPA code, easy to join downstream).
          station_key: `pv_${pvIdn}`,
          name_th: prov.province_th,
          name_en: prov.province_en,
          province_th: prov.province_th,
          province_en: prov.province_en,
          province_code: prov.province_code,
          region_th: null, region_en: null, basin_th: null, basin_en: null,
          lat: null, lng: null, // GISTDA doesn't ship coords on this endpoint
          meta_json: JSON.stringify({ gistda_pv_idn: pvIdn, source: 'gistda.pm25.gistda.or.th' }),
        }
        const result = storeReadings({
          db, alerts, source: 'gistda_pm25', station,
          metrics: { pm25, pm25_avg24h: pm25Avg24h },
          obs_time, fetched_at, now,
          onLatest(metric, value) {
            if (metric === 'pm25' && isCurrentAirObservation(obs_time, collectedAt) && (!worst || value > worst.pm25)) {
              worst = { pm25: value, name_th: station.province_th, name_en: station.province_en, observedAt }
            }
          },
        })
        added += result
        if (result > 0) updated += 1
      }
    })

    if (rejected) log('warn', 'GISTDA rows with invalid province or observation time skipped', { rejected })
    if (added > 0) {
      bus.publish({
        kind: 'batch', source: 'gistda_pm25',
        severity: 0,
        title_th: `GISTDA PM2.5 +${added} ค่าใหม่ ครอบคลุม ${updated} จังหวัด`,
        title_en: `GISTDA PM2.5 +${added} new readings across ${updated} provinces`,
        payload: { seen: rows.length, added, updated },
      })
      if (worst && worst.pm25 >= CONFIG.thresholds.pm25Unhealthy) {
        bus.publish({
          kind: 'datum', source: 'gistda_pm25', severity: worst.pm25 >= CONFIG.thresholds.pm25VeryUnhealthy ? 2 : 1,
          title_th: `GISTDA: PM2.5 ค่าใหม่สูงสุด ${worst.pm25.toFixed(0)} µg/m³ ที่ ${worst.name_th}`,
          title_en: `GISTDA: highest new PM2.5 ${worst.pm25.toFixed(0)} µg/m³ at ${worst.name_en}`,
          payload: { pm25: worst.pm25, obs_time: new Date(worst.observedAt).toISOString() },
        })
      }
    }

    return { seen: rows.length, added, updated, rejected }
  },
}
