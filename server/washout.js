import { alignForecastRows, bangkokDate } from './forecastDays.js'
// Rain-Washout engine — AirDash's signature analysis. Wet deposition: rain
// scavenges airborne particles (below-cloud washout + in-cloud rainout), so a
// forecast rain event is a forecast dust-relief event. Field studies over
// Asian cities consistently show a single ≥5 mm event knocks PM2.5 down
// 15–30%, and sustained heavy rain 30–40%+ (PM10 responds even more —
// coarse particles scavenge easier).
//
// Per province we combine: what the air holds NOW (worst fresh PM2.5), how
// LIKELY rain is (Open-Meteo precipitation probability), and how MUCH is
// forecast (precipitation sum) into:
//   relief_if_rain_pct   — expected PM2.5 reduction IF the forecast rain falls
//   expected_relief_pct  — probability-weighted relief (the honest number)
//   projected_pm25       — the after-rain level if it does rain
//   band                 — none | light | moderate | strong
//
// This is a heuristic from published washout ratios, not dispersion modelling
// — the UI says so wherever these numbers show.
import { readTmdWeather } from './sources/tmd-relay.js'
import { num } from './util.js'
import { forecastBias } from './forecastBias.js'
import { reliefPct, reliefCurveBasis, reliefCeilingPct } from './washout-curve.js'
import { isThaiProvinceCode } from './provinces.js'

const FRESH_PM_HOURS = 6
const FRESH_FC_HOURS = 13
const FRESH_RAIN_HOURS = 26

// Expected PM2.5 reduction (%) if the forecast 24h rain amount actually falls.
// The curve itself lives in washout-curve.js — the single shared mapping used
// by every engine (danger.js previously carried a divergent 5/20/30/40 copy).
export function reliefIfRainPct(mm) {
  return reliefPct(mm)
}

// Washout band: amount AND probability must both clear the bar.
export function washoutBand(mm, prob) {
  // No forecast is not "no rain". On 2026-09-25..28 Open-Meteo's quota was
  // spent for days; this returned 'none' for all 77 provinces and the
  // dashboard told everyone "No rain relief expected" while Rayong's gauges
  // read 290 mm (audit 2026-09-28). Absence of data must read as absence.
  if (mm == null && prob == null) return 'unknown'
  const m = mm ?? 0
  const p = prob ?? 0
  if (m >= 15 && p >= 60) return 'strong'
  if (m >= 5 && p >= 40) return 'moderate'
  if (m >= 1 && p >= 25) return 'light'
  return 'none'
}

export const WASHOUT_LABELS = {
  strong: { th: 'ฝนล้างฝุ่นได้มาก', en: 'Strong washout expected' },
  moderate: { th: 'ฝนช่วยลดฝุ่นได้', en: 'Moderate washout likely' },
  light: { th: 'ฝนช่วยได้เล็กน้อย', en: 'Slight washout possible' },
  none: { th: 'ไม่มีฝนช่วยล้างฝุ่น', en: 'No rain relief expected' },
  unknown: { th: 'ไม่มีข้อมูลพยากรณ์ฝน', en: 'Rain forecast unavailable' },
}

// Relief-timeline labels — which forecast day first brings washout-grade
// (band moderate+) rain. day: 0 | 1 | 2 | null.
export const RELIEF_ETA_LABELS = {
  0: { th: 'ฝนช่วยล้างฝุ่นคืนนี้', en: 'washout rain today' },
  1: { th: 'ฝนช่วยล้างฝุ่นพรุ่งนี้', en: 'washout rain tomorrow' },
  2: { th: 'ฝนช่วยล้างฝุ่นมะรืนนี้', en: 'washout rain the day after' },
  none: { th: 'ยังไม่มีฝนใน 3 วัน', en: 'no washout rain in sight (3 days)' },
  unknown: { th: 'ไม่มีข้อมูลพยากรณ์ฝน', en: 'rain forecast unavailable' },
}

/** First forecast day (0/1/2) whose rain clears the moderate washout bar. */
export function reliefEta(days) {
  if ([0, 1, 2].every((d) => days?.[d]?.mm == null && days?.[d]?.prob == null)) {
    const l = RELIEF_ETA_LABELS.unknown
    return { day: null, unknown: true, label_th: l.th, label_en: l.en, mm: null, prob: null }
  }
  for (let d = 0; d < 3; d++) {
    const { mm, prob } = days[d] ?? {}
    const band = washoutBand(mm ?? null, prob ?? null)
    if (band === 'moderate' || band === 'strong') {
      const l = RELIEF_ETA_LABELS[d]
      return { day: d, label_th: l.th, label_en: l.en, mm: mm ?? null, prob: prob ?? null }
    }
  }
  const l = RELIEF_ETA_LABELS.none
  return { day: null, label_th: l.th, label_en: l.en, mm: null, prob: null }
}

