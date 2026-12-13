import { bangkokDate, dailyForecastSeries } from '../forecastDays.js'
// Open-Meteo 3-day weather forecast per province: precipitation amount AND
// probability (the washout engine's key input), plus wind (ventilation /
// stagnation proxy). One multi-point call over all 77 province centroids
// from the DOPA registry (public/geo/provinces.json).
import { CONFIG } from '../config.js'
import { fetchJson, validNum } from '../util.js'
import { storeReadings } from './thaiwater-common.js'
import { allProvinces } from '../provinces.js'
import { hazeRequestHash, offerHazeCapture } from '../hazeArchiveHooks.js'
import { parseProvinceHourlyWeather, provinceHourlyWeatherEnabled, PROVINCE_HOURLY_FIELDS, PROVINCE_HOURLY_WEATHER_KEY } from './province-hourly-weather.js'

const BASE = 'https://api.open-meteo.com/v1/forecast'
const MAX_POINTS = 100 // Open-Meteo multi-point limit safety
const RECOVER_DAILY = 'openmeteo_hourly_retry_daily'
const daily = 'precipitation_sum,precipitation_probability_max,wind_speed_10m_max,wind_direction_10m_dominant'
const current = 'temperature_2m,relative_humidity_2m,apparent_temperature'

export function provinceWeatherUrl(provinces, hourlyWeather = false) {
  const url = new URL(BASE)
  url.search = new URLSearchParams({
    latitude: provinces.map(p => p.lat.toFixed(3)).join(','),
    longitude: provinces.map(p => p.lng.toFixed(3)).join(','),
    current, daily, forecast_days: '3', timezone: 'Asia/Bangkok',
    ...(hourlyWeather && { hourly: PROVINCE_HOURLY_FIELDS.join(','), wind_speed_unit: 'kmh' }),
  })
  return url
}

export function matchesWeatherLocation(row, province, i) {
  return Number.isFinite(row?.latitude) && Number.isFinite(row?.longitude)
    && Math.abs(row.latitude - Number(province.lat.toFixed(3))) <= 0.4
    && Math.abs(row.longitude - Number(province.lng.toFixed(3))) <= 0.4
    && (row.location_id == null || row.location_id === i) && row.utc_offset_seconds === 25_200
}

