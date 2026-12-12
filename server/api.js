import { alignForecastRows, bangkokDate, forecastDates } from './forecastDays.js'
import { relevantNewsRow } from './newsRelevance.js'
import { createRegionalOverviewReader } from './regionalOverviewCache.js'
import { regionalWind } from './sources/regional-wind.js'
import { regionalFlood } from './regionalFlood.js'
import { regionalFires } from './regionalFires.js'
import { pmObservationCoverage } from './observationCoverage.js'
import { allProvinces } from './provinces.js'
import { pollutionOutlook } from './pollutionOutlook.js'
import { COUNTRIES, REGIONAL_RESOURCES, readSingapore, thailandRows, observationStatus } from './region.js'
import { burnAreaPayload } from './burnArea.js'
// JSON + SSE API surface consumed by the dashboard frontend.
import { json, readBody, prebuild, sendPrebuilt, sendFile, SECURITY_HEADERS } from './http.js'
import { allow } from './ratelimit.js'
import { CONFIG } from './config.js'
import { WASHOUT_LABELS, reliefIfRainPct, washoutBand } from './washout.js'
import { pm25Score } from './risk.js'
import { classifyOni } from './sources/enso.js'
import { FOCUS_AREAS, FOCUS_BY_ID } from './focus.js'
import { SOURCES, EXPORT_INFO, DATA_CHAIN } from './sources-catalog.js'
import { profileFor, DUST_PROFILE_METHOD } from './dustProfile.js'
import { listExportDays, buildDailyExport, dailyToCsv, buildFullExport, fullToCsv } from './export.js'
import { listWeeklyExports, getExportPath, buildWeeklyExport as buildWeeklyExportJob, startWeeklyBuild, getBuildState } from './weeklyExport.js'
import { libraryToc, searchLibrary, libraryDoc } from './library.js'
import { searchGazetteer, placeDetail, searchTambons, searchDistricts, lookupPostal, lookupPlace, resolvePlaceSlug } from './gazetteer.js'
import { buildTwin, readAppVersion, currentAppVersion } from './twin.js'
import { weatherAtDb, haversineKm } from './weather.js'
import { buildSkill } from './skill.js'
import { readTmdWeather } from './sources/tmd-relay.js'
import { AERONET_STATIONS } from './sources/aeronet.js'
import { provinceVerdict } from './verdict.js'
import { readFileSync } from 'node:fs'
import { previewPath } from './vision/frameStore.js'
import { gzipSync, gunzipSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const __dirname = dirname(fileURLToPath(import.meta.url))
const GEO_DIR = join(__dirname, '..', 'public', 'geo')
// Export caches (see GET /api/export/daily and /api/export/full).
const dailyExportCache = new Map()   // day -> { bundle, at }, insertion-ordered, capped at 60
const fullExportCache = { csv: null, json: null, lastBuildAt: 0 }
const provinceBoundariesGeoJson = JSON.parse(
  readFileSync(join(GEO_DIR, 'province-boundaries.geojson'), 'utf8'))
import { buildInsights } from './insights.js'
import { log } from './util.js'
import { composeAll as composeAllCctv, listSources as listCctvSources } from './sources/cctvRegistry.js'
import { hydrateOnce as hydrateCctvHealth, getHealth as getCctvHealth } from './sources/cctvHealthStore.js'
import { coverageReport } from './vision/coverage.js'
import { pairAir, hazeEyes, northHazeCams } from './airCctv.js'
import { airStationsNow } from './airStationsNow.js'
import { composeWitness } from './witness.js'
import { indexLatestFrames, withVision, pictureFlags, summarizeLooks, describeVision, VISION_WINDOW_H } from './vision/visionLook.js'
import { sensorHealth } from './sensors.js'
import { harmPayload, HARM_METHOD } from './harm.js'
import { watchdogStatus, dbOnExternalVolume, archiveStatus } from './opsSentinel.js'
import { diskStatus } from './diskGuard.js'
import { futureRejects, badObsRejects, SERIES_INDEX } from './db.js'
import { forecastBias } from './forecastBias.js'
import { computeSmoke, SMOKE_METHOD } from './smoke.js'
import { hazeEvidence } from './vision/hazeEvidence.js'
import { aerosolProfile, guidanceFor, AEROSOL_METHOD } from './aerosol.js'
import { CAMS_HOURLY_KEY } from './sources/openmeteo-aq.js'

/** Fold Effective Harm onto each risk province row (Danger-style join). */
function foldHarm(provinces, harmEngine) {
  if (!harmEngine || !provinces?.length) return
  const byCode = new Map(harmEngine.get().map((h) => [h.province_code, h]))
  for (const p of provinces) {
    const h = p.province_code != null ? byCode.get(String(p.province_code)) : null
    p.harm = harmPayload(h)
  }
}

// Honest degraded-state payload for the optional LINE per-token push module
// (linePush.js). When the module or its table is absent on a deployment the
// /api/line/* routes answer 503 with this note instead of 500ing (and never
// leak resolver paths or stack details to the client).
const LINE_PUSH_UNAVAILABLE = {
  error: 'LINE push not available',
  note_th: 'ระบบแจ้งเตือนผ่าน LINE ยังไม่เปิดใช้งานบนเซิร์ฟเวอร์นี้',
  note_en: 'LINE push notifications are not enabled on this deployment',
}

// Same idea for the Telegram per-chat push module (telegramPush.js).
const TELEGRAM_PUSH_UNAVAILABLE = {
  error: 'Telegram push not available',
  note_th: 'ระบบแจ้งเตือนผ่าน Telegram ยังไม่เปิดใช้งานบนเซิร์ฟเวอร์นี้',
  note_en: 'Telegram push notifications are not enabled on this deployment',
}

// Cache for /api/series/daily — its GROUP BYs scan the huge readings table and
// would freeze the synchronous event loop on every OVERVIEW load otherwise.
const SERIES_DAILY_TTL_MS = 30 * 60_000 // daily bars barely move intraday; recompute rarely

// Pre-gzipped snapshot bytes, shared across concurrent clients (SSE keeps them
// live between fetches, so a few seconds of staleness is invisible).
let snapshotCache = null // { at, built:{ body, gz } }
const SNAPSHOT_TTL_MS = 6_000
// /api/twin: same idea, longer TTL — it is a 77-row summary that the
// FloodDash twin and other dashboards poll every few minutes.
let twinCache = null // { at, built:{ body, gz } }
let weatherCache = null // GET /api/weather (relayed TMD), prebuilt gzip
let skillCache = null // GET /api/skill — a 60-day replay, cached an hour
const SKILL_TTL_MS = 3_600_000
const WEATHER_TTL_MS = 60_000
const TWIN_TTL_MS = 30_000
// The release version comes from ops.html ON DISK via currentAppVersion()
// (twin.js) with a 60s TTL — NOT a boot-time const: a frontend-only deploy
// must be visible in /api/health without a server restart (the old
// readAppVersion-at-boot left /api/health reporting a stale version
// forever after frontend deploys).

// Cache for /api/insights — buildInsights + sensorHealth scan readings and cost
// ~0.7s; without a cache, N concurrent loads each recompute serially on the one
// event loop. Insights move on the ingest cadence (minutes), so short staleness
// is invisible. One computed payload is shared across all clients.
let insightsCache = null // { at, payload }
const INSIGHTS_TTL_MS = 60_000

// Alert-ledger roll-up for the research paper. The GROUP BY scans the whole
// alerts table, so it is cached like the daily aggregates rather than run
// per request.
let alertSummaryCache = null // { at, body }
const ALERT_SUMMARY_TTL_MS = 10 * 60_000


// airStationsNow moved to its own module (server/airStationsNow.js) so the
// haze-vision scheduler source can pair frames to stations without importing
// the whole route table. See that file for why.
let hazeEyesCache = null

// Shared by /api/cctv/haze-eyes and /api/witness. The catalog fetch is the
// expensive part; a 2-minute cache means the Window and the map ask once.
async function loadHazeEyes(db, { limit = 12, minPm25 = 25, includeDown = false } = {}) {
  const ck = `${limit}|${minPm25}|${includeDown ? 'd' : ''}`
  if (hazeEyesCache?.ck === ck && Date.now() - hazeEyesCache.at <= 120_000) return hazeEyesCache.body
  hydrateCctvHealth(db)
  const cat = await composeAllCctv({ timeoutMs: 30_000 })
  const stations = airStationsNow(db)
  const visionIdx = loadVisionIndex(db)
  const paired = pairAir(cat.cameras, stations)
  let eyes = hazeEyes(cat.cameras, stations, { limit, minPm25, includeDown })
  const byId = new Map(paired.map((c) => [`${c.source}:${c.id}`, c]))
  eyes = eyes.map((e) => {
    const full = byId.get(`${e.camera.source}:${e.camera.id}`) ?? e.camera
    return { ...e, camera: { ...full, vision: describeVision(visionIdx.get(`${full.source}:${full.id}`)) } }
  })
  const flags = pictureFlags(paired, visionIdx, { limit: 8 })
  const body = {
    generated_at: new Date().toISOString(), min_pm25: minPm25, include_down: includeDown,
    count: eyes.length, health: cat.health, eyes,
    picture_flags: flags,
    sampled_cameras: withVision(paired, visionIdx).filter(c => c.vision?.frame_url && c.vision.quality_status !== 'blank')
      .sort((a,b) => String(b.vision.observed_at).localeCompare(String(a.vision.observed_at))).slice(0, 8),
    vision_summary: summarizeLooks(visionIdx),
    vision_note_th: 'คะแนนจากภาพเป็นลักษณะที่เห็น ไม่ใช่ค่าฝุ่น — ตัวเลข µg/m³ คือสถานีวัด',
    vision_note_en: 'A picture score is what the frame looks like, not a concentration — the µg/m³ number is the station',
  }
  hazeEyesCache = { ck, at: Date.now(), body }
  return body
}

// Attach places[] (every province/district the headline names) and drop the
// raw JSON column. A row not yet retagged falls back to its single stored pin.
function withNewsPlaces(rows) {
  return rows.filter(relevantNewsRow).map((n) => {
    let places = null
    if (n.places_json) {
      try {
        const parsed = JSON.parse(n.places_json)
        if (Array.isArray(parsed)) places = parsed
      } catch { /* keep the single stored pin */ }
    }
    if (!places && n.province_code) {
      places = [{
        kind: 'province', province_code: n.province_code,
        province_th: n.province_th, province_en: n.province_en,
        name_th: n.province_th, name_en: n.province_en,
        lat: n.lat, lng: n.lng, coord: 'province',
      }]
    }
    const { places_json, ...rest } = n
    return { ...rest, places: places ?? [] }
  })
}

// Latest camera-frame look, shared by the CCTV routes. The table is small
// (one row per sample) and the window is a few hours, so this is a single
// indexed read. A missing table must not 500 the catalog — db.all throws
// synchronously, so this is try/catch, not a promise .catch.
function loadVisionIndex(db) {
  try {
    const since = new Date(Date.now() - VISION_WINDOW_H * 3600_000).toISOString()
    const rows = db.all(
      `SELECT camera_key, obs_time, haze_index, tint_hint, pm25,
              haze_status, contrast_loss, baseline_samples, has_preview
       FROM cctv_haze_frames WHERE obs_time >= ? AND haze_status IS NOT NULL`, since)
    return indexLatestFrames(rows)
  } catch (e) {
    log('warn', 'vision index unavailable', { error: String(e) })
    return new Map()
  }
}
const clamp = (n, lo, hi, dflt) => {
  // Number(null) === 0, so an absent query param must fall back explicitly.
  if (n === null || n === undefined || n === '') return dflt
  const v = Number(n)
  return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : dflt
}

/** Escape LIKE wildcards so user input is matched literally. */
function escapeLike(q) {
  return q.replace(/[%_\\]/g, (c) => `\\${c}`)
}

// Missing/blank coordinates must not become (0, 0) via Number(null).
// These three lookups describe Thailand; reject points outside coverage.
function coordinates(url) {
  const rawLat = url.searchParams.get('lat')
  const rawLng = url.searchParams.get('lng')
  if (!rawLat?.trim() || !rawLng?.trim()) return null
  const lat = Number(rawLat), lng = Number(rawLng)
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  if (lat < 4 || lat > 22 || lng < 95 || lng > 108) return null
  return { lat, lng }
}

function safeMeta(json) {
  if (!json) return null
  try { return JSON.parse(json) } catch { return null }
}

/** Pivot latest-readings rows into one object per station.
 *
 *  maxAgeH: drop any metric older than this (Bangkok-local obs_time), set the
 *  station's obs_time from the metrics that survive, and drop stations with
 *  nothing fresh. Before this (audit 2026-09-28) there was no age cutoff at
 *  all: mobile unit 32t's PM2.5 from 2026-07-17 was the HIGHEST reading on the
 *  national map, and 72t's PM2.5 from 09-15 was stamped with today's time
 *  because its placeholder AQI 0 was fresh. The windows match the ones the
 *  risk engine already scores with (risk.js FRESH_*_HOURS). */
function pivotLatest(db, source, metrics, { maxAgeH = null } = {}) {
  const cutoff = maxAgeH == null ? null
    : new Date(Date.now() + 7 * 3600_000 - maxAgeH * 3600_000).toISOString().slice(0, 16)
  const placeholders = metrics.map(() => '?').join(',')
  const latest = db.all(
    `SELECT l.station_key, l.metric, l.value, l.obs_time,
            s.name_th, s.name_en, s.province_th, s.province_en, s.province_code,
            s.region_th, s.region_en, s.basin_th, s.basin_en, s.lat, s.lng, s.meta_json
     FROM latest l
     JOIN stations s ON s.source = l.source AND s.station_key = l.station_key
     WHERE l.source = ? AND l.metric IN (${placeholders})`,
    source, ...metrics,
  )
  const rows = maxAgeH === 13 ? alignForecastRows(latest) : latest
  const byStation = new Map()
  for (const r of rows) {
    if (cutoff && r.obs_time < cutoff) continue
    // Air4Thai publishes AQI 0 as a placeholder when it has no reading (an
    // AQI of exactly 0 needs every pollutant at zero). Treat it as missing.
    if (source === 'air4thai' && r.metric === 'aqi' && !(r.value > 0)) continue
    let st = byStation.get(r.station_key)
    if (!st) {
      st = {
        key: r.station_key, name_th: r.name_th, name_en: r.name_en,
        province_th: r.province_th, province_en: r.province_en, province_code: r.province_code,
        region_th: r.region_th, region_en: r.region_en, basin_th: r.basin_th, basin_en: r.basin_en,
        lat: r.lat, lng: r.lng, meta: safeMeta(r.meta_json),
        obs_time: '',
      }
      byStation.set(r.station_key, st)
    }
    st[r.metric] = r.value
    if (r.metric === 'pm25') st.pm25_time = r.obs_time
    if (r.obs_time > st.obs_time) st.obs_time = r.obs_time
  }
  return [...byStation.values()]
}


/** Summarize pipeline freshness for /api/health.
 *  Process can be up while every ingest is silently dead — historically
 *  /api/health said ok:true with no way to tell. This stays a 200 JSON
 *  field (watchdog uses /api/ping for liveness); operators/UI read data_ok. */
function summarizeDataFreshness(sources) {
  const now = Date.now()
  let worstStatus = 'ok'
  let oldest = { source: null, age_s: 0 }
  let okCount = 0
  let total = 0
  const unconfigured = []
  for (const [name, s] of Object.entries(sources || {})) {
    // A source with no operator key (DustBoy, IMERG) runs "ok" doing nothing.
    // Counting it healthy hid two dead feeds for weeks; list it instead.
    if (s?.unconfigured) { unconfigured.push(name); continue }
    total++
    if (!s?.lastOk) {
      if (worstStatus === 'ok') worstStatus = 'unknown'
      continue
    }
    const t = new Date(s.lastOk).getTime()
    if (!Number.isFinite(t)) {
      if (worstStatus === 'ok') worstStatus = 'unknown'
      continue
    }
    const age_s = Math.max(0, Math.round((now - t) / 1000))
    const interval_s = Math.max(60, Math.round((s.intervalMs || 900_000) / 1000))
    let status = 'ok'
    if (age_s > interval_s * 3) status = 'stale'
    else if (age_s > interval_s * 1.5) status = 'warn'
    else okCount++
    const rank = { ok: 0, unknown: 1, warn: 2, stale: 3 }
    if (rank[status] > rank[worstStatus]) worstStatus = status
    if (age_s >= oldest.age_s) oldest = { source: name, age_s }
  }
  return {
    status: worstStatus,
    data_ok: worstStatus !== 'stale',
    oldest_source: oldest.source,
    oldest_age_s: oldest.age_s || null,
    sources_ok: okCount,
    sources_total: total,
    sources_unconfigured: unconfigured,
  }
}

export function buildRoutes({ db, bus, scheduler, riskEngine, washout, danger, harm, causes, patterns, rag, faq, line, telegram, telegramBroadcaster, science, startedAt }) {
  // The model outlook, cached in memory for ten minutes. The underlying
  // CAMS run is issued every few hours, so a short cache costs nothing and
  // keeps the map's horizon from re-reading the grid on every click.
  //
  // An UNAVAILABLE payload is not cached: the model being stale or missing
  // is a moment, not a state, and caching the failure for ten minutes kept
  // the map's horizon switched off long after the model came back.
  const seriesDailyCache = new Map()
  let outlookCache = { at: 0, payload: null }
  const readOutlook = () => {
    if (outlookCache.payload?.available && Date.now() - outlookCache.at < 10 * 60_000) return outlookCache.payload
    const payload = pollutionOutlook(db, forecastBias(db, { cachedOnly: true }))
    if (payload.available) outlookCache = { at: Date.now(), payload }
    else outlookCache = { at: 0, payload: null }
    return payload
  }
  const readRegionalOverview = createRegionalOverviewReader(db, async () => {
      const sg = await readSingapore()
      const observations = [...thailandRows(airStationsNow(db)), ...sg.readings.map(r => ({ ...r, status: observationStatus(r.observed_at) }))]
      return {
        generated_at: new Date().toISOString(), countries: COUNTRIES, resources: REGIONAL_RESOURCES,
        pollution_outlook: pollutionOutlook(db, forecastBias(db, { cachedOnly: true })),
        observations, singapore: { available: sg.available, fetched_at: sg.fetched_at, error: sg.error },
        regional_wind: regionalWind(db),
        fires: regionalFires(db),
        flood: regionalFlood(db),
        method: 'Partial regional overview, not a harmonized country ranking. Native averaging periods differ. Missing data is unknown. Stale means older than 90 minutes. No national indices are converted or blended.',
      }
  })
  return {
    'GET /api/sensors/health': (req, res, url) => {
      const h = sensorHealth(db)
      // The full payload carries every flagged station in every province
      // (~400 KB). The research paper only needs the roll-up, so `?summary=1`
      // returns the counts and the overall score without the lists.
      if (url.searchParams.get('summary') === '1') {
        return json(res, 200, {
          updated: new Date().toISOString(),
          quality_score: h.quality_score,
          summary: h.summary,
        })
      }
      json(res, 200, h)
    },

    // CSV export of suspect stations for field crews to print and
    // tick off as they go physically fix the gauges. Audit
    // recommendation: "the dead sensor is more useful as a list of
    // things to dispatch crews to, not just a number on the dashboard".
    // One row per flagged station with all the coordinates + flags
    // a field tech needs on a printout. UTF-8 BOM for Excel.
    'GET /api/sensors/dead.csv': (req, res) => {
      const h = sensorHealth(db)
      const rows = [
        ['source', 'station_key', 'name_th', 'name_en', 'province_th',
         'province_en', 'lat', 'lng', 'last_seen', 'age_hours',
         'flags', 'metric', 'value', 'body_th', 'body_en'],
      ]
      const flagSet = (flags) => (flags ?? []).join('|')
      for (const arr of [h.by_flag.stale, h.by_flag.flatline, h.by_flag.outlier, h.by_flag.mismatch]) {
        for (const s of arr) {
          rows.push([
            s.source ?? '',
            s.station_key ?? '',
            s.name_th ?? '',
            s.name_en ?? '',
            s.province_th ?? '',
            s.province_en ?? '',
            s.lat ?? '',
            s.lng ?? '',
            s.last_seen ?? '',
            s.age_hours ?? '',
            flagSet(s.flags),
            s.metric ?? '',
            s.value ?? '',
            s.body_th ?? '',
            s.body_en ?? '',
          ])
        }
      }
      const escape = (v) => {
        const s = v == null ? '' : String(v)
        return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
      }
      const csv = '\uFEFF' + rows.map((r) => r.map(escape).join(',')).join('\n') + '\n'
      res.writeHead(200, {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': `attachment; filename="airdash-dead-sensors-${new Date().toISOString().slice(0, 10)}.csv"`,
      })
      res.end(csv)
    },

    // ── Science engine — research-backed health/economics/ecology math ────
    // National + all-77-province rollup with "science receipts" (formulas,
    // constants, citations) for the UI formula wall. 60s TTL inside the
    // engine; this handler is a thin pass-through like /api/risk.
    'GET /api/science': (req, res) => {
      if (!science) return json(res, 503, { error: 'science engine not available' })
      json(res, 200, science.get())
    },

    // Personal exposure card: one profile, one place, one activity.
    //   ?pm25=<number>     explicit value wins over everything
    //   ?province=<code>   DOPA code — uses that province's current PM2.5
    //   ?profile=kid|teen|adult|athlete|senior|pregnant|asthma
    //   ?outdoorMin=<n>    minutes outdoors (default 60)
    //   ?activity=rest|moderate|heavy
    'GET /api/science/personal': (req, res, url) => {
      if (!science) return json(res, 503, { error: 'science engine not available' })
      const pmRaw = url.searchParams.get('pm25')
      const pm25 = pmRaw === null || pmRaw === '' ? null : Number(pmRaw)
      if (pm25 !== null && !Number.isFinite(pm25)) return json(res, 400, { error: 'pm25 must be a number' })
      const outRaw = url.searchParams.get('outdoorMin')
      const outdoorMin = outRaw === null || outRaw === '' ? undefined : Number(outRaw)
      if (outdoorMin !== undefined && !Number.isFinite(outdoorMin)) return json(res, 400, { error: 'outdoorMin must be a number' })
      json(res, 200, science.personal({
        pm25,
        province: url.searchParams.get('province') ?? undefined,
        profile: url.searchParams.get('profile') ?? 'adult',
        outdoorMin,
        activity: url.searchParams.get('activity') ?? 'rest',
      }))
    },

    // Liveness probe — does ZERO DB work and no I/O, so the watchdog can
    // tell "event loop is alive" apart from "DB is slow right now". A
    // a 25–45s thaiwater_rain ingest used to make the previous /api/health
    // unresponsive (synchronous event loop), which the watchdog then
    // misread as a crashed server and killed (cf. the 09:23 boot loop
    // and the 16:00 / 17:00 false "PROBLEM" reports). /api/ping is the
    // canonical "is the JS event loop running?" probe.
    'GET /api/ping': (req, res) => {
      res.setHeader('cache-control', 'no-store')
      res.statusCode = 200
      res.end('pong')
    },

    'GET /api/health': (req, res) => {
      const dbStats = {}
      // These tables are small (≤ tens of thousands of rows) — COUNT is fast.
      for (const table of ['stations', 'events', 'alerts', 'news_items', 'rag_docs', 'readings_hourly']) {
        dbStats[table] = db.get(`SELECT COUNT(*) AS n FROM ${table}`).n
      }
      // readings has millions of rows. COUNT(*) is a full-table scan that
      // took ~8s here — and node:sqlite is synchronous, so it froze the whole
      // event loop on every health poll (watchdog + tunnel proxy), which
      // stalled real traffic into 502s. MAX(id) is O(1) on the integer PK, so
      // that stays — but it is NOT a row count and must not be named like one.
      //
      // WHY THE NAME CHANGED (2026-10-15). This was published as `readings`,
      // inside a db block whose other six fields are all exact COUNT(*). Ids
      // are never reused, so MAX(id) is a high-water mark: it reads 18,720,908
      // while the table holds 4,777,758 rows, and it climbs forever even
      // though retention holds the table flat at the 90-day window. The old
      // comment called the over-count "harmless". It is not: the gap is 3.9x
      // and it is exactly the number a reader uses to judge whether the hot
      // tier needs attention — which is how this very field nearly had me
      // approve a 5-minute-outage DB shrink that would have reclaimed 1.6 MB.
      // An approximate total is fine; an approximate total wearing the name of
      // an exact one next to exact ones is the defect.
      dbStats.readings_max_id = db.get('SELECT MAX(id) AS n FROM readings').n ?? 0
      const dbSize = db.get(
        'SELECT page_count * page_size AS bytes FROM pragma_page_count(), pragma_page_size()').bytes
      const sources = scheduler.health()
      const data_freshness = summarizeDataFreshness(sources)
      json(res, 200, {
        ok: true,
        service: 'airdash',
        version: currentAppVersion(),
        now: new Date().toISOString(),
        uptime_s: Math.round((Date.now() - startedAt) / 1000),
        db: { ...dbStats, size_mb: Math.round(dbSize / 1048576 * 10) / 10, on_external_volume: dbOnExternalVolume(CONFIG.dbPath), future_obs_rejected: Object.fromEntries(futureRejects), bad_obs_time_rejected: Object.fromEntries(badObsRejects) },
        archive: archiveStatus(),
        watchdog: watchdogStatus(),
        disk: diskStatus(),
        sources,
        data_freshness,
        observation_coverage: pmObservationCoverage(db),
        sse: bus.stats(),
        llm: rag.status(),
      })
    },

    // The snapshot is 1.3MB and identical for every client at a given moment.
    // Building it (several latest-table pivots) + JSON-stringify + gzip is all
    // synchronous, so under a burst of page loads it serialized on the event
    // loop and saturated the server (250 concurrent → connection failures).
    // Cache the pre-gzipped bytes for a few seconds: the SSE tap keeps clients
    // live between fetches, so 6s of staleness is invisible, and a burst now
    // serves one shared buffer at O(1) per request.
    'GET /api/snapshot': (req, res) => {
      if (snapshotCache && Date.now() - snapshotCache.at < SNAPSHOT_TTL_MS && bangkokDate() === bangkokDate(snapshotCache.at)) {
        return sendPrebuilt(res, 200, snapshotCache.built)
      }
      const risk = riskEngine.get()
      // Augment the per-province risk payload with the Danger Score so the
      // top-bar hero chip can paint the same "is it safe to go outside
      // RIGHT NOW" number that /api/risk already serves. The snapshot is
      // what every client fetches on first load; without this augmentation
      // the chip stays stuck on "–/loading" until the user opens a city.
      if (danger) {
        const dangerByCode = new Map(danger.get().map((d) => [d.province_code, d]))
        for (const p of risk.provinces) {
          const d = dangerByCode.get(p.province_code)
          if (d) p.danger = {
            score: d.score, band: d.band, score_forecast: d.score_forecast, trend_24h: d.trend_24h,
            pm25_live: d.pm25_live, temp_c: d.temp_c, rh_pct: d.rh_pct,
            noise_leq_db: d.noise_leq_db, noise_stations: d.noise_stations,
            pm_base: d.pm_base, heat_amp: d.heat_amp, hum_amp: d.hum_amp, noise_amp: d.noise_amp,
            rain_relief: d.rain_relief, rain_source: d.rain_source, measured_pm_floor: d.measured_pm_floor,
            label_th: d.label_th, label_en: d.label_en, band_color: d.band_color,
          }
        }
      }
      // Fold the top cause hypothesis into each province row (same shape
      // as /api/risk) so ranking rows can show the "WHY" chip without an
      // extra fetch. Full ranked list + evidence lives at /api/causes.
      if (causes) {
        const causeMap = causes.all()
        for (const p of risk.provinces) {
          const c = p.province_code ? causeMap.get(p.province_code) : null
          const top = c?.causes?.[0]
          p.cause = top
            ? { primary: c.primary, label_th: top.label_th, label_en: top.label_en, confidence: top.confidence }
            : null
        }
      }
      foldHarm(risk.provinces, harm)
      // Primary layer: every AQ station with the full pollutant set.
      const air = pivotLatest(db, 'air4thai', ['pm25', 'pm10', 'o3', 'co', 'no2', 'so2', 'aqi'], { maxAgeH: 6 })
      // Rain gauges currently seeing washout-grade rain (≥5mm/24h).
      const rain = pivotLatest(db, 'thaiwater_rain', ['rain_24h', 'rain_1h'], { maxAgeH: 26 })
        .filter((s) => (s.rain_24h ?? 0) >= CONFIG.thresholds.rainWashout24h && s.lat !== null)
      // Per-province weather forecast (rain chance + wind — washout & ventilation).
      const weather = pivotLatest(db, 'openmeteo',
        ['precip_fc_d0', 'precip_fc_d1', 'precip_fc_d2', 'precip_fc_48h', 'precip_prob_d0', 'precip_prob_d1', 'precip_prob_d2', 'precip_prob_48h', 'wind_fc_kmh'], { maxAgeH: 13 }).map(row => ({ ...row, precip_prob_24h: row.precip_prob_d0 ?? null }))
      // Per-province CAMS air-quality forecast.
      const bias = forecastBias(db)
      const aqForecast = pivotLatest(db, 'openmeteo_aq',
        ['pm25_fc_24h', 'pm25_fc_48h', 'pm25_fc_72h', 'pm10_fc_24h', 'dust_fc_24h'], { maxAgeH: 13 })
        .map((f) => ({
          ...f,
          pm25_fc_24h: bias.adjust(f.station_key, f.pm25_fc_24h),
          pm25_fc_48h: bias.adjust(f.station_key, f.pm25_fc_48h),
          pm25_fc_72h: bias.adjust(f.station_key, f.pm25_fc_72h),
          bias_ratio: bias.ratioFor(f.station_key).ratio,
        }))
      // Newest 20 serious alerts (PM2.5, forecast warnings) plus the newest
      // 10 of anything — rain notices alone used to fill all 20 slots.
      const alerts = db.all(
        `SELECT * FROM (
           SELECT * FROM (SELECT * FROM alerts INDEXED BY idx_alerts_sev WHERE severity >= 2 ORDER BY id DESC LIMIT 20)
           UNION
           SELECT * FROM (SELECT * FROM alerts ORDER BY id DESC LIMIT 10)
         ) ORDER BY id DESC`)
      // LIMIT 40 (not 15): the map's news/fire layer only plots the subset
      // that got geotagged (province named in the headline), so it needs a
      // wider recent window to have enough pinnable items to show.
      const news = withNewsPlaces(db.all(
        `SELECT feed, title, link, published_at, province_code, province_th, province_en, lat, lng, is_fire, places_json
         FROM news_items ORDER BY COALESCE(published_at, fetched_at) DESC LIMIT 40`))
      const built = prebuild({
        now: new Date().toISOString(),
        risk, air, rain, weather, aqForecast,
        // Fire upwind per province (server/smoke.js) — only provinces with
        // something upwind, so a quiet day costs a few bytes.
        smoke: Object.fromEntries(computeSmoke(db).provinces
          .filter((p) => p.level !== 'none')
          .map((p) => [p.code, { level: p.level, mw: p.upwind_frp_mw, fires: p.upwind_fires, km: p.nearest_km, from_th: p.from_th, from_en: p.from_en, thai_share: p.thai_share }])),
        // Back-compat key: the map's station layer reads `aqi`.
        aqi: air,
        alerts, news,
        sources: scheduler.health(),
      })
      snapshotCache = { at: Date.now(), built }
      sendPrebuilt(res, 200, built)
    },

    // The Twin API — one compact, keyless, CORS-open per-province summary
    // for the FloodDash twin and any other dashboard. Contract and field
    // meanings in docs/TWIN-API.md; shape built by server/twin.js. Cached
    // like the snapshot: identical for every client at a given moment.
    'GET /api/twin': (req, res) => {
      if (twinCache && Date.now() - twinCache.at < TWIN_TTL_MS) {
        res.setHeader('x-airdash-stale-seconds', String(Math.round((Date.now() - twinCache.at) / 1000)))
        return sendPrebuilt(res, 200, twinCache.built)
      }
      const built = prebuild(buildTwin({
        risk: riskEngine.get(),
        dangerRows: danger ? danger.get() : [],
        version: currentAppVersion(),
      }))
      twinCache = { at: Date.now(), built }
      res.setHeader('x-airdash-stale-seconds', '0')
      sendPrebuilt(res, 200, built)
    },

    // TMD weather — relayed from the FloodDash twin (sources/tmd-relay.js):
    // the 7-day forecast for 77 provinces + Pattaya, Hua Hin, Ko Samui,
    // Hat Yai and 125 synoptic stations' 3-hourly observations.
    'GET /api/weather': (req, res) => {
      if (weatherCache && Date.now() - weatherCache.at < WEATHER_TTL_MS) return sendPrebuilt(res, 200, weatherCache.built)
      const rel = readTmdWeather(db)
      const built = prebuild(rel ?? { available: false, reason_th: 'ยังไม่ได้รับข้อมูลอากาศจาก FloodDash', reason_en: 'TMD relay from FloodDash not received yet' })
      weatherCache = { at: Date.now(), built }
      sendPrebuilt(res, 200, built)
    },
    'GET /api/weather/at': (req, res, url) => {
      const point = coordinates(url)
      if (!point) return json(res, 400, { error: 'valid lat and lng within Thailand coverage required' })
      const { lat, lng } = point
      if (!allow(req, { key: 'weather_at', limit: 60, windowMs: 60_000 })) return json(res, 429, { error: 'too many weather lookups, slow down' })
      let province_code = url.searchParams.get('province') || null
      if (!province_code) {
        let best = null
        for (const p of riskEngine.get().provinces) {
          if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng)) continue
          const km = haversineKm(lat, lng, p.lat, p.lng)
          if (!best || km < best.km) best = { code: p.province_code, km }
        }
        province_code = best?.code ?? null
      }
      json(res, 200, { lat, lng, province_code, weather: weatherAtDb(db, { lat, lng, province_code }) })
    },

    // Skill — does the system warn before the air gets bad? Replayed from
    // the DB (server/skill.js); cached an hour because the truth scan is a
    // 60-day readings pass. Honest about "not measurable yet".
    'GET /api/skill': (req, res) => {
      if (skillCache && Date.now() - skillCache.at < SKILL_TTL_MS) return json(res, 200, skillCache.body)
      if (!allow(req, { key: 'skill', limit: 6, windowMs: 60_000 })) return json(res, 429, { error: 'skill replay is rate-limited; it is cached for an hour' })
      const body = buildSkill(db)
      skillCache = { at: Date.now(), body }
      json(res, 200, body)
    },

    'GET /api/risk': (req, res) => {
      const r = riskEngine.get()
      // Augment the per-province risk payload with the Danger Score for
      // free. The UI shows the Danger chip next to the Air Watch Score so
      // a parent, a coach, or a hospital triage officer can read the
      // "is it safe to go outside RIGHT NOW" number alongside the
      // long-horizon watch indicator.
      if (danger) {
        const dangerByCode = new Map(danger.get().map((d) => [d.province_code, d]))
        for (const p of r.provinces) {
          const d = dangerByCode.get(p.province_code)
          if (d) p.danger = {
            score: d.score, band: d.band, score_forecast: d.score_forecast, trend_24h: d.trend_24h,
            pm25_live: d.pm25_live, temp_c: d.temp_c, rh_pct: d.rh_pct,
            noise_leq_db: d.noise_leq_db, noise_stations: d.noise_stations,
            pm_base: d.pm_base, heat_amp: d.heat_amp, hum_amp: d.hum_amp, noise_amp: d.noise_amp,
            rain_relief: d.rain_relief, rain_source: d.rain_source, measured_pm_floor: d.measured_pm_floor,
            label_th: d.label_th, label_en: d.label_en, band_color: d.band_color,
          }
        }
      }
      // Fold the top cause hypothesis into each province row (light join —
      // risk.js internals untouched). Full ranked list lives at /api/causes.
      if (causes) {
        const causeMap = causes.all()
        for (const p of r.provinces) {
          const c = p.province_code ? causeMap.get(p.province_code) : null
          const top = c?.causes?.[0]
          p.cause = top
            ? { primary: c.primary, label_th: top.label_th, label_en: top.label_en, confidence: top.confidence }
            : null
        }
      }
      foldHarm(r.provinces, harm)
      return json(res, 200, r)
    },

    // ── Cause attribution — "WHY is the air bad here?" ────────────────
    // Ranked cause hypotheses per province with confidence + evidence that
    // cites the actual numbers used. Heuristic circumstantial reasoning
    // from data we already hold — NOT chemical source apportionment.
    'GET /api/causes': (req, res) => {
      const all = [...causes.all().values()].sort((a, b) => (b.pm25 ?? -1) - (a.pm25 ?? -1))
      json(res, 200, {
        updated: new Date().toISOString(),
        method_th: 'สมมติฐานสาเหตุจากหลักฐานแวดล้อม (ฤดูกาล ภูมิภาค สัดส่วน PM2.5/PM10 NO2 พยากรณ์ฝุ่นทะเลทราย ข่าว การระบายอากาศ) — ไม่ใช่การตรวจวัดองค์ประกอบทางเคมี',
        method_en: 'Cause hypotheses from circumstantial evidence (season, region, PM2.5/PM10 ratio, NO2, CAMS dust, news, ventilation) — heuristic, not chemical source apportionment',
        provinces: all,
      })
    },

    // ── Dust Engines — "why does this place get dusty AT ALL?" ────────
    // The structural companion to /api/causes. Live attribution only
    // fires when PM2.5 is already elevated (and, for burning, inside the
    // Dec–Apr window), so for most of the year it correctly returns
    // nothing — leaving the most-asked question ("why is Bangkok always
    // dusty in winter?") unanswerable. This endpoint answers mechanism
    // and calendar, and is available in every season.
    // ?province=<DOPA code> → that province. No param → all archetypes.
    'GET /api/dust-engines': (req, res, url) => {
      const code = (url.searchParams.get('province') ?? '').trim()
      if (code) {
        if (!/^\d{1,2}$/.test(code)) return json(res, 400, { error: 'province must be a DOPA code (e.g. 50)' })
        const profile = profileFor(code)
        if (!profile) return json(res, 404, { error: 'unknown province code' })
        return json(res, 200, {
          updated: new Date().toISOString(),
          method_th: DUST_PROFILE_METHOD.th, method_en: DUST_PROFILE_METHOD.en,
          province_code: code, ...profile,
        })
      }
      // No province → one entry per archetype, so a reader can browse the
      // whole national picture without 77 near-duplicate payloads.
      const seen = new Map()
      for (const p of (riskEngine.get()?.provinces ?? [])) {
        const profile = profileFor(p.province_code)
        if (!profile || seen.has(profile.archetype)) continue
        seen.set(profile.archetype, {
          example_province_th: p.province_th, example_province_en: p.province_en, ...profile,
        })
      }
      json(res, 200, {
        updated: new Date().toISOString(),
        method_th: DUST_PROFILE_METHOD.th, method_en: DUST_PROFILE_METHOD.en,
        archetypes: [...seen.values()],
      })
    },

    // ── Patterns — "WHAT do history and geography teach?" ─────────────
    // ?province=<code> → hour-of-day / weekday / month profiles + insights
    // for one province. No param → national summary + per-region table.
    'GET /api/patterns': (req, res, url) => {
      const code = (url.searchParams.get('province') ?? '').trim()
      if (code) {
        if (!/^\d{1,2}$/.test(code)) return json(res, 400, { error: 'province must be a DOPA code (e.g. 50)' })
        return json(res, 200, { updated: new Date().toISOString(), ...patterns.forProvince(code) })
      }
      json(res, 200, { updated: new Date().toISOString(), ...patterns.national() })
    },

    // Standalone Danger Score endpoint — used by the focus detail panel
    // and the research paper infographic. Returns the full per-province
    // breakdown so the UI can render every modifier.
    'GET /api/danger': (req, res) => {
      if (!danger) return json(res, 200, { updated: new Date().toISOString(), provinces: [] })
      return json(res, 200, {
        updated: new Date().toISOString(),
        method_th: 'Danger Score = ฐานฝุ่น PM2.5 + ตัวขยายความร้อน (เมื่ออุณหภูมิสูง — เป็น 0 นอกฤดูร้อน) + ตัวขยายความชื้น + ตัวขยายเสียง (เฉพาะ 9 จังหวัดที่ คพ. มีสถานีวัดเสียง) − การบรรเทาจากฝน · "ออกไปข้างนอกตอนนี้ปลอดภัยไหม" ไม่ใช่ดัชนีระยะยาว',
        method_en: 'Danger Score = PM2.5 base + heat amplifier (only when hot — 0 outside the hot season) + humidity amplifier + noise amplifier (only the 9 provinces where PCD has a noise station) − rain relief · "is it safe to go outside right now", not a long-horizon index',
        disclaimer_th: 'ดัชนีจากเซ็นเซอร์ ไม่ใช่ประกาศของ คพ. หรือกระทรวงสาธารณสุข',
        disclaimer_en: 'A sensor-derived index, not a PCD or Ministry of Public Health announcement',
        provinces: danger.get(),
      })
    },

    // Effective Harm — Watch Score × Social Load. Parallel to /api/danger:
    // full ranked list + component breakdown for the ranking Harm mode.
    'GET /api/harm': (req, res) => {
      if (!harm) {
        return json(res, 200, {
          updated: new Date().toISOString(),
          method_th: HARM_METHOD.th,
          method_en: HARM_METHOD.en,
          provinces: [],
        })
      }
      return json(res, 200, {
        updated: new Date().toISOString(),
        method_th: HARM_METHOD.th,
        method_en: HARM_METHOD.en,
        provinces: harm.get(),
      })
    },

    // National daily aggregates — feeds the ANALYTICS (default OVERVIEW) tab.
    // Each of these three GROUP BYs scans the recent slice of the multi-million
    // row readings table (~3s even with an index). node:sqlite is synchronous,
    // so running them per-request froze the event loop on every page load and
    // stalled real traffic. Daily granularity changes slowly, so the whole
    // result is cached in-memory with a TTL — the scan happens at most once per
    // window, off the hot path.
    'GET /api/series/daily': (req, res, url) => {
      // Whole days only: the cache is keyed by this value, and days=1.0001,
      // 1.0002, … each forced a fresh full GROUP BY on the synchronous DB.
      const days = Math.trunc(clamp(url.searchParams.get('days'), 1, 90, 14))
      const now = Date.now()
      const today = bangkokDate(now)
      const since = bangkokDate(now - (days - 1) * 86_400_000)
      const through = new Date(now + 425 * 60_000).toISOString().slice(0, 16)
      const cached = seriesDailyCache.get(days)
      if (cached?.payload.today === today && now - cached.at < SERIES_DAILY_TTL_MS) {
        return json(res, 200, cached.payload)
      }
      const pm = db.all(
        `WITH sites AS (
           SELECT substr(obs_time, 1, 10) AS date, source, station_key,
                  MAX(value) AS high, SUM(value) AS total, COUNT(*) AS n,
                  SUM(value >= 37.5) AS over, SUM(value >= 75) AS very_over
             FROM readings WHERE metric = 'pm25' AND obs_time >= ? AND obs_time <= ?
             GROUP BY date, source, station_key
         )
         SELECT date, MAX(high) AS max_ug, SUM(total) / SUM(n) AS avg_ug, SUM(n) AS n,
                SUM(over) AS unhealthy, SUM(very_over) AS very_unhealthy,
                MAX(CASE WHEN source = 'air4thai' THEN high END) AS ground_max_ug,
                SUM(source = 'air4thai') AS ground_reporting,
                SUM(source = 'air4thai' AND over > 0) AS ground_above_watch,
                SUM(source = 'air4thai' AND very_over > 0) AS ground_above_high
           FROM sites GROUP BY date ORDER BY date DESC`, since, through)
      const rain = db.all(
        `SELECT substr(obs_time, 1, 10) AS date,
                MAX(value) AS max_mm, AVG(value) AS avg_mm, COUNT(*) AS n
           FROM readings WHERE metric = 'rain_24h' AND obs_time >= ? AND obs_time <= ?
           GROUP BY date ORDER BY date DESC`, since, through)
      const payload = {
        days, today, since, rain,
        pm25: pm.map(({ date, max_ug, avg_ug, n }) => ({ date, max_ug, avg_ug, n })),
        unhealthy: pm.map(({ date, unhealthy, very_unhealthy }) => ({ date, unhealthy, very_unhealthy })),
        ground: pm.filter(row => row.ground_reporting > 0)
          .map(({ date, ground_max_ug, ground_reporting, ground_above_watch, ground_above_high }) => ({
            date, max_ug: ground_max_ug, reporting: ground_reporting,
            above_watch: ground_above_watch, above_high: ground_above_high,
          })),
      }
      seriesDailyCache.set(days, { at: now, payload })
      json(res, 200, payload)
    },

    // Real-time analytics — curated patterns from the 9-source pipeline.
    // Returns a sorted list of operator-actionable insights (compound events,
    // upstream surges, basin escalation, sudden score jumps, dam spillways,
    // silent sensors, data-quality warnings). Each insight has a single
    // sentence title + body in both languages and a `heat` score for ordering.
    'GET /api/insights': (req, res) => {
      if (insightsCache && Date.now() - insightsCache.at < INSIGHTS_TTL_MS) {
        return json(res, 200, insightsCache.payload)
      }
      const risk = riskEngine.get()
      const insights = buildInsights({ db, risk })
      const byType = {}
      for (const i of insights) byType[i.type] = (byType[i.type] ?? 0) + 1
      const payload = {
        fetched_at: new Date().toISOString(),
        insights,
        summary: { total: insights.length, by_type: byType, by_severity: {
          critical: insights.filter((i) => i.severity === 'critical').length,
          warn: insights.filter((i) => i.severity === 'warn').length,
          info: insights.filter((i) => i.severity === 'info').length,
        } },
        method_th: 'สัญญาณเรียลไทม์ 7 แบบ จากข้อมูลจริง 10 แหล่ง — รวมตรวจสอบคุณภาพเซ็นเซอร์ (เงียบ/ค้าง/ผิดปกติ/ไม่สอดคล้อง) เพื่อให้รู้ว่าควรสงสัยข้อมูลตรงไหน',
        method_en: '7 real-time signal families from 10 live pipelines — including sensor-quality checks (stale, flatline, outlier, mismatch) so you know which readings to doubt.',
      }
      insightsCache = { at: Date.now(), payload }
      json(res, 200, payload)
    },

    // 3-day forecast view — replays the watch score with the CAMS PM2.5
    // forecast (24/48/72h means) replacing the observed ground PM2.5, per
    // horizon — each horizon's PM additionally discounted by the rain-washout
    // relief expected that day. Pollutants/stagnation stay at current values;
    // trend zeroes out (unknowable at horizon). Same formula as the live
    // indicator — we just swap inputs.
    'GET /api/forecast': (req, res, url) => {
      const risk = riskEngine.get()
      const onlyCode = url?.searchParams?.get('code') ?? null
      const dates = forecastDates()
      const horizons = [
        // CAMS is requested in Bangkok time, so its three windows are the
        // calendar days today / tomorrow / the day after — not now+24h.
        { hours: 0,  label_th: 'ตอนนี้',     label_en: 'NOW'      },
        { hours: 24, label_th: 'วันนี้',      label_en: 'TODAY'    },
        { hours: 48, label_th: 'พรุ่งนี้',    label_en: 'TOMORROW' },
        { hours: 72, label_th: 'มะรืนนี้',    label_en: 'DAY AFTER' },
      ]
      const bandOf = (s) => {
        const b = CONFIG.risk.bands
        if (s >= b.high)     return 'high'
        if (s >= b.elevated) return 'elevated'
        if (s >= b.watch)    return 'watch'
        return 'normal'
      }
      const w = CONFIG.risk.weights
      // Latest CAMS PM2.5 + rain forecast rows per province.
      // Same 13 h freshness bar risk.js / danger.js / washout.js use. Without
      // it, `latest` happily returned a forecast issued days earlier, so a
      // 2026-09-25 run was served as today / tomorrow / the day after while
      // /api/washout (which does filter) said there was no forecast at all
      // (audit 2026-09-28). A stale forecast is worse than none: it has dates.
      const fcCutoff = new Date(Date.now() + 7 * 3600_000 - 13 * 3600_000).toISOString().slice(0, 16)
      const fcRows = alignForecastRows(db.all(
        `SELECT l.source, l.station_key AS province_code, l.metric, l.value, l.obs_time
         FROM latest l
         WHERE l.obs_time >= ?
           AND ((l.source = 'openmeteo_aq' AND l.metric IN ('pm25_fc_24h','pm25_fc_48h','pm25_fc_72h'))
             OR (l.source = 'openmeteo' AND l.metric IN ('precip_fc_d0','precip_fc_d1','precip_fc_d2','precip_prob_d0','precip_prob_d1','precip_prob_d2')))`,
        fcCutoff))
      const byProv = new Map()
      const bias = forecastBias(db)
      for (const r of fcRows) {
        let p = byProv.get(r.province_code)
        if (!p) byProv.set(r.province_code, p = {})
        p[r.metric] = r.metric.startsWith('pm25_fc_') ? bias.adjust(r.province_code, r.value) : r.value
        if (r.metric.startsWith('pm25_fc_')) p[`raw_${r.metric}`] = r.value
      }
      // Probability-weighted washout discount for one horizon day.
      const washed = (pm, rainMm, prob) => {
        if (pm === null || pm === undefined) return null
        const relief = reliefIfRainPct(rainMm ?? 0) * ((prob ?? 0) / 100)
        return pm * (1 - relief / 100)
      }
      const provinces = risk.provinces.map((rp) => {
        const fc = byProv.get(rp.province_code) || {}
        const pm24 = washed(fc.pm25_fc_24h ?? null, fc.precip_fc_d0, fc.precip_prob_d0)
        const pm48 = washed(fc.pm25_fc_48h ?? null, fc.precip_fc_d1, fc.precip_prob_d1)
        const pm72 = washed(fc.pm25_fc_72h ?? null, fc.precip_fc_d2, fc.precip_prob_d2)
        // Per-horizon score: CAMS PM (washout-discounted) replaces the ground
        // PM component; the forecast component looks one window further out.
        const at = (pmH, pmNext) => Math.round(
          w.pm25 * pm25Score(pmH) + w.pollutants * rp.pollutants_comp +
          w.forecast * pm25Score(pmNext ?? pmH) + w.stagnation * rp.stagnation_comp)
        const scores = {
          now:  rp.score,
          p24h: pm24 !== null ? at(pm24, pm48) : rp.score,
          p48h: pm48 !== null ? at(pm48, pm72) : rp.score,
          p72h: pm72 !== null ? at(pm72, null) : rp.score,
        }
        return {
          code: rp.province_code,
          name_th: rp.province_th, name_en: rp.province_en,
          lat: rp.lat, lng: rp.lng,
          forecast: {
            available: [pm24, pm48, pm72].map(value => value !== null),
            pm25_d0: fc.pm25_fc_24h ?? null, pm25_d1: fc.pm25_fc_48h ?? null, pm25_d2: fc.pm25_fc_72h ?? null,
            cams_raw_d0: fc.raw_pm25_fc_24h ?? null, cams_raw_d1: fc.raw_pm25_fc_48h ?? null, cams_raw_d2: fc.raw_pm25_fc_72h ?? null,
            bias_ratio: bias.ratioFor(rp.province_code).ratio, bias_scope: bias.ratioFor(rp.province_code).scope,
            rain_d0: fc.precip_fc_d0 ?? null, rain_d1: fc.precip_fc_d1 ?? null, rain_d2: fc.precip_fc_d2 ?? null,
            prob_d0: fc.precip_prob_d0 ?? null, prob_d1: fc.precip_prob_d1 ?? null, prob_d2: fc.precip_prob_d2 ?? null,
          },
          scores: {
            now:  scores.now,  band:  bandOf(scores.now),
            p24h: scores.p24h, b24h:  bandOf(scores.p24h),
            p48h: scores.p48h, b48h:  bandOf(scores.p48h),
            p72h: scores.p72h, b72h:  bandOf(scores.p72h),
          },
        }
      })
      // Top 5 escalators: provinces where +72h score is materially higher than now.
      const escalators = provinces
        .map((p) => ({ ...p, delta: p.scores.p72h - p.scores.now }))
        .filter((p) => p.forecast.available[2] && p.delta > 0)
        .sort((a, b) => b.delta - a.delta)
        .slice(0, 5)
      // ?code= → also the province's bias-corrected HOURLY series, for the
      // citizen "best time" card. Only for one province: keeps the all-
      // provinces payload the size it was. Stale (>13 h) series are dropped.
      let hourly = null
      if (onlyCode) {
        try {
          const h = JSON.parse(db.kvGet(CAMS_HOURLY_KEY) ?? 'null')
          const raw = h?.byCode?.[onlyCode]
          if (Array.isArray(raw) && Date.now() - Date.parse(h.issued_at) < 13 * 3600_000) {
            hourly = { start_local: h.start_local, issued_at: h.issued_at, values: raw.map((v) => bias.adjust(onlyCode, v)) }
          }
        } catch { hourly = null }
      }
      json(res, 200, {
        fetched_at: new Date().toISOString(),
        horizons,
        target_dates: dates,
        provinces,
        escalators,
        ...(onlyCode ? { hourly } : {}),
        method_th: 'คะแนนเฝ้าระวัง = 0.40·PM2.5 + 0.10·มลพิษอื่น + 0.15·แนวโน้ม + 0.20·พยากรณ์ + 0.15·การระบายอากาศ โดย PM2.5 ถูกแทนที่ด้วยค่าพยากรณ์ CAMS รายวัน (ปรับให้ตรงกับเครื่องวัดในพื้นที่ ด้วยอัตราส่วนค่าจริง/ค่าแบบจำลอง 14 วันล่าสุดของแต่ละจังหวัด — CAMS ดิบอ่านต่ำกว่าจริง ~1.5 เท่า) หักส่วนที่ฝนคาดว่าจะล้างออก',
        method_en: 'Watch score = 0.40·PM2.5 + 0.10·pollutants + 0.15·trend + 0.20·forecast + 0.15·ventilation, with ground PM2.5 swapped for the CAMS daily forecast — scaled to local sensors (each province\'s 14-day ground/CAMS ratio; raw CAMS reads ~1.5× low here) — and discounted by expected rain washout',
        disclaimer_th: 'ดัชนีบ่งชี้ ไม่ใช่แบบจำลองพยากรณ์ — มลพิษอื่น/การระบายอากาศคงที่ตามเวลาปัจจุบัน',
        disclaimer_en: 'Heuristic indicator, not a forecast model — pollutants/ventilation held constant at current observation',
      })
    },

    // What-if: the rain-washout simulator. "If X mm of rain falls in 24h,
    // how much dust washes out of each province?" Re-projects PM2.5 through
    // the washout curve and recomputes the watch score (rain also zeroes the
    // stagnation term once it's washout-grade). Cheap — no DB writes.
    'GET /api/whatif': (req, res, url) => {
      const rain = clamp(url.searchParams.get('rain'), 0, 200, 0)
      const risk = riskEngine.get()
      const bandOf = (s) => {
        const b = CONFIG.risk.bands
        if (s >= b.high)     return 'high'
        if (s >= b.elevated) return 'elevated'
        if (s >= b.watch)    return 'watch'
        return 'normal'
      }
      const w = CONFIG.risk.weights
      const relief = reliefIfRainPct(rain)
      const stagnationAfter = rain >= CONFIG.thresholds.rainWashout24h ? 0 : null // null = hold current
      const list = risk.provinces.map((p) => {
        const pm25After = p.pm25 !== null ? Math.round(p.pm25 * (1 - relief / 100)) : null
        const newScore = Math.round(
          w.pm25 * pm25Score(pm25After) + w.pollutants * p.pollutants_comp +
          w.trend * p.trend_comp + w.forecast * p.forecast_comp +
          w.stagnation * (stagnationAfter ?? p.stagnation_comp),
        )
        return {
          code: p.province_code,
          name_th: p.province_th, name_en: p.province_en,
          pm25_now: p.pm25, pm25_whatif: pm25After,
          relief_pct: p.pm25 !== null ? relief : null,
          now: p.score, band_now: p.band,
          whatif: newScore, band_whatif: bandOf(newScore),
          delta: newScore - p.score,
        }
      })
      // Top 5 relievers — provinces the rain would help the most.
      const relievers = list
        .filter((p) => p.delta < 0)
        .sort((a, b) => a.delta - b.delta)
        .slice(0, 5)
      // Aggregate summary
      const summary = { normal: 0, watch: 0, elevated: 0, high: 0, total: list.length }
      for (const p of list) summary[p.band_whatif] += 1
      json(res, 200, {
        rain_mm: rain,
        relief_pct: relief,
        fetched_at: new Date().toISOString(),
        summary,
        relievers,
        // Back-compat key for the slider panel (was "escalators" for floods).
        escalators: relievers,
        provinces: list,
        method_th: 'ถ้าฝนตก ' + rain + ' มม. ใน 24 ชม. → ฝุ่นถูกชะล้าง ~' + relief + '% ตามสัดส่วน wet deposition แล้วคำนวณคะแนนเฝ้าระวังใหม่',
        method_en: 'If ' + rain + 'mm of rain falls in 24h → PM2.5 washes out ~' + relief + '% (wet-deposition ratios), then the watch score is recomputed',
      })
    },

    // Rain-washout outlook per province — the signature panel. Chance of
    // precipitation + how much it would help the dust situation in each area.
    'GET /api/washout': (req, res) => {
      const all = [...washout.all().values()].sort((a, b) =>
        (b.pm25 ?? -1) - (a.pm25 ?? -1) || (b.expected_relief_pct ?? 0) - (a.expected_relief_pct ?? 0))
      json(res, 200, {
        updated: new Date().toISOString(),
        target_dates: forecastDates(),
        method_th: 'ฝนชะล้างฝุ่น (wet deposition): ฝน ≥5 มม. ลด PM2.5 ได้ ~20% · ≥15 มม. ~30% · ≥35 มม. ~40% — ถ่วงด้วยโอกาสเกิดฝน',
        method_en: 'Rain washout (wet deposition): ≥5mm cuts PM2.5 ~20% · ≥15mm ~30% · ≥35mm ~40% — weighted by rain probability',
        labels: WASHOUT_LABELS,
        provinces: all,
      })
    },

    // Back-compat alias (the flood era called this catchment wetness).
    'GET /api/wetness': (req, res) => {
      const all = [...washout.all().values()].sort((a, b) => (b.pm25 ?? -1) - (a.pm25 ?? -1))
      json(res, 200, {
        updated: new Date().toISOString(),
        labels: WASHOUT_LABELS,
        provinces: all,
      })
    },

    // ENSO seasonal modulator (El Niño / La Niña) — context, not prediction.
    'GET /api/enso': (req, res) => {
      const anom = Number(db.kvGet('enso_anom'))
      const cls = classifyOni(Number.isFinite(anom) ? anom : null)
      const series = db.all(
        "SELECT obs_time, value FROM readings WHERE source = 'enso' AND metric = 'oni_anom' ORDER BY obs_time DESC LIMIT 24")
        .reverse()
      json(res, 200, {
        anom: Number.isFinite(anom) ? anom : null,
        phase: cls.phase, label_th: cls.th, label_en: cls.en,
        season: db.kvGet('enso_season'),
        note_th: cls.phase.startsWith('el_nino')
          ? 'เอลนีโญทำให้แล้งและร้อนกว่าปกติ — ฤดูเผา/ฝุ่นมักรุนแรงขึ้น เพราะฝนที่ช่วยล้างฝุ่นมาน้อย'
          : cls.phase.startsWith('la_nina')
            ? 'ลานีญาเพิ่มโอกาสฝน — ฝนช่วยชะล้างฝุ่นได้บ่อยขึ้นในฤดูฝุ่น'
            : 'สถานะมหาสมุทรเป็นเพียงปัจจัยเสริม ไม่ใช่ตัวพยากรณ์',
        note_en: cls.phase.startsWith('el_nino')
          ? 'El Niño brings drier, hotter conditions — burning/dust seasons tend to be worse because washout rain is scarce'
          : cls.phase.startsWith('la_nina')
            ? 'La Niña raises rain odds — more frequent washout during dust season'
            : 'Ocean state is a risk modulator, not a predictor',
        series,
      })
    },

    // Focus areas — the "cities" manifest. One row = one focus button.
    'GET /api/focus': (req, res) => json(res, 200, { areas: FOCUS_AREAS }),

    // Agricultural burn scars, crop-split, per province per month.
    // The differentiator over the national fire dashboards: they report
    // "agricultural area" as one bucket, this reports WHICH CROP — and
    // rice and sugarcane peak two months apart for unrelated reasons.
    //
    // ?season=2025/26 filters to one Nov-Apr season; omit for all.
    // ?province=TH10 filters to one province.
    // Smoke transport: fire radiative power burning UPWIND of each province
    // (VIIRS × 3 satellites + tomorrow's dominant wind). See server/smoke.js.
    'GET /api/smoke': (req, res) => {
      const s = computeSmoke(db)
      json(res, 200, { ...s, method_th: SMOKE_METHOD.th, method_en: SMOKE_METHOD.en })
    },

    // Optical haze evidence per province: cameras (each vs its own clear-day
    // baseline) + airport visibility + humidity. Corroboration for the
    // verdict — never a PM2.5 number. See server/vision/hazeEvidence.js.
    'GET /api/haze-evidence': (req, res) => {
      const ev = hazeEvidence(db)
      let cycle = null
      try { cycle = JSON.parse(db.kvGet('cctv_vision_cycle') ?? 'null') } catch { cycle = null }
      const provinces = [...ev.entries()].map(([code, e]) => ({ code, ...e }))
        .sort((a, b) => (b.cams_hazy ?? 0) - (a.cams_hazy ?? 0) || (b.cams_judged ?? 0) - (a.cams_judged ?? 0))
      json(res, 200, {
        updated: new Date().toISOString(), last_cycle: cycle, provinces,
        method_th: 'กล้องแต่ละตัวเทียบกับภาพวันอากาศใสของตัวเองในช่วงเวลาใกล้กัน (ความคมชัดลดลง + dark channel เพิ่ม) · ความชื้น ≥90% ถือว่าน่าจะเป็นหมอก · ทัศนวิสัยและรหัสสภาพอากาศจากรายงาน METAR ของสนามบิน — เป็นหลักฐานประกอบ ไม่ใช่ค่า PM2.5',
        method_en: 'Each camera vs its own clear-day frames at a similar hour (contrast loss + dark-channel rise) · humidity ≥90% = fog likelier · airport METAR visibility and weather codes — corroborating evidence, not a PM2.5 measurement',
      })
    },

    'GET /api/burn-area': (req, res) => {
      const url = new URL(req.url, 'http://x')
      const options = Object.fromEntries(['season', 'province', 'compare'].map(key => [key, url.searchParams.get(key)]))
      // Validate query errors separately from database/server failures.
      try {
        const payload = burnAreaPayload(db, options)
        json(res, 200, payload)
      } catch (error) {
        if (/^(season must|compare requires|unknown Thai province)/.test(error.message)) return json(res, 400, { error: error.message })
        throw error
      }
    },

    // Cross-border hotspot share — the honest answer to "is this our own
    // farmers, or is it blowing in from outside Thailand". Every other
    // hotspot figure in this system (GISTDA/HRDI) is Thailand-only by
    // construction and structurally cannot answer that question; this is
    // the one feed (NASA FIRMS, see server/sources/firms-regional.js)
    // that sees both sides of the border, classified by a real
    // point-in-polygon test, not a bounding-box guess.
    //
    // ?days=1..14 windows the query over acq_date (default 1, i.e. the
    // rolling last day actually held — the table itself only retains a
    // 14-day window; see the source's own retention comment).
    'GET /api/regional-fire-share': (req, res) => {
      const url = new URL(req.url, 'http://x')
      const days = Math.min(14, Math.max(1, Number(url.searchParams.get('days')) || 1))
      const since = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10)
      const rows = db.all(
        `SELECT in_thailand, COUNT(*) n FROM regional_hotspots
         WHERE acq_date >= ? AND lat BETWEEN 4 AND 29 AND lng BETWEEN 92 AND 110 GROUP BY in_thailand`, since)
      const inTh = rows.find((r) => r.in_thailand)?.n ?? 0
      const outTh = rows.find((r) => !r.in_thailand)?.n ?? 0
      const total = inTh + outTh
      json(res, 200, {
        windowDays: days,
        since,
        total,
        thailand: { count: inTh, pct: total ? Math.round((inTh / total) * 1000) / 10 : null },
        outsideThailand: { count: outTh, pct: total ? Math.round((outTh / total) * 1000) / 10 : null },
        source: {
          name_en: 'NASA FIRMS — VIIRS (Suomi NPP, NOAA-20, NOAA-21), global 24h NRT bulk file, filtered to mainland Southeast Asia',
          name_th: 'NASA FIRMS — VIIRS (Suomi NPP, NOAA-20, NOAA-21) ข้อมูลดิบ 24 ชม. ทั่วโลก กรองเฉพาะแผ่นดินใหญ่เอเชียตะวันออกเฉียงใต้',
          method_en: 'in/out classified by point-in-polygon against real Thai province boundaries, not a bounding box',
          method_th: 'จำแนกในไทย/นอกไทยด้วยการทดสอบจุดในรูปหลายเหลี่ยมของขอบเขตจังหวัดจริง ไม่ใช่กรอบสี่เหลี่ยม',
          url: 'https://firms.modaps.eosdis.nasa.gov/',
        },
      })
    },

    // GISTDA Check Drought — province-level drought risk (weekly) +
    // actual vs baseline crop ET (weekly). Two endpoints: `latest` for
    // the dashboard map fill (returns the most recent week's risk
    // polygons); `series?province=XX` for the research-tab trend
    // (multi-week history for one province). GeoJSON polygons are
    // returned as the raw JSON-string the source served — never
    // re-serialized by this server, so the bytes you cache match the
    // bytes upstream sent.
    'GET /api/drought': (req, res) => {
      const url = new URL(req.url, 'http://x')
      const province = url.searchParams.get('province')
      const view = url.searchParams.get('view') || 'latest'

      if (view === 'series') {
        if (!province) return json(res, 400, { error: 'view=series requires ?province=<DOPA code>' })
        const rows = db.all(
          `SELECT week, mean, des FROM drought_risk
             WHERE province_code = ?
             ORDER BY week DESC LIMIT 26`,
          province,
        )
        const etRows = db.all(
          `SELECT week, et_mean, et_base_mean, et_normalized, et_range
             FROM crop_water
             WHERE province_code = ?
             ORDER BY week DESC LIMIT 26`,
          province,
        )
        return json(res, 200, { province_code: province, drought: rows, et: etRows })
      }

      // Default: latest week for all provinces, including geometry.
      const latest = db.get(
        `SELECT MAX(week) AS w, MAX(fetched_at) AS fetched_at FROM drought_risk`,
      )
      if (!latest?.w) return json(res, 200, { updated: null, week: null, rows: [] })

      let rows
      if (province) {
        rows = db.all(
          `SELECT province_code, pv_tn, pv_en, mean, des, geometry_json
             FROM drought_risk
             WHERE week = ? AND province_code = ?
             ORDER BY pv_tn`,
          latest.w, province,
        )
      } else {
        rows = db.all(
          `SELECT province_code, pv_tn, pv_en, mean, des, geometry_json
             FROM drought_risk
             WHERE week = ?
             ORDER BY mean DESC`,
          latest.w,
        )
      }
      // Parse the stored JSON-string polygons back into objects for the
      // map renderer; the byte cost is small because we cap response at
      // 77 provinces and the polygons are pre-simplified by GISTDA.
      for (const r of rows) {
        if (r.geometry_json) {
          try { r.geometry = JSON.parse(r.geometry_json) } catch { r.geometry = null }
          delete r.geometry_json
        }
      }
      return json(res, 200, {
        updated: latest.fetched_at,
        week: latest.w,
        end_date: db.get(`SELECT end_date FROM drought_risk WHERE week = ? LIMIT 1`, latest.w)?.end_date ?? null,
        rows,
      })
    },

    // ── City Dashboard detail endpoint ─────────────────────────────────
    // Returns the full enriched manifest entry for one focus area PLUS all
    // data scoped to that city: its risk entry, danger score, washout
    // outlook, nearest AQ stations, CAMS/wind forecast, multi-metric
    // pollutant panel, and city-specific alerts/insights. This is the single
    // payload that powers the morphed city header plate + the city
    // multi-metric strip — the frontend doesn't need to filter the national
    // snapshot itself. One request, one city, everything it needs.
    //
    //   GET /api/focus/chiangmai  →  { area, risk, danger, washout,
    //                                  stations, weather, forecast,
    //                                  multi_metrics, insights, alerts }
    'GET /api/focus/:id': (req, res, url) => {
      const id = url.searchParams.get(':id')
      const area = FOCUS_BY_ID.get(id)
      if (!area) return json(res, 404, { error: 'focus area not found' })

      const risk = riskEngine.get()
      // Find this province in the national risk payload (null for "thailand").
      const provinceRisk = area.province_th
        ? risk.provinces.find((p) => p.province_th === area.province_th
           || p.province_en === area.province_th) ?? null
        : null

      // Danger score for this province
      let dangerEntry = null
      if (danger && area.province_th) {
        const dByCode = new Map(danger.get().map((d) => [d.province_code, d]))
        if (provinceRisk) dangerEntry = dByCode.get(provinceRisk.province_code) ?? null
      }

      // Washout outlook for this province
      let washoutEntry = null
      if (area.province_th) {
        const all = washout.all()
        for (const [, w] of all) {
          if (provinceRisk && String(w.province_code) === String(provinceRisk.province_code)) {
            washoutEntry = w
            break
          }
        }
      }

      // Nearest AQ stations to the city center (top 6, with latest PM2.5/AQI)
      let stations = []
      const lat = area.center[0], lng = area.center[1]
      if (id !== 'thailand') {
        const D = 1.5
        const rows = db.all(
          `SELECT s.station_key, s.name_th, s.name_en, s.province_th, s.province_en,
                  s.lat, s.lng,
                  pm.value AS pm25, pm.obs_time AS pm25_time, aq.value AS aqi
           FROM stations s
           LEFT JOIN latest pm ON pm.source = s.source AND pm.station_key = s.station_key AND pm.metric = 'pm25'
           LEFT JOIN latest aq ON aq.source = s.source AND aq.station_key = s.station_key AND aq.metric = 'aqi'
           WHERE s.source = 'air4thai'
             AND s.lat BETWEEN ? AND ? AND s.lng BETWEEN ? AND ?`,
          lat - D, lat + D, lng - D, lng + D)
        const KM_LAT = 111, KM_LNG = 101
        stations = rows
          .map((r) => ({
            ...r,
            distance_km: Math.round(Math.sqrt(
              ((r.lat - lat) * KM_LAT) ** 2 + ((r.lng - lng) * KM_LNG) ** 2) * 10) / 10,
          }))
          .sort((a, b) => a.distance_km - b.distance_km)
          .slice(0, 6)
      }

      // Per-province weather + CAMS forecast (multi-metric strip source)
      let weather = null
      let aqForecast = null
      if (provinceRisk) {
        const code = String(provinceRisk.province_code)
        const wxRows = db.all(
          `SELECT metric, value FROM latest
           WHERE source = 'openmeteo' AND station_key = ? AND metric IN
             ('precip_fc_d0','precip_fc_48h','precip_prob_24h','precip_prob_48h','wind_fc_kmh','temp_c','rh_pct')`, code)
        weather = {}
        for (const r of wxRows) weather[r.metric] = r.value
        const aqRows = db.all(
          `SELECT metric, value, obs_time, station_key FROM latest
           WHERE source = 'openmeteo_aq' AND station_key = ? AND metric IN
             ('pm25_fc_24h','pm25_fc_48h','pm25_fc_72h','pm10_fc_24h','dust_fc_24h')`, code)
        aqForecast = {}
        for (const r of alignForecastRows(aqRows)) aqForecast[r.metric] = r.value
        aqForecast.forecast_base_day = bangkokDate()
      }

      // Multi-metric pollutant panel: worst reading per metric across this
      // province's Air4Thai stations. Gives the operator every pollutant in
      // one glance — PM2.5, PM10, O3, NO2, SO2, CO.
      let multiMetrics = null
      if (provinceRisk) {
        const code = String(provinceRisk.province_code)
        const mRows = db.all(
          `SELECT l.metric, MAX(l.value) AS value
           FROM latest l JOIN stations s
             ON s.source = l.source AND s.station_key = l.station_key
           WHERE l.source = 'air4thai' AND s.province_code = ?
             AND l.metric IN ('pm25','pm10','o3','no2','so2','co','aqi')
           GROUP BY l.metric`, code)
        multiMetrics = {}
        for (const r of mRows) multiMetrics[r.metric] = r.value
      }

      // Recent alerts for this province (last 5). The alerts table stores
      // province_th, not province_code, so we match on the name.
      let alerts = []
      if (provinceRisk) {
        alerts = db.all(
          `SELECT * FROM alerts WHERE province_th = ? ORDER BY id DESC LIMIT 5`,
          provinceRisk.province_th ?? '')
      }

      json(res, 200, {
        area,
        fetched_at: new Date().toISOString(),
        risk: provinceRisk,
        danger: dangerEntry,
        washout: washoutEntry,
        stations,
        weather,
        forecast: aqForecast,
        multi_metrics: multiMetrics,
        alerts,
        national_context: {
          dust_load_pct: risk.national?.dustLoadPct ?? null,
          national_band: risk.national?.band ?? null,
          worst_province: risk.national?.worstPm25 ?? null,
        },
      })
    },

    // Data-source catalog for integrators + JAXA / remote-sensing reference.
    'GET /api/region': async (req, res) => json(res, 200, await readRegionalOverview()),

    // The hourly model outlook on its own, for the main map's horizon.
    //
    // It is a separate endpoint rather than another field in /api/snapshot
    // because it is 77 provinces × 72 hours of numbers and the map only
    // needs it when a reader actually asks for a future hour. The model is
    // issued every few hours, so the answer is cached for ten minutes; a
    // reader who asks twice in a minute gets the same numbers, not a
    // different model run.
    'GET /api/outlook': (req, res) => json(res, 200, readOutlook()),

    'GET /api/sources': (req, res) => json(res, 200, {
      updated: new Date().toISOString(),
      pipelines: SOURCES.filter((s) => s.kind === 'pipeline'),
      remote: SOURCES.filter((s) => s.kind !== 'pipeline'),
      export: EXPORT_INFO,
      data_chain: DATA_CHAIN,
      observation_coverage: pmObservationCoverage(db),
      jaxa: {
        portal: 'https://earth.jaxa.jp/en/data/index.html',
        api: 'https://data.earth.jaxa.jp/',
        ptree: 'https://www.eorc.jaxa.jp/ptree/',
        note_th: 'GSMaP (ฝนจากดาวเทียม) และ Himawari-9 จาก JAXA — แผนที่ใช้ GIBS WMTS (Web Mercator) ให้ตรงกับ basemap',
        note_en: 'JAXA GSMaP precipitation and Himawari-9 — map tiles via NASA GIBS WMTS (Web Mercator) aligned to the basemap',
      },
    }),

    // AERONET ground truth — the only DIRECT aerosol measurement on the
    // dashboard, vs every other "AOD" tile which is a satellite inference.
    // Returns the most recent reading per active station (default = last
    // 24 h window; widen with ?days=N). Frontend uses this to draw the
    // ground-truth pins on the map and to flag where the satellite
    // AOD layers disagree with the ground measurement.
    'GET /api/aeronet': (req, res, url) => {
      // Default 7 days, NOT 1. AERONET publishes daily aggregates that arrive
      // one to two days late, so a 1-day window was empty for most of the day:
      // measured on 2026-10-17 the newest stored reading was 27 h old and
      // `days=1` returned zero rows while `days=7` returned five stations. An
      // endpoint whose default view is blank is indistinguishable from one
      // that is broken. The window bounds the query only — `latest` is still
      // one row per station — and the age of that row is published below so a
      // reader can judge it rather than assume it is current.
      const days = clamp(url.searchParams.get('days'), 1, 30, 7)
      const since = new Date(Date.now() - days * 86400_000).toISOString()
      const rows = db.all(
        `SELECT station, ts, aod_440, aod_500, aod_675, aod_870, aod_1020, precipitable_water_cm
           FROM aeronet_readings
          WHERE ts >= ?
          ORDER BY station, ts DESC`,
        since,
      )
      // Per-station latest (rows arrive ordered newest-first per station)
      const latest = {}
      for (const r of rows) {
        if (!latest[r.station]) latest[r.station] = r
      }
      // The size reading. AERONET gives optical depth at seven wavelengths and
      // we stored all seven without ever deriving the one summary that matters
      // for a public: whether the particles are coarse (dust) or fine (smoke),
      // because those need different precautions. Stated as qualitative —
      // `calibrated` is pinned false and no concentration is derived from it.
      const aerosol = {}
      for (const [station, r] of Object.entries(latest)) {
        aerosol[station] = { ...aerosolProfile(r), guidance: guidanceFor(aerosolProfile(r)), observed_at: r.ts }
      }
      // National read: the station reporting the most aerosol, which in a
      // dust episode is the one the episode actually reached.
      let dominant = null
      for (const [station, p] of Object.entries(aerosol)) {
        if (p.mode == null || p.load == null) continue
        if (!dominant || p.load > dominant.load) dominant = { station, load: p.load, mode: p.mode, alpha: p.alpha }
      }
      // Freshness, stated rather than assumed. AERONET is a daily-aggregate
      // ground truth source, so "today" is never the right claim here; this is
      // how old the newest reading actually is.
      const newest = rows.reduce((m, r) => (r.ts > m ? r.ts : m), '')
      const ageH = newest ? Math.round((Date.now() - Date.parse(newest)) / 3600_000) : null
      json(res, 200, {
        updated: new Date().toISOString(),
        window_days: days,
        stations: AERONET_STATIONS,
        latest,
        aerosol,
        dominant,
        aerosol_method: AEROSOL_METHOD,
        newest_reading_at: newest || null,
        reading_age_h: ageH,
        // Say the quiet part out loud instead of returning an empty object.
        empty_note: rows.length ? null :
          (ageH === null
            ? 'AERONET has not returned any reading for this window.'
            : `No AERONET reading in the last ${days} days; the newest stored reading is ${ageH} h old.`),
        count: rows.length,
      })
    },

    // PCD noise monitoring — per-station latest Leq + 7-day series for
    // the noise panel on the citizen dashboard. Drives the trend chart
    // ("is this station louder than yesterday?") and the legend marker.
    // Standards are embedded so the frontend can render the WHO/PCD
    // reference lines without needing to keep a separate constants file
    // in sync with the research section in research.js.
    'GET /api/noise': (req, res, url) => {
      const days = clamp(url.searchParams.get('days'), 1, 30, 7)
      const since = new Date(Date.now() - days * 86400_000).toISOString()
      const rows = db.all(
        `SELECT station_key, obs_time, value
           FROM readings
          WHERE source = 'pcd_noise' AND metric = 'noise_leq_db' AND obs_time >= ?
          ORDER BY station_key, obs_time DESC`,
        since,
      )
      // Group into per-station series (newest first); the latest entry is
      // also the "current" reading.
      const byStation = {}
      for (const r of rows) {
        const k = r.station_key
        if (!byStation[k]) byStation[k] = { series: [], latest: null, prev: null }
        // obs_time arrives as YYYY-MM-DDTHH:MM (Bangkok local); store the
        // raw value so the frontend can chart it directly.
        const entry = { obs_time: r.obs_time, leq_db: r.value }
        byStation[k].series.push(entry)
        if (!byStation[k].latest) {
          byStation[k].latest = entry
          // prev = the second entry (already DESC-sorted)
          if (r._nextRow && r._nextRow.station_key === k) byStation[k].prev = { obs_time: r._nextRow.obs_time, leq_db: r._nextRow.value }
        }
      }
      // The above trick leaves prev un-set because of the cursor-less
      // driver; rebuild prev cleanly per station from the already-sorted
      // series.
      for (const k of Object.keys(byStation)) {
        const s = byStation[k]
        if (s.series.length >= 2) {
          s.prev = s.series[1]
          s.delta_db = s.latest.leq_db - s.prev.leq_db
        } else {
          s.delta_db = null
        }
      }
      // Top noisy stations — sort by latest.leq_db DESC, top 10
      const top = Object.entries(byStation)
        .filter(([, v]) => v.latest?.leq_db != null)
        .sort((a, b) => b[1].latest.leq_db - a[1].latest.leq_db)
        .slice(0, 10)
        .map(([k, v]) => ({ station_key: k, leq_db: v.latest.leq_db, obs_time: v.latest.obs_time, delta_db: v.delta_db }))
      json(res, 200, {
        updated: new Date().toISOString(),
        window_days: days,
        stations: byStation,
        top_noisy: top,
        // Standards are the same as the in-document references — keep the
        // endpoint self-contained so the frontend doesn't have to maintain
        // a parallel constants file.
        standards: {
          who_lden: { value: 53, unit: 'dB(A) Lden',
                      label_th: 'WHO 53 dB Lden — ปกป้องหัวใจและหลอดเลือด',
                      label_en: 'WHO 53 dB Lden — cardiovascular protection' },
          who_night: { value: 44, unit: 'dB(A) Lnight',
                       label_th: 'WHO 44 dB Lnight — ปกป้องการนอนหลับ',
                       label_en: 'WHO 44 dB Lnight — sleep protection' },
          pcd_residential_day: { value: 55, unit: 'dB(A)',
                                 label_th: 'เกณฑ์อาคารที่พักอาศัย (กลางวัน) — ตามประกาศ คพ.',
                                 label_en: 'PCD residential day limit' },
          pcd_residential_night: { value: 45, unit: 'dB(A)',
                                   label_th: 'เกณฑ์อาคารที่พักอาศัย (กลางคืน) — ตามประกาศ คพ.',
                                   label_en: 'PCD residential night limit' },
          pcd_commercial_day: { value: 70, unit: 'dB(A)',
                                label_th: 'เกณฑ์เขตพาณิชยกรรม (กลางวัน)',
                                label_en: 'PCD commercial day limit' },
          pcd_industrial_day: { value: 75, unit: 'dB(A)',
                                label_th: 'เกณฑ์เขตอุตสาหกรรม (กลางวัน)',
                                label_en: 'PCD industrial day limit' },
          // Loudest reading observed in the 7-day window → useful as a
          // "you'll see this again" baseline for the trend chart.
          loud_threshold: { value: 70, unit: 'dB(A)',
                            label_th: '70 dB(A) — ระดับที่ควรลดการสัมผัสเรื้อรัง',
                            label_en: '70 dB(A) — chronic exposure should be reduced' },
        },
        source_url: 'http://noisemonitor.net/web/station.php',
      })
    },

    // Historical daily exports compiled from our SQLite collection.
    'GET /api/export/days': (req, res, url) => {
      const limit = Math.floor(clamp(url.searchParams.get('limit'), 1, 730, 365))
      json(res, 200, { days: listExportDays(db, limit), export: EXPORT_INFO })
    },

    'GET /api/export/daily': (req, res, url) => {
      const day = (url.searchParams.get('date') ?? '').trim()
      const format = url.searchParams.get('format') === 'csv' ? 'csv' : 'json'
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return json(res, 400, { error: 'date required (YYYY-MM-DD)' })
      try {
        // A recent day aggregates ~200k raw rows synchronously (~1 s of frozen
        // event loop), and the history panel triggers it on every expand. A
        // past day never changes, so build it once; today refreshes every
        // 5 min. Only a cache MISS spends the per-IP build budget.
        const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10)
        const hit = dailyExportCache.get(day)
        const fresh = hit && (day < today || Date.now() - hit.at < 5 * 60_000)
        let bundle
        if (fresh) {
          bundle = hit.bundle
        } else {
          if (!allow(req, { key: 'export_daily_build', limit: 12, windowMs: 60_000 })) {
            return json(res, 429, { error: 'too many day builds — try again in a minute' })
          }
          bundle = buildDailyExport(db, day)
          dailyExportCache.delete(day)
          dailyExportCache.set(day, { bundle, at: Date.now() })
          while (dailyExportCache.size > 60) dailyExportCache.delete(dailyExportCache.keys().next().value)
        }
        if (format === 'csv') {
          res.writeHead(200, {
            'content-type': 'text/csv; charset=utf-8',
            'content-disposition': `attachment; filename="airdash-${day}.csv"`,
            'cache-control': 'public, max-age=3600',
          })
          res.end('\uFEFF' + dailyToCsv(bundle))
          return
        }
        json(res, 200, bundle)
      } catch (err) {
        json(res, 400, { error: String(err?.message ?? err) })
      }
    },

    'GET /api/export/full': (req, res, url) => {
      // Whole readings_hourly table: measured 2.2 s of synchronous work and
      // 23.7 MB per request, uncached — ~27 requests a minute from ONE client
      // kept the event loop pinned (audit 2026-09-28, finding H4). Build at most
      // once per 10 min for EVERYONE (a global guard, because per-IP limits can
      // be bypassed via X-Forwarded-For on the tunnel host), keep it gzipped,
      // and serve that. Stale-but-present beats rebuilding under load.
      const format = url.searchParams.get('format') === 'json' ? 'json' : 'csv'
      try {
        const now = Date.now()
        const entry = fullExportCache[format]
        if (!entry || now - entry.at > 10 * 60_000) {
          if (entry && now - fullExportCache.lastBuildAt < 60_000) {
            // Someone just rebuilt the other format; serve what we have.
          } else if (!entry && now - fullExportCache.lastBuildAt < 10_000) {
            return json(res, 429, { error: 'the full export is being rebuilt — try again in a few seconds' })
          } else {
            fullExportCache.lastBuildAt = now
            const bundle = buildFullExport(db)
            const body = format === 'json' ? JSON.stringify(bundle) : '\uFEFF' + fullToCsv(bundle)
            fullExportCache[format] = { at: now, gz: gzipSync(Buffer.from(body)) }
          }
        }
        const { gz, at } = fullExportCache[format]
        const headers = format === 'json'
          ? { ...SECURITY_HEADERS, 'content-type': 'application/json; charset=utf-8' }
          : { ...SECURITY_HEADERS, 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="airdash-full-dataset.csv"' }
        headers['cache-control'] = 'public, max-age=600'
        headers['x-airdash-built-at'] = new Date(at).toISOString()
        if (/\bgzip\b/.test(req.headers['accept-encoding'] ?? '')) {
          res.writeHead(200, { ...headers, 'content-encoding': 'gzip', vary: 'Accept-Encoding' }).end(gz)
        } else {
          res.writeHead(200, headers).end(gunzipSync(gz))
        }
      } catch (err) {
        json(res, 500, { error: String(err?.message ?? err) })
      }
    },

    'GET /api/series': (req, res, url) => {
      const source = url.searchParams.get('source')
      const station = url.searchParams.get('station')
      const metric = url.searchParams.get('metric')
      if (!source || !station || !metric) return json(res, 400, { error: 'source, station, metric required' })
      const hours = clamp(url.searchParams.get('hours'), 1, 24 * 365, 72)
      const cutoffLocal = new Date(Date.now() + 7 * 3600_000 - hours * 3600_000).toISOString().slice(0, 16)
      const raw = db.all(
        // INDEXED BY: left to itself the planner picks the COVERING
        // idx_readings_metric_cover (metric, obs_time, …), i.e. it walks every
        // reading of this metric in the window across ALL ~4,400 stations and
        // then filters to one. Measured 2.84 s cold for a rain gauge at the
        // default 72 h vs 0.024 s seeking straight to the station (audit
        // 2026-09-28). This runs on every station click (detail.js).
        `SELECT obs_time, value FROM readings INDEXED BY ${SERIES_INDEX}
         WHERE source = ? AND station_key = ? AND metric = ? AND obs_time >= ?
         ORDER BY obs_time`, source, station, metric, cutoffLocal)
      const hourly = db.all(
        `SELECT hour || ':00' AS obs_time, v_avg AS value FROM readings_hourly
         WHERE source = ? AND station_key = ? AND metric = ? AND hour >= ?
         ORDER BY hour`, source, station, metric, cutoffLocal.slice(0, 13))
      const seen = new Set(raw.map((r) => r.obs_time.slice(0, 13)))
      const merged = [...hourly.filter((h) => !seen.has(h.obs_time.slice(0, 13))), ...raw]
        .sort((a, b) => a.obs_time.localeCompare(b.obs_time))
      json(res, 200, { source, station, metric, hours, points: merged })
    },

    'GET /api/stations': (req, res, url) => {
      const q = (url.searchParams.get('q') ?? '').trim()
      if (!q) return json(res, 400, { error: 'q required' })
      const like = `%${escapeLike(q)}%`
      const rows = db.all(
        `SELECT source, station_key, name_th, name_en, province_th, province_en, lat, lng
         FROM stations
         WHERE name_th LIKE ? ESCAPE '\\' OR name_en LIKE ? ESCAPE '\\'
            OR province_th LIKE ? ESCAPE '\\' OR province_en LIKE ? ESCAPE '\\'
         LIMIT 20`, like, like, like, like)
      json(res, 200, { q, results: rows })
    },

    'GET /api/alerts': (req, res, url) => {
      const limit = Math.floor(clamp(url.searchParams.get('limit'), 1, 500, 100))
      // min_severity: rain notices (sev 1) outnumber everything else, so
      // "any serious alert lately?" must filter, not scan the newest N.
      const minSev = clamp(url.searchParams.get('min_severity'), 0, 3, 0)
      json(res, 200, { alerts: db.all(minSev > 0
        ? 'SELECT * FROM alerts INDEXED BY idx_alerts_sev WHERE severity >= ? ORDER BY id DESC LIMIT ?'
        : 'SELECT * FROM alerts WHERE severity >= ? ORDER BY id DESC LIMIT ?', minSev, limit) })
    },

    // Aggregated alert ledger — the research paper plots the full history,
    // which /api/alerts cannot serve (it returns the newest N rows only).
    // GROUP BY on ~45k rows is cheap, but it is still a table scan, so the
    // result is cached in-memory with a TTL like the daily aggregates above.
    'GET /api/alerts/summary': (req, res) => {
      if (alertSummaryCache && Date.now() - alertSummaryCache.at < ALERT_SUMMARY_TTL_MS) {
        return json(res, 200, alertSummaryCache.body)
      }
      const byRule = db.all(
        'SELECT rule, COUNT(*) AS n, MIN(ts) AS first_ts, MAX(ts) AS last_ts FROM alerts GROUP BY rule ORDER BY n DESC')
      const bySeverity = db.all('SELECT severity, COUNT(*) AS n FROM alerts GROUP BY severity ORDER BY severity')
      const body = {
        updated: new Date().toISOString(),
        total: byRule.reduce((a, r) => a + r.n, 0),
        by_rule: byRule,
        by_severity: bySeverity,
      }
      alertSummaryCache = { at: Date.now(), body }
      json(res, 200, body)
    },

    'GET /api/news': (req, res, url) => {
      const limit = Math.floor(clamp(url.searchParams.get('limit'), 1, 100, 30))
      json(res, 200, {
        news: withNewsPlaces(db.all(
          `SELECT feed, title, link, published_at, fetched_at,
                  province_code, province_th, province_en, lat, lng, is_fire, places_json
           FROM news_items ORDER BY COALESCE(published_at, fetched_at) DESC LIMIT ?`,
          limit)),
      })
    },

    'GET /api/tap/recent': (req, res, url) => {
      const limit = Math.floor(clamp(url.searchParams.get('limit'), 1, 500, 200))
      const rows = db.all('SELECT * FROM events ORDER BY id DESC LIMIT ?', limit)
      json(res, 200, { events: rows.reverse().map((e) => bus.publicShape(e)) })
    },

    'GET /api/tap': (req, res) => {
      if (bus.stats().clients >= CONFIG.maxSseClients) {
        return json(res, 503, { error: 'too many live connections, retry shortly' })
      }
      res.writeHead(200, {
        'content-type': 'text/event-stream',
        'cache-control': 'no-store',
        connection: 'keep-alive',
        'x-accel-buffering': 'no',
      })
      res.write('retry: 3000\n\n')
      bus.subscribe(res, req.headers['last-event-id'])
    },

    // The Air Library — bible + knowledge notes, searchable and rendered.
    'GET /api/library/toc': (req, res, url) => json(res, 200, libraryToc(db, url.searchParams.get('lang') === 'en' ? 'en' : 'th')),

    'GET /api/library/search': (req, res, url) => {
      const q = (url.searchParams.get('q') ?? '').trim()
      const lang = url.searchParams.get('lang') === 'en' ? 'en' : 'th'
      const limit = Math.floor(clamp(url.searchParams.get('limit'), 1, 50, 20))
      json(res, 200, searchLibrary(db, { q, lang, limit }))
    },

    'GET /api/library/doc': (req, res, url) => {
      const key = (url.searchParams.get('key') ?? '').trim()
      const lang = url.searchParams.get('lang') === 'en' ? 'en' : 'th'
      if (!key) return json(res, 400, { error: 'key required' })
      const doc = libraryDoc(db, { key, lang })
      if (!doc) return json(res, 404, { error: 'not found' })
      json(res, 200, doc)
    },

    // Universal place search — provinces, stations, focus areas in one index.
    'GET /api/search': (req, res, url) => {
      const q = url.searchParams.get('q') ?? ''
      const limit = Math.floor(clamp(url.searchParams.get('limit'), 1, 50, 20))
      json(res, 200, searchGazetteer(db, { q, limit }))
    },

    // Place detail — nearest stations, forecast, context for a lat/lng.
    'GET /api/place': (req, res, url) => {
      const point = coordinates(url)
      if (!point) return json(res, 400, { error: 'valid lat and lng within Thailand coverage required' })
      const { lat, lng } = point
      const province_th = url.searchParams.get('province') ?? null
      const radius = clamp(url.searchParams.get('radius'), 5, 100, 30)
      const detail = placeDetail(db, { lat, lng, province_th, radius_km: radius })
      // The "so what" layer: plain-language verdict for this exact place.
      // Try exact province name first; if that fails (district/tambon search
      // where province_th doesn't match the risk engine's list), fall back
      // to the nearest province by centroid so the verdict is never blank.
      const risk = riskEngine.get()
      let prov = province_th
        ? risk.provinces.find((x) => x.province_th === province_th) ?? null
        : null
      if (!prov && Number.isFinite(lat) && Number.isFinite(lng)) {
        let best = null, bd = Infinity
        for (const p of risk.provinces) {
          if (p.province_code === '99' || !Number.isFinite(p.lat) || !Number.isFinite(p.lng)) continue
          const d = (p.lat - lat) ** 2 + (p.lng - lng) ** 2
          if (d < bd) { bd = d; best = p }
        }
        prov = best
      }
      // Satellite rain (IMERG) for the province, if the source is configured —
      // rain falling right now means washout is already underway.
      const sat = prov?.province_code
        ? db.get(`SELECT value, obs_time FROM latest
                   WHERE source = 'imerg' AND station_key = ? AND metric = 'sat_rain_mmh'`,
                 String(prov.province_code)) ?? null
        : null
      detail.sat_rain = sat
      // Pass the actual nearest stations so the verdict catches a smoky valley
      // near this city even when it sits across a province border.
      detail.verdict = provinceVerdict(prov, sat, detail.nearest_air ?? detail.nearest_water)
      // TMD weather for the card: 5-day forecast + nearest synoptic station.
      detail.weather = weatherAtDb(db, { lat, lng, province_code: prov?.province_code ?? null })
      json(res, 200, detail)
    },

    // /<slug> deep-link resolver. Returns the same shape /api/place does
    // for a coordinate, so the client can reuse the place-card pipeline
    // and the URL bar stays at /<slug> for sharing.
    'GET /api/place/slug/:slug': (req, res, url) => {
      const slug = url.searchParams.get(':slug')
      const result = resolvePlaceSlug(slug)
      if (!result) return json(res, 404, { error: 'unknown place slug' })
      json(res, 200, { result })
    },

    // Direct tambon / district search (sub-route of the universal search).
    // Kept as separate endpoints for clients that want only admin-level hits.
    'GET /api/search/tambons': (req, res, url) => {
      const q = url.searchParams.get('q') ?? ''
      const lang = url.searchParams.get('lang') === 'th' ? 'th' : 'en'
      const limit = Math.floor(clamp(url.searchParams.get('limit'), 1, 50, 12))
      if (q.length < 2) return json(res, 200, { q, results: [] })
      json(res, 200, { q, results: searchTambons(q, lang, limit) })
    },
    'GET /api/search/districts': (req, res, url) => {
      const q = url.searchParams.get('q') ?? ''
      const lang = url.searchParams.get('lang') === 'th' ? 'th' : 'en'
      const limit = Math.floor(clamp(url.searchParams.get('limit'), 1, 50, 12))
      if (q.length < 2) return json(res, 200, { q, results: [] })
      json(res, 200, { q, results: searchDistricts(q, lang, limit) })
    },

    // Postal-code lookup — 5 digits → tambon / district / province.
    // Every Thai postal code maps to exactly one tambon, so this is the
    // primary "I don't know my tambon name but I know my zip" path.
    'GET /api/postal': (req, res, url) => {
      const lang = url.searchParams.get('lang') === 'th' ? 'th' : 'en'
      const zip = url.searchParams.get('zip') ?? url.searchParams.get('q') ?? ''
      json(res, 200, { zip, results: lookupPostal(zip, lang) })
    },

    // Deep-link place: ?kind=tambon&code=110101 → returns one row.
    'GET /api/lookup': (req, res, url) => {
      const kind = url.searchParams.get('kind')
      const code = url.searchParams.get('code')
      if (!kind || !code) return json(res, 400, { error: 'kind and code required' })
      const lang = url.searchParams.get('lang') === 'th' ? 'th' : 'en'
      json(res, 200, { result: lookupPlace(code, kind, lang) })
    },

    // Province boundary GeoJSON — 77 features, served from the open mirror
    // (chingchai/OpenGISData-Thailand, CC-BY 4.0) and merged into the
    // risk layer so provinces get a colored choropleth overlay. Static
    // cache, ~1.6 MB, but easy to gzip at the edge.
    'GET /api/province-boundaries': (req, res) => {
      res.writeHead(200, {
        'content-type': 'application/geo+json',
        'cache-control': 'public, max-age=86400',
      })
      res.end(JSON.stringify(provinceBoundariesGeoJson))
    },

    'GET /api/chat/status': (req, res) => json(res, 200, rag.status()),

    'POST /api/chat': async (req, res) => {
      // The local LLM call is the single most expensive thing this server
      // does — a tighter per-IP window than the general limit.
      if (!allow(req, { key: 'chat', limit: 10, windowMs: 60_000 })) {
        return json(res, 429, { error: 'too many chat requests, slow down' })
      }
      let body
      try { body = JSON.parse(await readBody(req)) } catch { return json(res, 400, { error: 'invalid JSON body' }) }
      const message = typeof body?.message === 'string' ? body.message.trim() : ''
      const lang = body?.lang === 'en' ? 'en' : 'th'
      if (!message || message.length > 2000) return json(res, 400, { error: 'message required (≤2000 chars)' })
      await rag.chat({ req, message, lang, res })
    },

    // ── FAQ cache + chat telemetry (admin / operator surfaces) ───────────
    // These can rewrite what the chatbot tells users or read every question
    // ever asked — gated on the X-Admin-Token header (see server/faq.js).
    // Feedback (below) is the one end-user-facing exception: any chat
    // visitor rating their own answer, not an operator action.
    'GET /api/chat/faqs': (req, res, url) => {
      if (!faq.isAdmin(req)) return json(res, 401, { error: 'admin token required' })
      const lang = url.searchParams.get('lang')
      const onlyApproved = url.searchParams.get('approved') === '1'
      const limit = Math.floor(clamp(url.searchParams.get('limit'), 1, 200, 50))
      json(res, 200, { faqs: faq.listFaqs({ lang, onlyApproved, limit }) })
    },
    'GET /api/chat/logs': (req, res, url) => {
      if (!faq.isAdmin(req)) return json(res, 401, { error: 'admin token required' })
      const limit = Math.floor(clamp(url.searchParams.get('limit'), 1, 500, 50))
      const servedFrom = url.searchParams.get('served_from')
      json(res, 200, { logs: faq.recentLogs({ limit, servedFrom }) })
    },
    'POST /api/chat/faqs/cluster': async (req, res) => {
      if (!faq.isAdmin(req)) return json(res, 401, { error: 'admin token required' })
      // Manual trigger of the daily cluster pass.
      const out = await faq.clusterRecent()
      json(res, 200, out)
    },
    'POST /api/chat/faqs/:id/approve': async (req, res, url) => {
      if (!faq.isAdmin(req)) return json(res, 401, { error: 'admin token required' })
      const id = Number(url.searchParams.get(':id'))
      let body
      try { body = JSON.parse(await readBody(req)) } catch { return json(res, 400, { error: 'invalid JSON' }) }
      if (!body?.response_template || body.response_template.length < 5) {
        return json(res, 400, { error: 'response_template required (≥5 chars)' })
      }
      json(res, 200, { faq: faq.approve(id, body.response_template) })
    },
    'POST /api/chat/faqs/:id/reject': async (req, res, url) => {
      if (!faq.isAdmin(req)) return json(res, 401, { error: 'admin token required' })
      const id = Number(url.searchParams.get(':id'))
      faq.reject(id)
      json(res, 200, { ok: true })
    },
    'POST /api/chat/faqs/:id': async (req, res, url) => {
      if (!faq.isAdmin(req)) return json(res, 401, { error: 'admin token required' })
      // Edit the response_template without changing approval.
      const id = Number(url.searchParams.get(':id'))
      let body
      try { body = JSON.parse(await readBody(req)) } catch { return json(res, 400, { error: 'invalid JSON' }) }
      if (!body?.response_template) return json(res, 400, { error: 'response_template required' })
      faq.setResponse(id, body.response_template)
      json(res, 200, { ok: true })
    },
    'POST /api/chat/logs/:id/feedback': async (req, res, url) => {
      const id = Number(url.searchParams.get(':id'))
      let body
      try { body = JSON.parse(await readBody(req)) } catch { return json(res, 400, { error: 'invalid JSON' }) }
      const v = Number(body?.value)
      if (v !== 1 && v !== -1 && v !== 0) return json(res, 400, { error: 'value must be 1, -1, or 0' })
      faq.recordFeedback(id, v)
      json(res, 200, { ok: true })
    },

    // ── Nearest AQ stations ──────────────────────────────────────────
    // The endpoint that powers "what am I breathing right now?" in the
    // citizen hero: the K nearest Air4Thai stations to a point with their
    // latest PM2.5 / AQI and how fresh the reading is.
    'GET /api/stations/nearest': (req, res, url) => {
      const point = coordinates(url)
      if (!point) return json(res, 400, { error: 'valid lat and lng within Thailand coverage required' })
      const { lat, lng } = point
      const limit = Math.floor(clamp(url.searchParams.get('limit'), 1, 20, 3))
      // Bbox prefilter (~1.5° ≈ 165 km) keeps this on the geo index, then
      // exact-ish distance sort in JS over the small candidate set.
      const D = 1.5
      const rows = db.all(
        `SELECT s.station_key, s.name_th, s.name_en, s.province_th, s.province_en,
                s.lat, s.lng,
                pm.value AS pm25, pm.obs_time AS pm25_time,
                aq.value AS aqi
         FROM stations s
         LEFT JOIN latest pm ON pm.source = s.source AND pm.station_key = s.station_key AND pm.metric = 'pm25'
         LEFT JOIN latest aq ON aq.source = s.source AND aq.station_key = s.station_key AND aq.metric = 'aqi'
         WHERE s.source = 'air4thai'
           AND s.lat BETWEEN ? AND ? AND s.lng BETWEEN ? AND ?`,
        lat - D, lat + D, lng - D, lng + D)
      const KM_LAT = 111, KM_LNG = 101
      const stations = rows
        .map((r) => ({
          ...r,
          distance_km: Math.round(Math.sqrt(
            ((r.lat - lat) * KM_LAT) ** 2 + ((r.lng - lng) * KM_LNG) ** 2) * 10) / 10,
        }))
        .sort((a, b) => a.distance_km - b.distance_km)
        .slice(0, limit)
      json(res, 200, {
        source: 'air4thai',
        origin: { lat, lng },
        count: stations.length,
        stations,
      })
    },

    // ── CCTV: cameras that show the air ────────────────────────────────────
    // The catalog is FloodDash's (GISTDA + iTIC + NST), health-checked every
    // 30 min so a dead stream is not shown as a working camera. Each camera
    // carries `air`: the nearest fresh Air4Thai PM2.5 reading, so the picture
    // and the number sit side by side. ?live=1 → only streams PROVEN alive.
    'GET /api/cctv/all': async (req, res, url) => {
      if (!allow(req, { key: 'cctv', limit: 30, windowMs: 60_000 })) return json(res, 429, { error: 'too many requests — wait a minute' })
      try {
        hydrateCctvHealth(db)
        const out = await composeAllCctv({ timeoutMs: 30_000 })
        let cameras = out.cameras
        if (url.searchParams.get('live') === '1') cameras = cameras.filter((c) => c.stream_status === 'live')
        const near = url.searchParams.get('near')
        if (near) {
          const [lat, lng] = near.split(',').map(Number)
          if (!Number.isFinite(lat) || !Number.isFinite(lng)) return json(res, 400, { error: 'near=lat,lng' })
          const radius = clamp(url.searchParams.get('radius_km'), 0, 200, 50)
          const limit = Math.floor(clamp(url.searchParams.get('limit'), 1, 50, 8))
          cameras = cameras
            .map((c) => ({ ...c, km: Math.round(Math.hypot((c.lat - lat) * 111, (c.lng - lng) * 104) * 10) / 10 }))
            .filter((c) => c.km <= radius).sort((a, b) => a.km - b.km).slice(0, limit)
        }
        const stations = airStationsNow(db)
        const visionIdx = loadVisionIndex(db)
        cameras = withVision(pairAir(cameras, stations), visionIdx)
        json(res, 200, {
          ...out,
          cameras,
          total: cameras.length,
          // What the frames we could actually read look like. calibrated is
          // false: the station in `air` is the measurement, `vision` is a look.
          vision_summary: summarizeLooks(visionIdx),
        })
      } catch (e) {
        log('warn', 'cctv catalog failed', { error: String(e) })
        json(res, 502, { error: 'cctv aggregate failed', sources: listCctvSources() })
      }
    },

    // The cameras looking at the worst air right now: for each hazy station
    // (highest PM2.5 first) the nearest camera that is actually working.
    // `?include_down=1` (haze season, 2026-09-28): also surface DOWN cameras
    // that have a viewer_url pointing at a public source page (iTIC, DOH).
    // They rank last so live streams always win ties, but a user driving
    // Highway 11 from Chiang Mai to Lampang can still see "this cam exists
    // at km 559 — open the source page".
    'GET /api/cctv/haze-eyes': async (req, res, url) => {
      if (!allow(req, { key: 'cctv-eyes', limit: 30, windowMs: 60_000 })) return json(res, 429, { error: 'too many requests — wait a minute' })
      try {
        const limit = Math.floor(clamp(url.searchParams.get('limit'), 1, 24, 12))
        const minPm25 = clamp(url.searchParams.get('min_pm25'), 0, 500, 25)
        const includeDown = url.searchParams.get('include_down') === '1' || url.searchParams.get('include_down') === 'true'
        json(res, 200, await loadHazeEyes(db, { limit, minPm25, includeDown }))
      } catch (e) {
        log('warn', 'haze-eyes failed', { error: String(e) })
        json(res, 502, { error: 'haze-eyes failed' })
      }
    },

    // One place, three witnesses: the camera facing that air, credited
    // press/citizen reports for the province, approved LINE notes, and the
    // headlines that name it. Wet-season days have nothing over 25 µg/m³;
    // the route then shows the cameras nearest the highest readings and
    // says so, rather than opening an empty window.
    'GET /api/witness': async (req, res) => {
      if (!allow(req, { key: 'witness', limit: 30, windowMs: 60_000 })) return json(res, 429, { error: 'too many requests — wait a minute' })
      try {
        let eyesBody = await loadHazeEyes(db, { limit: 8, minPm25: 25, includeDown: false })
        let relaxed = false
        let includedDown = false
        if (eyesBody.count < 4) {
          const softer = await loadHazeEyes(db, { limit: 8, minPm25: 0, includeDown: false })
          if (softer.count > eyesBody.count) { eyesBody = softer; relaxed = true }
        }
        if (eyesBody.count < 3) {
          const withDown = await loadHazeEyes(db, { limit: 8, minPm25: 0, includeDown: true })
          if (withDown.count > eyesBody.count) { eyesBody = withDown; relaxed = true; includedDown = true }
        }
        let press = []
        try {
          press = db.all(
            `SELECT id, source_url, title_raw, credit_line, place_name, place_kind,
                    province_code, pin_precision, claims_json, created_at
             FROM citizen_haze_reports WHERE status = 'live'
             ORDER BY created_at DESC LIMIT 80`)
            .map((r) => ({ ...r, claims: safeMeta(r.claims_json) }))
        } catch { press = [] }
        let street = []
        try {
          street = db.all(
            `SELECT id, kind, message, lat, lng, province_code, province_th, province_en, created_at,
                    CASE WHEN image_path IS NOT NULL AND length(image_path) > 0 THEN 1 ELSE 0 END AS has_image
             FROM line_reports WHERE status = 'approved'
             ORDER BY id DESC LIMIT 40`)
        } catch { street = [] }
        const news = withNewsPlaces(db.all(
          `SELECT title, link, published_at, fetched_at, province_code, province_th, is_fire, places_json
           FROM news_items ORDER BY COALESCE(published_at, fetched_at) DESC LIMIT 60`))
        const composed = composeWitness({ eyes: eyesBody.eyes, press, street, news })
        json(res, 200, {
          generated_at: new Date().toISOString(),
          relaxed,
          included_down: includedDown,
          vision_note_th: eyesBody.vision_note_th,
          vision_note_en: eyesBody.vision_note_en,
          note_th: relaxed
            ? (includedDown
              ? 'สตรีมสดส่วนใหญ่ออฟไลน์ — แสดงกล้องบนเส้นทางที่ค่าฝุ่นสูง เปิดภาพที่ต้นทางได้'
              : 'ตอนนี้ไม่มีพื้นที่ที่ PM2.5 เกิน 25 — แสดงกล้องใกล้สถานีที่ค่าสูงสุด อากาศโดยรวมอยู่ในเกณฑ์ดี')
            : 'เรียงจากค่า PM2.5 ของสถานี สูงไปต่ำ ข่าวและรายงานเป็นของจังหวัดเดียวกับสถานีนั้น',
          note_en: relaxed
            ? (includedDown
              ? 'Most live streams are offline — showing cameras near the highest readings. Open the picture at its source.'
              : 'Nothing is above 25 µg/m³ — showing cameras near the highest readings. The air is broadly fine.')
            : 'Highest station PM2.5 first. Reports and headlines are for that station’s province.',
          ...composed,
        })
      } catch (e) {
        log('warn', 'witness failed', { error: String(e) })
        json(res, 502, { error: 'witness failed' })
      }
    },

    // Every camera in northern Thailand (lat>=17) paired with its nearest
    // fresh PM2.5 station. Different from /api/cctv/haze-eyes:
    //   - includes DOWN cameras (with viewer_url fallback) so users can
    //     see which cameras exist on their planned road and where to look
    //     them up on the source's own page (DOH, iTIC). Filter logic
    //     without a filter would return the whole map at once.
    //   - sorted by nearest-station's PM2.5 descending so the most
    //     air-relevant highway cams surface first.
    //   - capped at `limit` (default 60) and `min_lat` (default 17)
    //     so a future addition of more sources can't accidentally serve
    //     the world.
    // `?live=1` strips down / unknown cams.
    'GET /api/cctv/north': async (req, res, url) => {
      if (!allow(req, { key: 'cctv-eyes', limit: 30, windowMs: 60_000 })) return json(res, 429, { error: 'too many requests — wait a minute' })
      try {
        const limit = Math.floor(clamp(url.searchParams.get('limit'), 1, 200, 60))
        const minLat = clamp(url.searchParams.get('min_lat'), 13, 21, 17)
        const maxKm = clamp(url.searchParams.get('max_km'), 1, 100, 30)
        const liveOnly = url.searchParams.get('live') === '1'
        hydrateCctvHealth(db)
        const cat = await composeAllCctv({ timeoutMs: 30_000 })
        const visionIdx = loadVisionIndex(db)
        let cams = withVision(northHazeCams(cat.cameras, airStationsNow(db), { limit, minLat, maxKm }), visionIdx)
        if (liveOnly) cams = cams.filter((c) => c.stream_status === 'live')
        json(res, 200, {
          generated_at: new Date().toISOString(),
          min_lat: minLat,
          max_km: maxKm,
          count: cams.length,
          health: cat.health,
          vision_summary: summarizeLooks(visionIdx),
          cameras: cams,
        })
      } catch (e) {
        log('warn', 'cctv/north failed', { error: String(e) })
        json(res, 502, { error: 'cctv north failed' })
      }
    },

    // ── Citizen and press haze reports, pinned to the map ─────────────
    // `?claims=smoke` filters to reports that say it is a fire; the claim
    // label is the point of the layer, because ฝุ่น (combustion) and
    // ฝนพิชั่น (an incoming washout that will clear it) are both "haze"
    // and call for opposite advice.
    'GET /api/citizen-reports': async (req, res, url) => {
      if (!allow(req, { key: 'citizen-reports', limit: 60, windowMs: 60_000 })) {
        return json(res, 429, { error: 'too many requests — wait a minute' })
      }
      try {
        const limit = Math.floor(clamp(url.searchParams.get('limit'), 1, 400, 120))
        const province = url.searchParams.get('province')
        const claim = url.searchParams.get('claims')
        const minConf = clamp(url.searchParams.get('min_confidence'), 0, 4, 1)
        const where = [`status = 'live'`]
        const args = []
        if (province) { where.push('province_code = ?'); args.push(String(province).padStart(2, '0')) }
        if (minConf) { where.push('geocode_confidence >= ?'); args.push(minConf) }
        if (claim && /^(smoke|dust|fog|washout)$/.test(claim)) {
          // claims_json is a small object per row; a LIKE on the boolean key
          // is enough at this table's size and avoids a JSON extension that
          // SQLite may or may not have been compiled with.
          where.push(`claims_json LIKE ?`); args.push(`%"${claim}":true%`)
        }
        const rows = db.all(
          `SELECT id, source, source_url, title_raw, lang, credit_line, lat, lng,
                  place_name, place_kind, province_code, geocode_confidence,
                  pin_precision, matched_text, claims_json, pm25_nearby, pm25_km,
                  pm25_band, created_at, live_expires_at
           FROM citizen_haze_reports
           WHERE ${where.join(' AND ')}
           ORDER BY created_at DESC LIMIT ?`, ...args, limit)
        // Sources are listed so the layer can always show where its pins came
        // from. A layer that can silently change its sources is a layer whose
        // pins cannot be trusted.
        const sources = db.all(
          `SELECT source, count(*) AS n, max(created_at) AS latest
           FROM citizen_haze_reports WHERE status = 'live' GROUP BY source ORDER BY n DESC`)
        json(res, 200, {
          generated_at: new Date().toISOString(),
          count: rows.length,
          sources,
          // Stated so the UI can label a province-centroid pin as such rather
          // than presenting it as a street-level observation.
          note_th: 'หมุดแบบจังหวัดหมายถึงจุดกึ่งกลางของจังหวัด ไม่ใช่จุดที่รายงาน — ดูระดับความแม่นยำของแต่ละหมุด',
          note_en: 'A province pin is the province centroid, not the reported location — read each pin\'s precision',
          reports: rows.map((r) => ({ ...r, claims: safeMeta(r.claims_json) })),
        })
      } catch (e) {
        log('warn', 'citizen-reports failed', { error: String(e) })
        json(res, 500, { error: 'citizen reports unavailable' })
      }
    },

    // ── Camera-frame haze features, reported honestly ──────────────────
    // The read side of server/vision/hazeVision.js. Exists so the collected
    // features are inspectable rather than being a private training set. It
    // deliberately exposes `calibrated: false` and the reason a score was
    // withheld, because a consumer that reads features without those two
    // fields would be presenting a triage number as a measurement.
    'GET /api/cctv/frame': (req, res, url) => {
      const key = url.searchParams.get('camera')
      if (!key || key.length > 200) return json(res, 400, { error: 'camera key required' })
      const latest = db.get('SELECT obs_time, has_preview FROM cctv_haze_frames WHERE camera_key = ? ORDER BY obs_time DESC LIMIT 1', key)
      if (!latest?.has_preview || Date.now() - Date.parse(latest.obs_time) > VISION_WINDOW_H*3600_000) {
        return json(res, 404, { error: 'no recent camera sample' })
      }
      res.setHeader('x-airdash-sampled-at', latest.obs_time)
      if (!sendFile(res, previewPath(key), { contentType: 'image/jpeg', cacheControl: 'no-store' })) {
        json(res, 404, { error: 'camera sample unavailable' })
      }
    },
    'GET /api/haze-vision': async (req, res, url) => {
      if (!allow(req, { key: 'haze-vision', limit: 60, windowMs: 60_000 })) {
        return json(res, 429, { error: 'too many requests — wait a minute' })
      }
      try {
        const hours = clamp(url.searchParams.get('hours'), 1, 720, 48)
        const limit = Math.floor(clamp(url.searchParams.get('limit'), 1, 500, 200))
        const since = new Date(Date.now() - hours * 3600_000).toISOString()
        const rows = db.all(
          `SELECT camera_key, camera_source, lat, lng, obs_time, haze_index,
                  calibrated, corridor_tail, contrast, edge_density,
                  dark_channel, transmission, edge_decay, saturation, warm_bias,
                  mean_luma, tint_hint, pm25, pm25_station, pm25_km,
                  haze_status, contrast_loss, baseline_samples, has_preview
           FROM cctv_haze_frames
           WHERE obs_time >= ? AND haze_status IS NOT NULL
           ORDER BY obs_time DESC LIMIT ?`, since, limit)
        const scored = rows.filter((r) => r.haze_index !== null)
        // Stream health lives in the KV key cctv_health_v1, not in a table —
        // there is no cctv_haze_health table and asking for one throws. The
        // first version of this endpoint wrapped a `db.all(...)` in
        // `.catch(() => [])`, which cannot help: db.all throws synchronously
        // on a missing table, so the catch never saw it and the whole route
        // 500'd. Read it through the store's own API, like every other CCTV
        // route does.
        hydrateCctvHealth(db) // a fresh process has an empty in-memory map
        const byStatus = {}
        for (const [, v] of getCctvHealth()) {
          const st = v?.status ?? 'unknown'
          byStatus[st] = (byStatus[st] ?? 0) + 1
        }
        const live = Object.entries(byStatus).map(([stream_status, n]) => ({ stream_status, n }))

        // ── coverage: which cameras vision can actually reach, and why not ──
        // The single most important block in this response. Without it a
        // reader sees "42 samples" against a map of 1,369 cameras and has no
        // way to know that 572 of them serve a blank white frame and 208 are
        // WebRTC-only. `classes[]` carries a bilingual reason per class.
        hydrateCctvHealth(db)
        const cctvCat = await composeAllCctv({ useCache: true, skipHealth: false })
        // A camera counts as "proven" if this process has stored a frame from
        // it at all — the table is the evidence, not an in-memory guess.
        const provenSince = new Set(db.all(
          `SELECT DISTINCT camera_key FROM cctv_haze_frames
            WHERE obs_time >= ? AND haze_status IS NOT NULL`,
          new Date(Date.now() - 90*60_000).toISOString()).map((r) => r.camera_key))
        const coverage = coverageReport(cctvCat.cameras, { grabbedKeys: provenSince })

        json(res, 200, {
          generated_at: new Date().toISOString(),
          hours,
          method: 'per-camera-daylight-v1',
          score_basis: 'contrast_loss_percent',
          samples: rows.length,
          scored: scored.length,
          withheld: rows.length - scored.length,
          // WHY NOT A `tint` BLOCK (2026-10-15 audit). This used to publish
          // `tint: {smoke_like, fog_like}` counted from `tint_hint`. Commit
          // 18444ed replaced the write with a literal `null` when it moved the
          // verdict to a per-camera baseline, so both counts have been
          // structurally zero ever since — while still being published as
          // though they were measured. public/js/cctvEntry.js turned that zero
          // into the sentence "N scored · none smoky" on the dashboard's
          // camera button: a confident claim that no camera showed smoke,
          // resting on a measurement the pipeline had retired. An always-zero
          // field is worse than an absent one, because absent is honest.
          // `possible_haze` is counted from the same rows as `scored` above,
          // so the two numbers in one sentence describe the same window.
          possible_haze: rows.filter((r) => r.haze_status === 'possible-haze').length,
          // Stated so a reader knows the appearance split is not available at
          // all, rather than inferring it from a missing field.
          appearance_split: null,
          // The honest headline, not a number anyone can quote as a reading.
          calibrated: false,
          latest_cycle: safeMeta(db.kvGet('cctv_vision_cycle')),
          note_th: 'เทียบความต่างของภาพช่วงกลางวันกับภาพอ้างอิงของกล้องเดียวกัน ไม่ใช่ค่าฝุ่น PM2.5 หมอก ฝน หรือเลนส์สกปรกอาจให้ผลคล้ายกัน ไม่ประเมินภาพมืด ภาพว่าง ภาพค้าง หรือมุมกล้องที่เปลี่ยน และต้องมีภาพอ้างอิงอย่างน้อย 3 ภาพ',
          note_en: 'Per-camera daylight contrast change, not a PM2.5 estimate. Possible haze can also be fog, rain, or a dirty lens. Low-light, blank, frozen, and changed views are withheld; at least three comparable daylight samples are needed.',
          stream_status: live,
          coverage,
          samples_rows: rows,
        })
      } catch (e) {
        log('warn', 'haze-vision failed', { error: String(e) })
        json(res, 500, { error: 'haze vision unavailable' })
      }
    },

    // ── Airport visibility (METAR) — an optical, half-hourly dust signal ──
    // The read side of server/sources/metarVisibility.js.
    //
    // The design decision worth stating in the response itself: a visibility
    // drop is NOT reported as a haze measurement. The METAR names the cause —
    // rain, fog, mist, smoke, blowing sand, dust storm — and only the aerosol
    // causes populate `aerosol_vis_km`. Everything else leaves it null, so a
    // client cannot render "5 km, therefore dusty" when the 5 km was rain.
    // `aerosol_attributed` is exposed per station for the same reason.
    'GET /api/visibility': async (req, res, url) => {
      if (!allow(req, { key: 'visibility', limit: 60, windowMs: 60_000 })) {
        return json(res, 429, { error: 'too many requests — wait a minute' })
      }
      try {
        // Latest reading per station per metric, in one pass. The readings
        // table's UNIQUE(source, station_key, metric, obs_time) index is
        // exactly this shape, so this is a backward index scan.
        const rows = db.all(
          `SELECT r.station_key, r.metric, r.value, r.obs_time, r.fetched_at,
                  s.name_th, s.name_en, s.lat, s.lng, s.meta_json
           FROM readings r
           JOIN stations s
             ON s.source = r.source AND s.station_key = r.station_key
           WHERE r.source = 'metar'
             AND r.obs_time = (
               SELECT max(r2.obs_time) FROM readings r2
               WHERE r2.source = r.source AND r2.station_key = r.station_key
                 AND r2.metric = r.metric)
           ORDER BY r.station_key, r.metric`)

        const byStation = new Map()
        for (const r of rows) {
          if (!byStation.has(r.station_key)) {
            const meta = safeMeta(r.meta_json)
            byStation.set(r.station_key, {
              icao: r.station_key,
              name_th: r.name_th,
              name_en: r.name_en,
              lat: r.lat, lng: r.lng,
              vis_km: null,
              beta_km1: null,
              at_ceiling: false,
              // null means "not attributed to an aerosol cause" — withheld,
              // never 0.
              aerosol_vis_km: null,
              cause: meta?.cause ?? 'unknown',
              wx: meta?.wx ?? null,
              obs_time: r.obs_time,
            })
          }
          const s = byStation.get(r.station_key)
          if (r.metric === 'vis_km') { s.vis_km = r.value; s.obs_time = r.obs_time }
          if (r.metric === 'beta_km1') s.beta_km1 = r.value
          if (r.metric === 'aerosol_vis_km') s.aerosol_vis_km = r.value
        }

        const stations = [...byStation.values()].sort((a, b) => a.vis_km - b.vis_km)
        const reduced = stations.filter((s) => s.vis_km !== null && s.vis_km < 9.999)
        const aerosol = stations.filter((s) => s.aerosol_vis_km !== null)
        json(res, 200, {
          generated_at: new Date().toISOString(),
          count: stations.length,
          reduced_visibility: reduced.length,
          aerosol_attributed: aerosol.length,
          // The most reduced station is the one a citizen wants first.
          lowest: stations[0] ?? null,
          note_th: 'ระยะมองลดลงไม่เท่ากับมีฝุ่นเสมอไป — ฝน หมอก และควันลดทัศนวิสัยได้เหมือนกัน ระบบจะระบุสาเหตุให้ทุกครั้ง และจะไม่บันทึกค่าฝุ่นถ้าไม่พบสาเหตุที่เป็นฝุ่นจริง',
          note_en: 'Reduced visibility is not the same as dust — rain, fog and smoke do the same thing. The cause is reported for every station, and no aerosol figure is recorded unless the METAR itself names an aerosol cause.',
          method_th: 'β = 3.912 / ระยะมอง(กม.) ตามทฤษฎี Koschmieder (1924) — เป็นการวัดการลดทอดแสงโดยตรง',
          method_en: 'β = 3.912 / visibility_km, after Koschmieder (1924) — a direct measurement of light extinction',
          stations,
        })
      } catch (e) {
        log('warn', 'visibility failed', { error: String(e) })
        json(res, 500, { error: 'visibility data unavailable' })
      }
    },

    // ── LINE Notify opt-in ────────────────────────────────────────────
    // Citizen flow: paste a LINE Notify token (issued at
    // https://notify-bot.line.me after adding the bot as a friend).
    // Server validates by sending a tiny test push; if LINE accepts it,
    // the sub is saved. Otherwise the user sees the LINE error and can
    // retry with a corrected token. The actual alert pushes happen via
    // the line-push cron — not on this request — so the citizen's
    // subscription flow is decoupled from the alert fan-out.
    'POST /api/line/subscribe': async (req, res) => {
      const body = await readBody(req).catch(() => ({}))
      let parsed
      try { parsed = JSON.parse(body) } catch { return json(res, 400, { error: 'invalid JSON' }) }
      const { token, province_th, province_en, province_code, lang, lat, lng } = parsed
      if (!token || typeof token !== 'string' || token.length < 8) {
        return json(res, 400, { error: 'token required' })
      }
      if (!province_th) {
        return json(res, 400, { error: 'province_th required' })
      }
      // The per-token push module is optional on this deployment. Load it
      // first so a missing module is an honest 503, not a 500 that leaks
      // the resolver's filesystem path to the client.
      let push
      try { push = await import('./linePush.js') } catch {
        return json(res, 503, LINE_PUSH_UNAVAILABLE)
      }
      // Validate the token: try a test message. If LINE rejects, the
      // user sees a clear (but detail-free) error; the detail goes to the
      // server log only.
      try {
        await push.sendLineNotify(token, `✅ AirDash เชื่อมต่อสำเร็จ · connected to ${province_th}. จะส่งแจ้งเตือนเมื่อระดับฝุ่นถึงขั้น PROTECT NOW ขึ้นไป.`)
      } catch (err) {
        log('warn', 'LINE token validation failed', { error: String(err?.message ?? err) })
        return json(res, 400, { error: 'LINE rejected token' })
      }
      // Idempotent: if the same token is re-subscribed, update the row.
      try {
        const now = new Date().toISOString()
        const existing = db.get('SELECT id FROM line_subs WHERE token = ?', token)
        const latN = Number.isFinite(Number(lat)) ? Number(lat) : null
        const lngN = Number.isFinite(Number(lng)) ? Number(lng) : null
        if (existing) {
          db.run(`UPDATE line_subs SET province_th = ?, province_en = ?, province_code = ?,
                  lat = ?, lng = ?, lang = ?, fail_count = 0, updated_at = ?
                  WHERE id = ?`,
            province_th, province_en ?? null, province_code ?? null,
            latN, lngN, lang ?? 'th', now, existing.id)
          return json(res, 200, { ok: true, updated: true })
        }
        db.run(`INSERT INTO line_subs
                  (token, province_th, province_en, province_code, lat, lng, lang, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          token, province_th, province_en ?? null, province_code ?? null,
          latN, lngN, lang ?? 'th', now, now)
        json(res, 200, { ok: true, created: true })
      } catch (err) {
        log('warn', 'line_subs store failed', { error: String(err?.message ?? err) })
        return json(res, 503, LINE_PUSH_UNAVAILABLE)
      }
    },

    // Unsubscribe — used when a user clicks the cancel link in a push or
    // toggles the citizen panel switch off. Idempotent.
    'POST /api/line/unsubscribe': async (req, res) => {
      const body = await readBody(req).catch(() => ({}))
      let parsed
      try { parsed = JSON.parse(body) } catch { return json(res, 400, { error: 'invalid JSON' }) }
      const { token } = parsed
      if (!token) return json(res, 400, { error: 'token required' })
      try {
        const r = db.run('DELETE FROM line_subs WHERE token = ?', token)
        json(res, 200, { ok: true, deleted: r.changes })
      } catch {
        return json(res, 503, LINE_PUSH_UNAVAILABLE)
      }
    },

    // Diagnostic — count of active subs, last push time. Operator-facing.
    // LINE Notify went EOL on 2025-03-31: the flat legacy fields describe
    // the Notify per-token path ONLY and are kept for back-compat; the
    // segregated blocks tell the truth per channel — Notify (defunct)
    // vs OA broadcast (live, kv 'line_last_push').
    'GET /api/line/stats': (req, res) => {
      try {
        const total = db.get('SELECT COUNT(*) AS n FROM line_subs').n
        const last = db.kvGet('line_push_last_at')
        json(res, 200, {
          total_subs: total, last_push_at: last, // legacy: Notify path only
          notify: {
            channel_status: 'eol_2025-03-31',
            total_subs: total,
            last_push_at: last,
          },
          oa_broadcast: {
            channel_status: 'active',
            last_push_at: db.kvGet('line_last_push'),
          },
        })
      } catch {
        return json(res, 503, LINE_PUSH_UNAVAILABLE)
      }
    },

    // Cron-callable tick — push to anyone whose province is in
    // elevated/high. Admin-gated: an open tick would let anyone trigger
    // the push fan-out at will.
    'POST /api/line/tick': async (req, res) => {
      if (!faq.isAdmin(req)) return json(res, 401, { error: 'admin token required' })
      let push
      try { push = await import('./linePush.js') } catch {
        return json(res, 503, LINE_PUSH_UNAVAILABLE)
      }
      try {
        const r = await push.tickLinePush(db)
        if (r.pushed > 0) db.kvSet('line_push_last_at', new Date().toISOString())
        json(res, 200, r)
      } catch (err) {
        log('warn', 'line-push tick failed', { error: String(err?.message ?? err) })
        return json(res, 503, LINE_PUSH_UNAVAILABLE)
      }
    },

    // Sample push message for the UI preview — rendered in the citizen
    // panel so the user knows exactly what kind of message they'll get.
    'GET /api/line/preview': async (req, res, url) => {
      const band = url.searchParams.get('band') || 'elevated'
      const province_th = url.searchParams.get('province_th') || 'ตราด'
      const province_en = url.searchParams.get('province_en') || 'Trat'
      const score = Number(url.searchParams.get('score')) || 76
      const lang = url.searchParams.get('lang') || 'th'
      let push
      try { push = await import('./linePush.js') } catch {
        return json(res, 503, LINE_PUSH_UNAVAILABLE)
      }
      json(res, 200, { message: push.buildMessage(province_th, province_en, band, score, lang) })
    },

    // ── LINE inbound webhook ─────────────────────────────────────────
    // LINE POSTs every follower event (follow, unfollow, message, location,
    // image) here. We process image / location / text events as citizen haze
    // reports (held pending for operator moderation). Signature is verified
    // inside lineWebhook.js against the same line_channel_secret stored for
    // the OA push. The endpoint URL must be registered with LINE via
    //   PUT /v2/bot/channel/webhook/endpoint  →  https://api-air.nonarkara.org/api/line/webhook
    // LINE has a 1s timeout, so the handler does only the cheapest work
    // inline and fire-and-forgets the rest via queueMicrotask.
    'POST /api/line/webhook': async (req, res) => {
      let raw
      try { raw = await readBody(req, 1024 * 1024) } catch { return json(res, 413, { error: 'body too large' }) }
      const sig = req.headers['x-line-signature']
      let mod
      try { mod = await import('./lineWebhook.js') } catch { return json(res, 503, { error: 'webhook not available' }) }
      try {
        const out = await mod.processLineWebhook(db, raw, sig)
        // Always return 200 unless the HMAC explicitly failed — LINE
        // retries on non-2xx, and a 401 just means more load for the same
        // discarded body.
        if (out?.status === 401) return json(res, 401, { error: 'signature mismatch' })
        if (out?.status === 503) return json(res, 503, { error: 'line channel secret not configured' })
        json(res, 200, { ok: true, processed: out?.processed ?? 0 })
      } catch (err) {
        log('warn', 'webhook handler failed', { error: String(err?.message ?? err) })
        json(res, 200, { ok: true }) // still 200 — see note above
      }
    },

    // ── LINE admin: configure channel id + secret ────────────────────
    // Operator stores the LINE Messaging API channel id + secret here.
    // The server mints a 30-day channel access token via OAuth
    // client_credentials and auto-refreshes it 5 days before expiry.
    // The secret is NEVER returned by the GET handler — only a masked
    // suffix for the operator to confirm which credential is loaded.
    'GET /api/admin/line-config': (req, res) => {
      if (!faq.isAdmin(req)) return json(res, 401, { error: 'admin token required' })
      const id = db.kvGet('line_channel_id') ?? ''
      const secret = db.kvGet('line_channel_secret') ?? ''
      const token = db.kvGet('line_channel_token') ?? ''
      const masked = (s) => s ? `${s.slice(0, 3)}…${s.slice(-3)}` : ''
      json(res, 200, {
        channel_id: id,
        channel_secret_masked: masked(secret),
        has_token: Boolean(token),
        token_minted_at: db.kvGet('line_token_minted_at'),
        last_push: db.kvGet('line_last_push'),
      })
    },

    'POST /api/admin/line-config': async (req, res) => {
      if (!faq.isAdmin(req)) return json(res, 401, { error: 'admin token required' })
      let body
      try { body = JSON.parse(await readBody(req)) } catch { return json(res, 400, { error: 'invalid JSON' }) }
      const { channel_id, channel_secret, channel_token } = body
      if (channel_id) db.kvSet('line_channel_id', String(channel_id).trim())
      if (channel_secret) db.kvSet('line_channel_secret', String(channel_secret).trim())
      // Optional direct token override (legacy 30-day fixed tokens).
      if (channel_token) {
        db.kvSet('line_channel_token', String(channel_token).trim())
        db.kvSet('line_token_minted_at', String(Date.now()))
      }
      // Try to mint immediately so the operator sees the result right away.
      let mintResult = null
      if (line?.mintToken) {
        const t = await line.mintToken().catch(() => null)
        mintResult = { ok: Boolean(t) }
      }
      json(res, 200, { ok: true, minted: mintResult })
    },

    'GET /api/admin/line-status': (req, res) => {
      if (!faq.isAdmin(req)) return json(res, 401, { error: 'admin token required' })
      const status = line?.status ? line.status() : { has_token: Boolean(db.kvGet('line_channel_token')) }
      // Sub counts for the admin dashboard
      let subCounts = { total: 0, active: 0 }
      try {
        subCounts.total = db.get('SELECT COUNT(*) AS n FROM line_subs').n
        subCounts.active = db.get('SELECT COUNT(*) AS n FROM line_subs WHERE active = 1').n
      } catch {}
      json(res, 200, { ...status, subs: subCounts })
    },

    // Telegram broadcaster status — separate from the per-subscriber
    // push so the admin can see "the queue has 4 alerts waiting" and
    // "we last broadcast 12 min ago" without confusing it with the
    // per-(chat,province) throttled push.
    'GET /api/admin/telegram-broadcast-status': (req, res) => {
      if (!faq.isAdmin(req)) return json(res, 401, { error: 'admin token required' })
      const status = telegramBroadcaster?.status ? telegramBroadcaster.status() : { has_token: Boolean(db.kvGet('telegram_bot_token')) }
      json(res, 200, status)
    },

    // Force-flush the broadcast queue. Admin-gated — useful for
    // testing the new formatter with a real chat (or a real LINE OA)
    // without waiting 30 min for the throttle to elapse. Accepts an
    // optional JSON body with { alerts: [...] } to inject synthetic
    // alerts; otherwise uses whatever's already in the queue.
    'POST /api/admin/telegram-broadcast-flush': async (req, res) => {
      if (!faq.isAdmin(req)) return json(res, 401, { error: 'admin token required' })
      // The broadcaster's queue is a private closure; we can't reach
      // it from here. Best we can do is inject synthetic alerts via
      // notifyAlert (which queues them), then wait the minimum 5s
      // throttle for the broadcast to fire. For testing the formatter
      // output, use /api/admin/line-broadcast-preview instead.
      let body
      try { body = JSON.parse(await readBody(req)) } catch { body = {} }
      const synthetic = Array.isArray(body.alerts) ? body.alerts : []
      const injected = []
      for (const a of synthetic) {
        if (a && typeof a === 'object' && a.severity) {
          telegramBroadcaster?.notifyAlert?.(a)
          injected.push(a)
        }
      }
      // Wait the min throttle so the queued alerts actually fire.
      await new Promise((r) => setTimeout(r, 5500))
      json(res, 200, { ok: true, injected: injected.length, broadcaster: telegramBroadcaster?.status?.() ?? null })
    },

    // Render the bilingual broadcast text from a list of structured
    // alerts — same formatter the broadcaster uses. Admin preview so
    // an operator can see "this is what users will receive" without
    // actually pushing.
    'POST /api/admin/broadcast-preview': async (req, res) => {
      if (!faq.isAdmin(req)) return json(res, 401, { error: 'admin token required' })
      let body
      try { body = JSON.parse(await readBody(req)) } catch { return json(res, 400, { error: 'invalid JSON' }) }
      const alerts = Array.isArray(body?.alerts) ? body.alerts : []
      if (!alerts.length) return json(res, 400, { error: 'alerts[] required' })
      const tg = telegramBroadcaster?.buildBroadcast
        ? telegramBroadcaster.buildBroadcast(alerts)
        : null
      const ln = line?.buildBroadcast ? line.buildBroadcast(alerts) : null
      json(res, 200, {
        telegram: tg,
        line: ln,
        // Pre-baked version ready to paste into either bot for testing
        telegram_th_html: tg?.th,
        line_th: ln?.th,
        line_en: ln?.en,
      })
    },

    // ── Citizen reports moderation (admin) ──────────────────────────
    // Lists pending reports for the operator to approve or reject.
    'GET /api/admin/line-reports': async (req, res, url) => {
      if (!faq.isAdmin(req)) return json(res, 401, { error: 'admin token required' })
      let mod
      try { mod = await import('./lineWebhook.js') } catch { return json(res, 503, { error: 'webhook not available' }) }
      const status = url.searchParams.get('status') || 'pending'
      const limit = Math.floor(clamp(url.searchParams.get('limit'), 1, 200, 50))
      const offset = clamp(url.searchParams.get('offset'), 0, 10_000, 0)
      const reports = mod.listReports(db, { status, limit, offset })
      // Re-write image_path to a public /api/reports/image/<id> URL so the
      // admin UI doesn't need filesystem access.
      json(res, 200, {
        reports: reports.map((r) => ({
          ...r,
          image_url: r.image_path ? `/api/admin/line-reports/image/${r.id}` : null,
        })),
        limit, offset,
      })
    },

    // Streams the image file for one report. Gated to admin — images
    // contain whatever citizens pointed their phone at.
    'GET /api/admin/line-reports/image/:id': async (req, res, url) => {
      if (!faq.isAdmin(req)) return json(res, 401, { error: 'admin token required' })
      const id = Number(url.searchParams.get(':id'))
      if (!Number.isFinite(id)) return json(res, 400, { error: 'invalid id' })
      const row = db.get(`SELECT image_path FROM line_reports WHERE id = ?`, id)
      if (!row?.image_path) return json(res, 404, { error: 'no image' })
      sendFile(res, row.image_path, { contentType: 'image/jpeg', cacheControl: 'private, max-age=60' })
    },

    'POST /api/admin/line-reports/:id/decide': async (req, res, url) => {
      if (!faq.isAdmin(req)) return json(res, 401, { error: 'admin token required' })
      const id = Number(url.searchParams.get(':id'))
      if (!Number.isFinite(id)) return json(res, 400, { error: 'invalid id' })
      let body
      try { body = JSON.parse(await readBody(req)) } catch { return json(res, 400, { error: 'invalid JSON' }) }
      let mod
      try { mod = await import('./lineWebhook.js') } catch { return json(res, 503, { error: 'webhook not available' }) }
      try {
        const out = mod.decideReport(db, id, { status: body?.status, note: body?.note })
        json(res, 200, { ok: true, report: out })
      } catch (err) {
        json(res, 400, { error: String(err?.message ?? err) })
      }
    },

    // Public read of approved reports — a citizen who's curious which
    // neighborhoods other users have flagged today. No PII; user_hash is
    // stripped at the SQL layer.
    'GET /api/reports': (req, res, url) => {
      const limit = Math.floor(clamp(url.searchParams.get('limit'), 1, 50, 20))
      const since = url.searchParams.get('since') // ISO timestamp filter
      let rows
      try {
        if (since) {
          rows = db.all(
            `SELECT id, kind, message, lat, lng, province_code, province_th, province_en, created_at
             FROM line_reports WHERE status = 'approved' AND created_at > ?
             ORDER BY id DESC LIMIT ?`, since, limit)
        } else {
          rows = db.all(
            `SELECT id, kind, message, lat, lng, province_code, province_th, province_en, created_at
             FROM line_reports WHERE status = 'approved'
             ORDER BY id DESC LIMIT ?`, limit)
        }
      } catch { rows = [] }
      json(res, 200, { reports: rows, count: rows.length })
    },

    // ── Telegram push (per-chat) ─────────────────────────────────────
    // Second push channel because LINE's free tier caps at 300
    // messages/month. Telegram Bot API is free and effectively
    // unlimited for 1-to-1 messages. Citizens link their Telegram
    // chat by tapping t.me/AirDash_bot?start=<code> — the webhook
    // (POST /api/telegram/webhook) catches the /start and stores
    // chat_id + code; the citizen then picks province + language
    // here and the binding is finalised.
    //
    // 503 fallback: the module is optional on this deployment
    // (the bot token may not be set yet). A missing module answers
    // 503 with an honest note rather than 500ing.

    // Generate a 6-char binding code for the citizen panel's
    // "Connect on Telegram" button. The user then taps the link,
    // the bot catches /start <code>, and the chat becomes bindable
    // from /api/telegram/bind (called when the citizen picks
    // province + language).
    'GET /api/telegram/binding-code': async (req, res) => {
      let push
      try { push = await import('./telegramPush.js') } catch { return json(res, 503, TELEGRAM_PUSH_UNAVAILABLE) }
      if (!db.kvGet('telegram_bot_token')) return json(res, 503, TELEGRAM_PUSH_UNAVAILABLE)
      const code = push.generateBindingCode(db)
      json(res, 200, { code, bot: 'AirDash_bot', deeplink: `https://t.me/AirDash_bot?start=${code}` })
    },

    // Bind a chat_id to a province + language. Called by the
    // citizen panel after the user has /start <code>'d the bot.
    // Idempotent: re-binding the same chat just updates the row.
    'POST /api/telegram/bind': async (req, res) => {
      const body = await readBody(req).catch(() => ({}))
      let parsed
      try { parsed = JSON.parse(body) } catch { return json(res, 400, { error: 'invalid JSON' }) }
      const { chat_id, code, province_th, province_en, province_code, lang } = parsed
      if (!Number.isFinite(Number(chat_id))) return json(res, 400, { error: 'chat_id required (integer)' })
      if (!code) return json(res, 400, { error: 'binding code required' })
      if (!province_th) return json(res, 400, { error: 'province_th required' })
      // Brute-force guard: the code space is 32^6 (~1B), but the global
      // 300/min limiter alone would still allow sustained guessing against
      // a known chat_id. Bind attempts get their own tight budget.
      if (!allow(req, { key: 'tg-bind', limit: 12, windowMs: 60_000 })) {
        return json(res, 429, { error: 'too many binding attempts — wait a minute' })
      }
      let push
      try { push = await import('./telegramPush.js') } catch { return json(res, 503, TELEGRAM_PUSH_UNAVAILABLE) }
      try {
        const out = push.bindChat(db, {
          chatId: Number(chat_id), code,
          province_th, province_en, province_code, lang,
        })
        json(res, 200, out)
      } catch (err) {
        log('warn', 'telegram bind failed', { error: String(err?.message ?? err) })
        json(res, 400, { error: String(err?.message ?? err) })
      }
    },

    // Sample push message for the UI preview — the citizen panel
    // shows "this is what you'll get" so the user knows the format
    // before tapping the bot link.
    'GET /api/telegram/preview': (req, res, url) => {
      const band = url.searchParams.get('band') || 'elevated'
      const province_th = url.searchParams.get('province_th') || 'เชียงใหม่'
      const province_en = url.searchParams.get('province_en') || 'Chiang Mai'
      const score = Number(url.searchParams.get('score')) || 76
      const lang = url.searchParams.get('lang') || 'th'
      // Read the buildMessage export — we need a tiny shim because
      // dynamic import() is async but the handler is sync. The push
      // module exports buildMessage as a pure function; we can call
      // it without a live bot token.
      import('./telegramPush.js').then(({ buildMessage }) => {
        json(res, 200, { message: buildMessage(province_th, province_en, band, score, lang) })
      }).catch(() => json(res, 503, TELEGRAM_PUSH_UNAVAILABLE))
    },

    // Diagnostic — count of active subs, last push time. Operator-facing.
    'GET /api/telegram/stats': (req, res) => {
      try {
        const total = db.get('SELECT COUNT(*) AS n FROM telegram_subs').n
        const active = db.get('SELECT COUNT(*) AS n FROM telegram_subs WHERE active = 1').n
        const last = db.kvGet('telegram_push_last_at')
        json(res, 200, { total_subs: total, active_subs: active, last_push_at: last })
      } catch { return json(res, 503, TELEGRAM_PUSH_UNAVAILABLE) }
    },

    // Code-status poll: the citizen panel asks "has my binding code
    // been claimed by a chat yet?" every 3s after the user taps the
    // deeplink. Once the bot catches /start <code>, the chat_id is
    // here and the client switches to the province picker.
    'GET /api/telegram/code-status': (req, res, url) => {
      try {
        const code = url.searchParams.get('code')?.toUpperCase()
        if (!code) return json(res, 400, { error: 'code required' })
        // This maps a code → chat_id, so it must not be enumerable. The
        // dashboard polls it every 3 s for at most 3 min (~60 calls), so
        // 90/min is generous for the honest flow and far too slow to walk
        // a 32^6 code space.
        if (!allow(req, { key: 'tg-code-status', limit: 90, windowMs: 60_000 })) {
          return json(res, 429, { error: 'rate limit exceeded' })
        }
        const row = db.get(
          `SELECT chat_id, province_th, lang FROM telegram_subs
           WHERE binding_code = ? LIMIT 1`, code)
        if (!row) return json(res, 200, { ready: false })
        json(res, 200, { ready: true, chat_id: row.chat_id, province_th: row.province_th, lang: row.lang })
      } catch { return json(res, 503, TELEGRAM_PUSH_UNAVAILABLE) }
    },

    // Webhook entry — Telegram POSTs every update here. We must
    // return 200 fast (Telegram gives up after ~30s and the update
    // is then redelivered). Heavy work (DB writes) is sync but
    // fast; Telegram sendMessage replies are fire-and-forget so
    // the 200 goes out before any reply send completes.
    'POST /api/telegram/webhook': async (req, res) => {
      let raw
      try { raw = await readBody(req, 1024 * 1024) } catch { return json(res, 413, { error: 'body too large' }) }
      let parsed
      try { parsed = JSON.parse(raw) } catch { return json(res, 400, { error: 'invalid JSON' }) }
      let mod
      try { mod = await import('./telegramWebhook.js') } catch { return json(res, 503, { error: 'webhook not available' }) }
      try {
        const out = await mod.processTelegramUpdate(db, parsed, req.headers['x-telegram-bot-api-secret-token'])
        // 401 = a forged body (secret mismatch) — tell the forger, not a 200.
        if (out?.status === 401) return json(res, 401, { error: 'secret mismatch' })
        // 503 = the secret is not provisioned yet — the operator must re-run
        // scripts/set-telegram-token.mjs. Telegram retries until then; that
        // is honest load, not a silent drop.
        if (out?.status === 503) return json(res, 503, { error: 'webhook secret not provisioned' })
        json(res, 200, { ok: true })
      } catch (err) {
        log('warn', 'telegram webhook handler failed', { error: String(err?.message ?? err) })
        json(res, 200, { ok: true })
      }
    },

    // Cron-callable tick — admin-gated to keep a misbehaving client
    // from triggering the fan-out at will. Same shape as the LINE
    // tick: returns {pushed, failed, scanned}.
    'POST /api/telegram/tick': async (req, res) => {
      if (!faq.isAdmin(req)) return json(res, 401, { error: 'admin token required' })
      let push
      try { push = await import('./telegramPush.js') } catch { return json(res, 503, TELEGRAM_PUSH_UNAVAILABLE) }
      try {
        const r = await push.tickTelegramPush(db)
        if (r.pushed > 0) db.kvSet('telegram_push_last_at', new Date().toISOString())
        json(res, 200, r)
      } catch (err) {
        log('warn', 'telegram-push tick failed', { error: String(err?.message ?? err) })
        return json(res, 503, TELEGRAM_PUSH_UNAVAILABLE)
      }
    },

    // ── Telegram admin: configure bot token ─────────────────────────
    // Operator pastes the BotFather token here. The server stores it
    // in the DB kv table, registers the webhook URL, and refreshes
    // the command list. The token is NEVER returned by the GET
    // handler — only a masked suffix.
    'GET /api/admin/telegram-config': (req, res) => {
      if (!faq.isAdmin(req)) return json(res, 401, { error: 'admin token required' })
      const token = db.kvGet('telegram_bot_token') ?? ''
      const masked = (s) => s ? `${s.slice(0, 4)}…${s.slice(-4)}` : ''
      const status = telegram?.status ? telegram.status() : { has_token: Boolean(token) }
      json(res, 200, {
        token_masked: masked(token),
        webhook_url: db.kvGet('telegram_webhook_url'),
        // The secret itself is NEVER returned — only whether it exists.
        // Missing = the webhook currently authenticates nobody: the route
        // rejects everything with 503 until this is provisioned.
        has_webhook_secret: Boolean(db.kvGet('telegram_webhook_secret')),
        ...status,
      })
    },

    'POST /api/admin/telegram-config': async (req, res) => {
      if (!faq.isAdmin(req)) return json(res, 401, { error: 'admin token required' })
      let body
      try { body = JSON.parse(await readBody(req)) } catch { return json(res, 400, { error: 'invalid JSON' }) }
      const { bot_token, webhook_url } = body
      if (bot_token) db.kvSet('telegram_bot_token', String(bot_token).trim())
      if (webhook_url) db.kvSet('telegram_webhook_url', String(webhook_url).trim())
      // Probe + register webhook + set commands.
      let probe = null
      if (telegram?.canPush) probe = await telegram.canPush()
      let webhook = null
      const whUrl = db.kvGet('telegram_webhook_url')
      if (whUrl && telegram?.registerWebhook) {
        try { webhook = await telegram.registerWebhook(whUrl) } catch (err) {
          webhook = { ok: false, error: String(err?.message ?? err) }
        }
      }
      json(res, 200, { ok: true, bot: probe, webhook })
    },

    // ── Weekly data exports ─────────────────────────────────────────
    // Every Sunday the server dumps the full SQLite DB into a .tar.gz
    // (one CSV per table + a meta.json + a sidecar risk snapshot). The
    // last 8 weeks are kept. Public — anyone with the link can download.
    //
    //   GET  /api/exports              → list of available weekly archives
    //   GET  /api/exports/latest       → the newest archive (302 to it)
    //   GET  /api/exports/<filename>   → stream the .tar.gz
    //   POST /api/exports/build        → trigger a build now (admin token)
    'GET /api/exports': (req, res) => {
      const all = listWeeklyExports()
      const state = getBuildState()
      // Public endpoint: expose scheduling status only. The raw build
      // error (fs/SQLite text with absolute paths) and result.file (the
      // server's filesystem path) stay behind POST /api/exports/build,
      // which requires the admin token — one failed weekly build used to
      // park them here for anyone, forever.
      json(res, 200, {
        count: all.length,
        exports: all,
        build: {
          running: Boolean(state.running),
          started_at: state.started_at ?? null,
          finished_at: state.finished_at ?? null,
          ok: !state.error && Boolean(state.result),
        },
      })
    },
    'GET /api/exports/latest': (req, res) => {
      const all = listWeeklyExports()
      if (!all.length) return json(res, 404, { error: 'no exports yet' })
      res.writeHead(302, { ...SECURITY_HEADERS, location: `/api/exports/${all[0].filename}` })
      res.end()
    },
    'GET /api/exports/:filename': (req, res, url) => {
      // A 46 MB archive with no budget of its own: 300 req/min of the
      // global limiter is ~14 GB/min of amplification from one IP.
      if (!allow(req, { key: 'export_download', limit: 6, windowMs: 60_000 })) {
        return json(res, 429, { error: 'too many archive downloads — try again in a minute' })
      }
      // The HTTP framework copies the matched :filename into the URL's
      // searchParams under the `:filename` key (see http.js), so we read
      // it from there rather than via a separate params argument.
      const filename = url.searchParams.get(':filename')
      const filePath = getExportPath(filename)
      if (!filePath) return json(res, 404, { error: 'export not found' })
      const sent = sendFile(res, filePath, {
        contentType: 'application/gzip',
        filename,
        cacheControl: 'public, max-age=3600',
      })
      if (!sent) return json(res, 500, { error: 'failed to send file' })
    },
    'POST /api/exports/build': (req, res) => {
      // Admin-gated. The weekly cron hits this same code path; the endpoint
      // exists so a human can force a build (after a schema change etc).
      // Building 4.6M readings rows takes ~45s, so the build runs in the
      // background and the HTTP response returns immediately with the
      // current build state. Poll /api/exports to see when it finishes.
      if (!faq.isAdmin(req)) return json(res, 401, { error: 'admin token required' })
      const r = startWeeklyBuild({ db, riskEngine, startedAt })
      json(res, 200, r)
    },
  }
}