function localCutoff(hoursAgo) {
  return new Date(Date.now() + 7 * 3600_000 - hoursAgo * 3600_000).toISOString().slice(0, 16)
}

/**
 * @param db
 * @param aerosol  Optional `{ mode, alpha, age_h }` from server/aerosol.js.
 *   The published relief curve is accumulation-mode PM2.5; coarse particles
 *   wash out markedly better because they sit outside the Greenfield gap. So
 *   when the aerosol reading says the air is coarse, the curve is evaluated on
 *   the coarse variant and the entry says so. OMITTING this argument keeps the
 *   published curve EXACTLY as before — a missing or unknown size must never
 *   move a published number, so the default is the conservative published one.
 */
export function createWashout(db, { aerosol = null } = {}) {
  let cache = null
  let cacheAt = 0
  // Resolved LAZILY, inside compute() — this engine is constructed at module
  // load, long before any AERONET reading exists, so capturing the mode here
  // would freeze it at null forever. Pass a function and it is re-read on each
  // (5-minute) compute; pass a plain object and it is fixed.
  const readAerosol = () => (typeof aerosol === 'function' ? aerosol() : aerosol)
  const modeOf = () => {
    const a = readAerosol()
    const mode = a?.mode === 'coarse' ? 'coarse' : null
    return { mode, basis: reliefCurveBasis(mode), ceiling: reliefCeilingPct(mode), alpha: a?.alpha ?? null, age_h: a?.age_h ?? null }
  }

  function latestByProvince(source, metrics, cutoff) {
    const placeholders = metrics.map(() => '?').join(',')
    return db.all(
      `SELECT l.metric, l.value, l.obs_time, l.station_key,
              s.province_code, s.province_th, s.province_en
       FROM latest l
       JOIN stations s ON s.source = l.source AND s.station_key = l.station_key
       WHERE l.source = ? AND l.metric IN (${placeholders})
         AND l.obs_time >= ? AND s.province_code IS NOT NULL`,
      source, ...metrics, cutoff,
    )
  }

  function compute() {
    const pmRows = latestByProvince('air4thai', ['pm25'], localCutoff(FRESH_PM_HOURS))
    const fcRows = alignForecastRows(latestByProvince('openmeteo',
      ['precip_fc_d0', 'precip_fc_48h', 'precip_prob_24h', 'precip_prob_48h',
       // Relief-timeline extension: per-day amounts + probabilities (d0/d1/d2).
       'precip_fc_d1', 'precip_fc_d2', 'precip_prob_d0', 'precip_prob_d1', 'precip_prob_d2'],
      localCutoff(FRESH_FC_HOURS)))
    const rainRows = latestByProvince('thaiwater_rain', ['rain_24h'], localCutoff(FRESH_RAIN_HOURS))
    // CAMS PM2.5 forecast — used only by the worse_before_better flag.
    const camsRows = alignForecastRows(latestByProvince('openmeteo_aq', ['pm25_fc_24h', 'pm25_fc_48h', 'pm25_fc_72h'], localCutoff(FRESH_FC_HOURS)))

    // TMD per-province forecast (rain chance only), for the fallback line.
    let tmd = null
    try {
      const rel = readTmdWeather(db)
      if (rel) tmd = new Map(rel.forecast.locations.filter((l) => l.province_code).map((l) => [String(l.province_code), l]))
    } catch { /* fallback is optional */ }

    const out = new Map()
    const entry = (row) => {
      // Skip gauges geocoded outside Thailand (e.g. HII stations across the
      // Myanmar border carry pseudo-codes like 10499) — never let them
      // mint a fake province row.
      if (!isThaiProvinceCode(row.province_code)) return null
      let e = out.get(row.province_code)
      if (!e) {
        e = {
          province_code: row.province_code, province_th: row.province_th, province_en: row.province_en,
          pm25: null, prob24: null, prob48: null,
          rain_fc_24: null, rain_fc_48: null, rain_obs_24: null,
          // Relief-timeline extension fields (additive, never breaking).
          fc_days: [{ mm: null, prob: null }, { mm: null, prob: null }, { mm: null, prob: null }],
          pm25_fc_24h: null, pm25_fc_48h: null,
        }
        out.set(row.province_code, e)
      }
      return e
    }

    // Worst fresh PM2.5 station per province — the air a resident actually breathes.
    for (const row of pmRows) {
      const e = entry(row)
      if (!e) continue
      const v = num(row.value)
      if (v !== null && (e.pm25 === null || v > e.pm25)) e.pm25 = v
    }
    for (const row of fcRows) {
      const e = entry(row)
      if (!e) continue
      const v = num(row.value)
      if (v === null) continue
      if (row.metric === 'precip_fc_d0') { e.rain_fc_24 = v; e.fc_days[0].mm = v }
      else if (row.metric === 'precip_fc_48h') e.rain_fc_48 = v
      else if (row.metric === 'precip_prob_24h') e.prob24 = v
      else if (row.metric === 'precip_prob_48h') e.prob48 = v
      else if (row.metric === 'precip_fc_d1') e.fc_days[1].mm = v
      else if (row.metric === 'precip_fc_d2') e.fc_days[2].mm = v
      else if (row.metric === 'precip_prob_d0') { e.fc_days[0].prob = v; e.prob24 = v }
      else if (row.metric === 'precip_prob_d1') e.fc_days[1].prob = v
      else if (row.metric === 'precip_prob_d2') e.fc_days[2].prob = v
    }
    // CAMS PM2.5 forecast per province — worse_before_better input. Bias-
    // corrected: it is compared against the GROUND reading, so raw CAMS
    // (~1.5× low) made "worse tomorrow" almost impossible to trigger.
    const bias = forecastBias(db)
    for (const row of camsRows) {
      const e = entry(row)
      if (!e) continue
      const v = bias.adjust(row.province_code, num(row.value))
      if (v === null) continue
      if (row.metric === 'pm25_fc_24h') e.pm25_fc_24h = v
      else if (row.metric === 'pm25_fc_48h') e.pm25_fc_48h = v
    }
    // Max observed 24h rain gauge per province — is washout already underway?
    for (const row of rainRows) {
      const e = entry(row)
      if (!e) continue
      const v = num(row.value)
      if (v !== null && (e.rain_obs_24 === null || v > e.rain_obs_24)) e.rain_obs_24 = v
    }

    // Resolved ONCE per compute, not once per province: dominantAerosol runs
    // a query, and calling it 77 times per cycle both wastes work and lets a
    // single national reading be interpreted 77 separate ways.
    const { mode: aerosolMode, basis: aerosolBasis, ceiling: aerosolCeiling,
      alpha: aerosolAlpha, age_h: aerosolAgeH } = modeOf()

    for (const e of out.values()) {
      // Size-aware: coarse aerosol is removed more efficiently than
      // accumulation-mode PM2.5, so the same rain clears more of it. The basis
      // is published on every entry so no reader has to guess which curve
      // produced the number beside it.
            e.aerosol_mode = aerosolMode
      e.curve_basis = aerosolBasis
      e.relief_ceiling_pct = aerosolCeiling
      e.aerosol_alpha = aerosolAlpha
      e.aerosol_age_h = aerosolAgeH
      e.relief_if_rain_pct = reliefPct(e.rain_fc_24, aerosolMode)
      e.expected_relief_pct = Math.round(e.relief_if_rain_pct * (e.prob24 ?? 0)) / 100
      e.band = washoutBand(e.rain_fc_24, e.prob24)
      e.forecast_available = e.band !== 'unknown'
      // TMD fallback: the Thai Meteorological Department's rain CHANCE per day
      // (relayed from FloodDash, server/sources/tmd-relay.js). It has no rain
      // AMOUNT, so it cannot produce a relief % — it is shown as information,
      // never folded into the band.
      if (!e.forecast_available && tmd) {
        const loc = tmd.get(e.province_code)
        if (loc) e.tmd_rain_pct = loc.days.slice(0, 3).map((d) => d?.rain_pct ?? null)
      }
      e.projected_pm25 = e.pm25 !== null
        ? Math.round(e.pm25 * (1 - e.relief_if_rain_pct / 100))
        : null
      e.helps_dust = e.pm25 !== null && e.pm25 > 25 && (e.band === 'moderate' || e.band === 'strong')

      // ── Relief timeline (additive fields) ─────────────────────────────
      // Which forecast day first brings washout-grade (moderate+) rain?
      e.relief_eta = reliefEta(e.fc_days)
      // worse_before_better: CAMS says PM2.5 climbs >25% above the current
      // level at a horizon that arrives BEFORE the washout rain does —
      // i.e. prepare now, relief comes later (or not within 3 days).
      const etaDay = e.relief_eta.day
      const worse24 = e.pm25 !== null && e.pm25_fc_24h !== null
        && e.pm25_fc_24h > e.pm25 * 1.25 && (etaDay === null || etaDay >= 1)
      const worse48 = e.pm25 !== null && e.pm25_fc_48h !== null
        && e.pm25_fc_48h > e.pm25 * 1.25 && (etaDay === null || etaDay >= 2)
      e.worse_before_better = worse24 || worse48
    }
    return out
  }

  return {
    all() {
      const now = Date.now()
      if (!cache || now - cacheAt > 60_000 || bangkokDate(now) !== bangkokDate(cacheAt)) { cache = compute(); cacheAt = now }
      return cache
    },
    forProvince(code) {
      return this.all().get(code) ?? null
    },
  }
}