export default {
  name: 'openmeteo',
  version: 3, // bump when the fetch/parse logic changes → runs at next boot
  label_th: 'พยากรณ์ฝน/ลม Open-Meteo',
  label_en: 'Open-Meteo rain & wind forecast',
  intervalMs: CONFIG.intervals.openmeteo,
  enabled: true,

  async run({ db, bus, alerts, hazeArchive }, {
    fetcher = fetchJson, clock = Date.now, hourlyWeather = provinceHourlyWeatherEnabled(),
  } = {}) {
    const provinces = allProvinces().slice(0, MAX_POINTS)

    const recovering = hourlyWeather && db.kvGet(RECOVER_DAILY) === '1'
    const combined = hourlyWeather && !recovering
    const url = provinceWeatherUrl(provinces, combined)
    const requestedAt = clock()
    let results, runs, receivedAt
    try {
      const json = await fetcher(url.href, { timeoutMs: 45_000 })
      results = Array.isArray(json) ? json : [json]
      if (results.length !== provinces.length) throw new Error('Open-Meteo weather location count mismatch')
      if (combined && !results.every((row, i) => matchesWeatherLocation(row, provinces[i], i))) {
        throw new Error('Open-Meteo weather location or timezone mismatch')
      }
      receivedAt = clock()
      runs = results.map(result => dailyForecastSeries(result?.daily?.time, requestedAt, receivedAt))
      if (!runs.some(Boolean)) throw new Error('Open-Meteo response has no valid daily dates')
    } catch (error) {
      if (combined) db.kvSet(RECOVER_DAILY, '1')
      throw error
    }
    const fetched_at = new Date(receivedAt).toISOString()
    const now = fetched_at
    // Issue-hour timestamp: each 3-hour poll stores a fresh forecast row set.
    let added = 0
    let rainyProvinces = 0
    const bestWashout = []

    db.tx(() => {
      provinces.forEach((p, i) => {
        const d = results[i]?.daily
        const c = results[i]?.current
        const obs_time = runs[i]
        if (!d || !obs_time) return
        const val = (arr, idx) => (idx < d.time.length && Array.isArray(arr) && Number.isFinite(arr[idx]) ? arr[idx] : null)

        // Sanity-bound each metric. Open-Meteo's forecast can occasionally
        // ship a nonsense value (the wind speed units have flipped on
        // their API more than once over the years), and a 2000 mm/day
        // precipitation forecast or a 1000 km/h wind reading would
        // skew the washout engine and the danger score.
        const sums = [0, 1, 2].map((k) => validNum(val(d.precipitation_sum, k), 'rain_24h', 'openmeteo'))
        const probs = [0, 1, 2].map((k) => val(d.precipitation_probability_max, k))
        const winds = [0, 1, 2].map((k) => validNum(val(d.wind_speed_10m_max, k), 'wind_speed', 'openmeteo'))
        const windDirs = [0, 1].map((k) => validNum(val(d.wind_direction_10m_dominant, k), 'wind_dir', 'openmeteo'))

        // Live temperature / humidity / apparent temperature — used by the
        // Danger Score to capture heat-amplification and hygroscopic-growth
        // effects on the same air mass. Open-Meteo's `current` is the
        // model-time at request, which for our 3-hourly poll cadence is
        // fresh enough for the daily-mean score the Danger Score reports.
        const tempC = c ? validNum(c.temperature_2m, 'temperature', 'openmeteo') : null
        const rh = c ? validNum(c.relative_humidity_2m, 'humidity', 'openmeteo') : null
        const apparentC = c ? validNum(c.apparent_temperature, 'temperature', 'openmeteo') : null

        const next48 = sums[0] !== null && sums[1] !== null ? sums[0] + sums[1] : null
        const prob48 = probs[0] !== null && probs[1] !== null ? Math.max(probs[0], probs[1]) : (probs[0] ?? probs[1])

        if (obs_time.startsWith(bangkokDate(receivedAt)) && probs[0] !== null && sums[0] !== null &&
            probs[0] >= 40 && sums[0] >= CONFIG.thresholds.rainWashout24h) {
          rainyProvinces += 1
          bestWashout.push({ p, mm: sums[0], prob: probs[0] })
        }

        const station = {
          station_key: p.province_code,
          name_th: p.province_th, name_en: p.province_en,
          province_th: p.province_th, province_en: p.province_en,
          province_code: p.province_code,
          region_th: null, region_en: null,
          basin_th: null, basin_en: null,
          lat: p.lat, lng: p.lng,
          meta_json: JSON.stringify({ centroid: 'dopa_registry' }),
        }

        added += storeReadings({
          db, alerts, source: 'openmeteo', station,
          metrics: {
            precip_fc_d0: sums[0], precip_fc_d1: sums[1], precip_fc_d2: sums[2],
            precip_fc_48h: next48,
            precip_prob_d0: probs[0], precip_prob_d1: probs[1], precip_prob_d2: probs[2],
            precip_prob_24h: probs[0], precip_prob_48h: prob48,
            wind_fc_kmh: winds[0], wind_fc_d1: winds[1],
            wind_dir_d0: windDirs[0], wind_dir_d1: windDirs[1],
            temp_c: tempC, rh_pct: rh, apparent_c: apparentC,
          },
          obs_time, fetched_at, now,
        })
      })
    })

    if (recovering) db.kvSet(RECOVER_DAILY, '0')
    if (combined) {
      const optional = parseProvinceHourlyWeather(results, provinces, requestedAt, receivedAt)
      if (optional) {
        db.kvSet(PROVINCE_HOURLY_WEATHER_KEY, JSON.stringify(optional))
        if (hazeArchive) offerHazeCapture(hazeArchive, 'weather', {
          receipt: { ...optional, units: { precipitation_mm: 'mm', precipitation_probability: '%',
            wind_speed_10m: 'km/h', wind_direction_10m: '°' } },
          request_hash: hazeRequestHash(url.href),
        })
      }
    }

    if (added > 0) {
      bus.publish({
        kind: 'batch', source: 'openmeteo',
        severity: 0,
        title_th: `พยากรณ์ฝน/ลม ${provinces.length} จังหวัด · ฝนพอช่วยล้างฝุ่นได้ ${rainyProvinces} จังหวัด`,
        title_en: `Rain & wind forecast for ${provinces.length} provinces · washout-grade rain likely in ${rainyProvinces}`,
        payload: { provinces: provinces.length, added, rainyProvinces },
      })
      for (const { p, mm, prob } of bestWashout.sort((a, b) => b.mm - a.mm).slice(0, 3)) {
        bus.publish({
          kind: 'datum', source: 'openmeteo', station_key: p.province_code, severity: 0,
          title_th: `คาดฝน 24 ชม. ${mm.toFixed(0)} มม. (โอกาส ${prob.toFixed(0)}%) จ.${p.province_th} — ช่วยล้างฝุ่น`,
          title_en: `Forecast 24h rain ${mm.toFixed(0)} mm (${prob.toFixed(0)}% chance) in ${p.province_en} — dust washout likely`,
          payload: { precip_fc_d0: mm, precip_prob_24h: prob },
        })
      }
    }

    return { seen: provinces.length, added }
  },
}
