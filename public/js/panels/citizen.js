import { forecastValue } from '../forecastDate.js?v=2.4.143'
import { currentPmReading, displayPmReading, displayStationPmReading, pmReadingLabel } from '../pm25Reading.js?v=2.4.143'
import { readPreference, writePreference, removePreference } from '../preferences.js?v=2.4.143'
// Citizen-mode panel — what ordinary people need to see in 30 seconds.
// Surfaces the four questions that matter during a dust episode:
//   1. Am I safe right now?          → JMA verb at the top
//   2. What do I do?                  → per-band health advice (N95, windows,
//                                      purifier, sensitive groups)
//   3. What am I breathing?           → 3 nearest AQ stations with live PM2.5
//   4. How do I tell my family?       → share-status via LINE / SMS
//
// Citizen mode also pins the user's "My Province" — saved to localStorage
// so the dashboard defaults to the user's location on every visit. The
// "เปลี่ยนจังหวัด" button opens a searchable province picker.
//
// The panel now also embeds the life-saving additions from citizenLife.js
// (persona selector + persona-specific advice, action timeline, mask
// guide, symptom checker, time-of-day forecast, and migrant worker
// safety phrases). All of them are bilingual (TH + EN) and degrade
// gracefully when the science/forecast API hasn't loaded yet.
import { on, store, emit } from '../state.js?v=2.4.143'
import { tr, BAND, pm25Level } from '../i18n.js?v=2.4.143'
import { LEVEL_BAND } from '../headline.js?v=2.4.143'
import { el, fmtNum, ago } from '../fmt.js?v=2.4.143'
import { getJson } from '../cache.js?v=2.4.143'
import { flyToProvince } from '../map.js?v=2.4.143'
import { sharePlace, copyText, shareFeedback } from '../share.js?v=2.4.143'
import { reliefEtaLine, worseBeforeBetterChip } from './patterns-ui.js?v=2.4.143'
import {
  renderPersonaSection, renderActionTimeline, renderMaskGuide,
  renderSymptomChecker, renderMigrantPhrases, renderTimeOfDay,
  renderTomorrowOutlook, renderTellFamily, renderPetCare, renderNoiseTrends,
} from './citizenLife.js?v=2.4.143'
import { weatherStripHtml } from '../weatherStrip.js?v=2.4.143'
import { windBadgeHtml, windCaveatText } from '../wind.js?v=2.4.143'

const MY_PROVINCE_KEY = 'ad_my_province'

// Per-band health advice — the "what do I do" layer for ordinary people.
// One line per audience: everyone, then sensitive groups.
const HEALTH_ADVICE = {
  normal: [
    { th: 'อากาศดี ใช้ชีวิตกลางแจ้งได้ตามปกติ', en: 'Good air — outdoor life as usual' },
    { th: 'เปิดหน้าต่างระบายอากาศได้', en: 'Fine to open windows and ventilate' },
  ],
  watch: [
    { th: 'กลุ่มเสี่ยง (เด็ก ผู้สูงอายุ โรคปอด/หัวใจ หญิงตั้งครรภ์) ลดกิจกรรมกลางแจ้งหนัก ๆ', en: 'Sensitive groups (kids, elderly, lung/heart disease, pregnant) limit heavy outdoor exertion' },
    { th: 'เช็กค่าฝุ่นก่อนออกกำลังกายกลางแจ้ง', en: 'Check PM2.5 before outdoor exercise' },
  ],
  elevated: [
    { th: 'ลดกิจกรรมกลางแจ้ง — สวมหน้ากาก N95 เมื่อออกนอกบ้าน', en: 'Limit outdoor time — wear an N95 outside' },
    { th: 'ปิดหน้าต่าง เปิดเครื่องฟอกอากาศถ้ามี', en: 'Close windows, run an air purifier if you have one' },
    { th: 'กลุ่มเสี่ยงอยู่ในอาคารให้มากที่สุด', en: 'Sensitive groups stay indoors as much as possible' },
  ],
  high: [
    { th: 'งดกิจกรรมกลางแจ้งทั้งหมด — N95 ทุกครั้งที่ต้องออกนอกบ้าน', en: 'Avoid all outdoor activity — N95 whenever you must go out' },
    { th: 'ปิดบ้านให้มิดชิด เปิดเครื่องฟอกอากาศ', en: 'Seal the house, run the purifier' },
    { th: 'มีอาการแน่นหน้าอก/หอบ ให้พบแพทย์ หรือโทร 1669', en: 'Chest tightness or wheezing → see a doctor or call 1669' },
  ],
}

// All 77 provinces of Thailand (TH + EN) for the picker, populated from the
// first risk snapshot so lat/lng + band data come attached.
let PROVINCE_INDEX = []
// The picker shows the same quantity as the top bar: measured PM2.5, coloured
// by its Thai AQI level. The Watch score stays in the tooltip.
const pmShort = (p) => Number.isFinite(p.pm25) ? `${Math.round(p.pm25)}` : '–'
const pmBand = (p) => LEVEL_BAND[pm25Level(p.pm25)] ?? 'unknown'
const pmTitle = (p) => `${Number.isFinite(p.pm25) ? `PM2.5 ${Math.round(p.pm25)} µg/m³` : tr('ไม่มีค่า PM2.5', 'no PM2.5')} · ${tr('คะแนนเฝ้าระวัง', 'Watch score')} ${p.score ?? '–'}/100`

export function initCitizen() {
  const box = document.getElementById('citizen')
  if (!box) return
  // Province index gets populated on first snapshot
  on('snapshot', (s) => {
    // Rebuilt on every snapshot (it used to be built once, so the picker's
    // numbers froze at page load). pm25 is what the picker shows (2026-11-18).
    const fresh = (s?.risk?.provinces ?? []).map((p) => ({
      th: p.province_th, en: p.province_en, code: p.province_code,
      score: p.score, band: p.band, lat: p.lat, lng: p.lng, pm25: currentPmReading(p)?.value,
    }))
    if (fresh.length) PROVINCE_INDEX = fresh
    // URL ?city= deep link: someone shared a link to "your city's dashboard".
    // Pin that province on first snapshot arrival (not on init, because the
    // index isn't populated yet) so the citizen panel auto-loads with
    // JMA verb + nearest AQ stations + share without any clicks.
    const urlCity = new URLSearchParams(location.search).get('city')?.trim()
    if (urlCity && !readMyProvince() && PROVINCE_INDEX.length) {
      const match = matchProvinceFromQuery(urlCity)
      if (match) {
        setMyProvince(match)
        // Switch to the citizen tab so the card is visible immediately.
        try {
          const tab = document.getElementById('tab-citizen')
          tab?.click()
          // Also auto-fly the map to that province.
          if (match.lat != null && match.lng != null) {
            import('../map.js?v=2.4.143').then(({ flyToProvince }) => flyToProvince(match)).catch(() => {})
          }
        } catch {}
      }
    }
    paint(box)
  })
  on('lang', () => paint(box))
  on('evidence-age', () => paint(box))
  on('my-province-changed', () => paint(box))
  paint(box)

  // Geolocation default — if the user has no saved province AND the
  // browser grants geolocation, find the nearest province from the
  // snapshot and pin it. This is the "the dashboard just knows where I
  // am" experience: the citizen opens the page, sees their province's
  // JMA verb, and never had to click anything.
  if (!readMyProvince()) tryGeolocate()
}

// URL ?city= matching. Accepts the Thai name, English name, or province
// code. The province index is loaded from the risk snapshot so we have
// lat/lng + band data attached.
function matchProvinceFromQuery(q) {
  // Space-insensitive so the FOCUS-ID vocabulary ("chiangmai",
  // "khonkaen" — city-dashboard/focus deep links) resolves to the same
  // province as the spelled-out name ("Chiang Mai"). One shared ?city=
  // now lands SOMEWHERE sensible in every mode.
  const norm = (s) => (s ?? '').toString().trim().toLowerCase().replace(/\s+/g, '')
  const qn = norm(q)
  // Exact match (Thai or English, case/space-insensitive)
  let m = PROVINCE_INDEX.find((p) => norm(p.th) === qn || norm(p.en) === qn)
  if (m) return m
  // Code match (2-digit)
  m = PROVINCE_INDEX.find((p) => p.code === q || p.code === String(parseInt(q, 10)).padStart(2, '0'))
  if (m) return m
  // Substring fallback — "trat" inside "stratford" is unlikely but "หาดใหญ่" inside "สงขลา" might be
  m = PROVINCE_INDEX.find((p) => norm(p.th).includes(qn) || norm(p.en).includes(qn))
  return m ?? null
}

/** Try the browser's geolocation. On success: nearest province. On
 *  failure (denied, unavailable, timeout): no-op. We never pester the
 *  user with permission dialogs more than once per session. */
function tryGeolocate() {
  if (!('geolocation' in navigator)) return
  // Throttle so we don't re-prompt on every navigation
  if (sessionStorage.getItem('ad_geo_asked')) return
  sessionStorage.setItem('ad_geo_asked', '1')
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      const lat = pos.coords.latitude
      const lng = pos.coords.longitude
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return
      // Wait for the province index to populate (snapshot might still be loading)
      const tryPick = () => {
        if (!PROVINCE_INDEX.length) return setTimeout(tryPick, 500)
        const nearest = nearestProvince(lat, lng)
        if (nearest) setMyProvince(nearest)
      }
      tryPick()
    },
    () => { /* denied or failed — that's fine, citizen can still pick */ },
    { timeout: 8000, maximumAge: 60_000 },
  )
}

function nearestProvince(lat, lng) {
  if (!PROVINCE_INDEX.length) return null
  let best = null
  let bestD = Infinity
  for (const p of PROVINCE_INDEX) {
    if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng)) continue
    const d = (p.lat - lat) ** 2 + (p.lng - lng) ** 2
    if (d < bestD) { bestD = d; best = p }
  }
  return best
}

function paint(box) {
  const province = readMyProvince()
  const focusedSection = document.activeElement?.matches('summary') ? document.activeElement.parentElement?.dataset.citizenSection : null
  const expanded = new Set([...box.querySelectorAll('details[data-citizen-section][open]')].map(n => n.dataset.citizenSection))
  box.replaceChildren(...render(province))
  for (const node of box.querySelectorAll('details[data-citizen-section]')) {
    node.open = expanded.has(node.dataset.citizenSection)
    if (node.dataset.citizenSection === focusedSection) node.querySelector('summary')?.focus({ preventScroll: true })
  }
}

function readMyProvince() {
  try {
    const raw = readPreference(MY_PROVINCE_KEY)
    if (!raw) return null
    return JSON.parse(raw)
  } catch { return null }
}

export function setMyProvince(p) {
  if (!p) {
    removePreference(MY_PROVINCE_KEY)
  } else {
    writePreference(MY_PROVINCE_KEY, JSON.stringify(p))
  }
  // Use the internal pub/sub (state.js) so listeners registered via
  // `on('my-province-changed', ...)` actually fire. A window.CustomEvent
  // would be ignored — they're disconnected channels.
  emit('my-province-changed', p)
}

/** Current evidence first; reference tools expand in place without a second scroller. */
function render(province) {
  if (!province) return renderEmpty()
  return renderForProvince(province)
}

function renderEmpty() {
  const intro = el('div', { class: 'citizen-empty' },
    el('h3', {}, tr('เลือกจังหวัดของคุณ', 'Pick your province')),
    el('p', { class: 'citizen-empty-sub' },
      tr('เพื่อดูสถานีวัดฝุ่นใกล้บ้าน + ระดับเสี่ยงเฉพาะพื้นที่',
         'See AQ stations near you + local risk level')),
    renderQuickSelect(),
    renderPicker(),
    // On phones the header's #about-btn is hidden to save space. Surface
    // the link inside the citizen panel so the project info is still
    // reachable from the dashboard without scrolling the header.
    el('a', {
      class: 'phone-about-link',
      href: '#', onclick: (e) => {
        e.preventDefault()
        document.getElementById('about-btn')?.click()
      },
    }, el('span', { 'aria-hidden': 'true' }, 'ⓘ '), tr('เกี่ยวกับโครงการนี้', 'About this project')),
  )
  return [intro]
}

// Quick-select row for the empty state. Two affordances that close the
// "how do I start" gap for first-time users:
//   1. "Use my location" — geolocation picks the nearest province and
//      flies the map there. Permission is requested on click, not on
//      page load (the latter is intrusive).
//   2. "Popular cities" — five tap-targets the user almost certainly
//      recognises (กรุงเทพ, เชียงใหม่, etc.). One tap sets the
//      province and flies the map.
// Both hide themselves once a province is set (the empty state is gone).
function renderQuickSelect() {
  const POPULAR = [
    { th: 'กรุงเทพมหานคร', en: 'Bangkok' },
    { th: 'เชียงใหม่', en: 'Chiang Mai' },
    { th: 'เชียงราย', en: 'Chiang Rai' },
    { th: 'ขอนแก่น', en: 'Khon Kaen' },
    { th: 'สงขลา', en: 'Songkhla' },
  ]
  const wrap = el('div', { class: 'citizen-quick' })

  // 1. Geolocation button — primary action sized to its label and explanation
  const geoBtn = el('button', {
    class: 'citizen-geo-btn', type: 'button',
    onclick: useGeolocation,
  },
    el('span', { class: 'citizen-geo-ico', 'aria-hidden': 'true' }, '📍'),
    el('span', { class: 'citizen-geo-lbl' },
      tr('ใช้ตำแหน่งของฉัน', 'Use my location')),
    el('span', { class: 'citizen-geo-sub' },
      tr('หาจังหวัดที่ใกล้ที่สุดอัตโนมัติ', 'auto-find nearest province')),
  )
  wrap.append(geoBtn)

  // 2. Popular cities — secondary, row of compact chips
  const popHead = el('div', { class: 'citizen-quick-head' },
    tr('เมืองยอดนิยม', 'Popular'))
  const popRow = el('div', { class: 'citizen-quick-row' })
  for (const want of POPULAR) {
    const p = PROVINCE_INDEX.find((x) =>
      (x.th === want.th) || (x.en && x.en.toLowerCase() === want.en.toLowerCase()))
    if (!p) continue
    const band = p.band ?? 'normal'
    const score = p.score ?? 0
    popRow.append(el('button', {
      class: `citizen-quick-pill b-${pmBand(p)}`, type: 'button',
      title: pmTitle(p),
      onclick: () => {
        setMyProvince({ th: p.th, en: p.en, code: p.code, lat: p.lat, lng: p.lng, band, score })
        if (p.lat != null && p.lng != null) flyToProvince(p)
      },
    },
      el('span', { class: 'citizen-quick-pill-th' }, p.th),
      el('span', { class: 'citizen-quick-pill-num' }, pmShort(p)),
    ))
  }
  wrap.append(popHead, popRow)
  return wrap
}

// Geolocation handler. Three states the button cycles through:
//   idle  → "Use my location" (default)
//   busy  → "กำลังค้นหา…" (during getCurrentPosition + reverse lookup)
//   fail  → "ไม่สามารถระบุตำแหน่ง — เลือกจากรายการ" (denied / unavailable)
function useGeolocation(ev) {
  const btn = ev.currentTarget
  if (!('geolocation' in navigator)) {
    setGeoFail(btn, tr('เบราว์เซอร์ไม่รองรับ', 'browser unsupported'))
    return
  }
  setGeoBusy(btn)
  navigator.geolocation.getCurrentPosition(
    (pos) => onGeoOk(pos, btn),
    (err) => setGeoFail(btn, geoErrMsg(err)),
    { timeout: 10_000, maximumAge: 60_000 },
  )
}

function onGeoOk(pos, btn) {
  const { latitude: lat, longitude: lng } = pos.coords
  // Find nearest province from the static index. Haversine — accuracy
  // within ~5 km is plenty for picking a province.
  let best = null, bestD = Infinity
  for (const p of PROVINCE_INDEX) {
    if (p.lat == null || p.lng == null) continue
    const d = haversineKm(lat, lng, p.lat, p.lng)
    if (d < bestD) { bestD = d; best = p }
  }
  if (!best) { setGeoFail(btn, tr('ไม่พบจังหวัดใกล้เคียง', 'no province found')); return }
  const band = best.band ?? 'normal'
  const score = best.score ?? 0
  setMyProvince({ th: best.th, en: best.en, code: best.code, lat, lng, band, score })
  flyToProvince({ ...best, lat, lng })
}

function setGeoBusy(btn) {
  btn.classList.add('busy'); btn.disabled = true
  btn.querySelector('.citizen-geo-lbl').textContent = tr('กำลังค้นหา…', 'finding…')
  btn.querySelector('.citizen-geo-sub').textContent = tr('กรุณาอนุญาตการเข้าถึงตำแหน่ง', 'please allow location access')
}
function setGeoFail(btn, msg) {
  btn.classList.remove('busy'); btn.classList.add('fail'); btn.disabled = false
  btn.querySelector('.citizen-geo-lbl').textContent = msg
  btn.querySelector('.citizen-geo-sub').textContent = tr('แตะเพื่อลองอีกครั้ง', 'tap to retry')
}

function geoErrMsg(err) {
  if (err?.code === 1) return tr('ปฏิเสธการเข้าถึงตำแหน่ง', 'location denied')
  if (err?.code === 2) return tr('ไม่สามารถระบุตำแหน่ง', 'position unavailable')
  if (err?.code === 3) return tr('หมดเวลา', 'timed out')
  return tr('เกิดข้อผิดพลาด', 'failed')
}

function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371
  const dLat = (lat2 - lat1) * Math.PI / 180
  const dLng = (lng2 - lng1) * Math.PI / 180
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(a))
}

function renderForProvince(province) {
  const snap = store.snapshot
  const live = snap?.risk?.provinces?.find((p) =>
    (province.code && p.province_code === province.code) ||
    (province.th && p.province_th === province.th) ||
    (province.en && p.province_en === province.en)) ?? null
  const band = live?.band ?? province.band ?? 'normal'
  const score = live?.score ?? province.score ?? 0
  const verb = BAND[band] ?? BAND.normal
  const measurement = displayPmReading(live)
  const measurementLabel = pmReadingLabel(measurement)
  const expiredCard = !!live?.pm25_current && !measurement?.current

  const head = el('div', { class: 'citizen-head' },
    // The class is NOT `citizen-pin`: that name belongs to the 24×24 round
    // MAP MARKER in layers/citizen.js, and the two collided — the marker's
    // rule (later in the stylesheet) won, so this row collapsed into a 24px
    // circle and the province name spilled to x=-3, clipped by the edge of
    // a phone screen. A row and a marker are not the same widget.
    el('div', { class: 'citizen-place-row' },
      el('span', { class: 'citizen-place-icon', 'aria-hidden': 'true' }, '📍'),
      el('div', { class: 'citizen-place-text' },
        el('div', { class: 'citizen-province-th' }, tr(province.th, province.en)),
        el('div', { class: 'citizen-province-en' }, tr(province.en, province.th)),
      ),
      el('button', { class: 'citizen-change', type: 'button',
        title: tr('เปลี่ยนจังหวัด', 'change province'),
        onclick: () => showPicker() }, '✎'),
    ),
    el('div', { class: `citizen-band b-${band}` },
      el('div', { class: 'citizen-band-verb' }, measurement?.current ? tr(verb.th, verb.en) : tr('ตรวจค่าฝุ่นในพื้นที่', 'Check local PM2.5')),
      // The measured PM2.5 is the number a resident can check and act on, and
      // the same quantity the top bar shows; the Watch score moves to the
      // tooltip (2026-11-18 — the card said "7/100" with no PM2.5 at all).
      el('div', { class: 'citizen-band-score', title: pmTitle({ pm25: measurement?.value, score }) },
        measurement ? `PM2.5 ${fmtNum(measurement.value, 1)} µg/m³ · ${measurementLabel}` : measurementLabel),
    ),
  )

  // WHY this band — the server's own verdict (server/verdict.js via
  // risk.js card). This panel used to render only the band + score and
  // re-derive advice from a client table; the reasons, the action verb and
  // the "not an official advisory" disclaimer that ranking.js, header.js
  // and search.js all show were discarded here — on the one screen a
  // resident actually reads (audit 2026-09-16). Render exactly what the
  // server decided; nothing is re-derived.
  const card = expiredCard ? null : (live?.card ?? null)
  const why = card && (card.reasons?.length || card.action_th) ? el('div', { class: `citizen-why b-${band}` },
    el('div', { class: 'citizen-section-head' },
      el('span', { 'aria-hidden': 'true' }, '🤔 '),
      tr('ทำไมระดับนี้ · หลักฐาน', 'why this band · evidence')),
    ...(card.reasons ?? []).map((r) => el('div', { class: 'citizen-why-reason' }, `▸ ${tr(r.th, r.en)}`)),
    (card.action_th || card.action_en)
      ? el('div', { class: 'citizen-why-action' }, `▶ ${tr(card.action_th ?? '', card.action_en ?? '')}`)
      : null,
    card.disclaimer_th
      ? el('div', { class: 'citizen-why-disc' }, tr(card.disclaimer_th, card.disclaimer_en))
      : null,
  ) : null

  // WHEN does relief come — the province's washout relief timeline
  // ("ฝนช่วยล้างฝุ่นพรุ่งนี้ · washout rain tomorrow, 8mm @98%") plus the
  // honest "worse before better" warning when CAMS says so. Filled async;
  // the empty div costs nothing when there is nothing to say.
  // TMD 5-day weather for the province (via /api/weather/at) — the
  // pedestrian block a person plans a day on, next to the dust verdict.
  const weatherWrap = el('div', { class: 'citizen-weather' })
  if (live?.lat != null && live?.lng != null) {
    getJson(`/api/weather/at?lat=${live.lat}&lng=${live.lng}&province=${encodeURIComponent(live.province_code ?? '')}`, 300_000)
      .then((w) => { weatherWrap.innerHTML = weatherStripHtml(w?.weather, { compact: true }) })
      .catch(() => {})
  }

  // WIND — which way the air is moving over this province.
  //
  // This used to appear only as a clause inside the fire-upwind line, and the
  // snapshot fills that line only for provinces with something burning
  // upwind. So on a day with no fires the panel said nothing about the wind
  // at all — and "is the air coming in from the north or going out to sea"
  // is the first question of the dry season, fire or no fire. The bearing
  // exists for all 77 provinces.
  const windHtml = windBadgeHtml(live ?? {})
  const windBlock = windHtml ? (() => {
    const body = el('div', { class: 'citizen-wind-body' })
    body.innerHTML = windHtml
    return el('div', { class: 'citizen-wind' },
      el('div', { class: 'citizen-section-head' },
        tr('ลมพัดไปทางไหน', 'which way the wind blows')),
      body,
      el('div', { class: 'citizen-wind-note' }, windCaveatText()))
  })() : null

  // Upwind fire detections (server/smoke.js via snapshot.smoke).
  // Distance-weighted fire power is a screening signal. The wind direction
  // already appears above, so this block focuses on detections and their scope.
  const smk = snap?.smoke?.[live?.province_code ?? province.code] ?? null
  const smokeWrap = smk ? el('div', { class: `citizen-smoke smoke-${smk.level}` },
    el('div', { class: 'citizen-section-head' },
      el('span', { 'aria-hidden': 'true' }, '🔥 '),
      tr('จุดตรวจจับไฟเหนือลม', 'Upwind fire detections')),
    el('div', { class: 'citizen-smoke-line' }, tr(
      `${smk.fires} จุด · กำลังการแผ่รังสีถ่วงตามระยะทาง ${smk.mw} MW${smk.km != null ? ` · ใกล้สุด ${smk.km} กม.` : ''}`,
      `${smk.fires} detections · ${smk.mw} MW distance-weighted fire power${smk.km != null ? ` · nearest ${smk.km} km` : ''}`)),
    el('div', { class: 'citizen-smoke-note' }, tr(
      'สัญญาณสำหรับเฝ้าระวัง ตรวจค่าฝุ่นในพื้นที่ก่อนตัดสินใจ',
      'Use this as a watch signal. Check local PM2.5 before deciding what to do.')),
  ) : null

  const reliefWrap = el('div', { class: 'citizen-relief' })
  getJson('/api/washout', 60_000).then((w) => {
    const entry = (w?.provinces ?? []).find((x) =>
      (province.code && x.province_code === province.code) ||
      (province.th && x.province_th === province.th)) ?? null
    if (!entry) return
    const line = reliefEtaLine(entry, { alwaysShow: (entry.pm25 ?? 0) >= 25 })
    const worse = worseBeforeBetterChip(entry)
    const kids = [line, worse].filter(Boolean)
    if (kids.length) reliefWrap.replaceChildren(...kids)
  }).catch(() => {})

  // "What do I do" — health advice for the current band.
  // In elevated+ bands the generic advice is replaced with a concrete
  // 4-stage action timeline (5 min / 1 hour / today / this week). The
  // generic advice stays for the lower bands where it reads as a
  // reminder, not a crisis script.
  const useTimeline = band === 'elevated' || band === 'high' || band === 'watch'
  const adviceHead = el('div', { class: 'citizen-section-head' },
    el('span', { 'aria-hidden': 'true' }, '😷 '),
    tr('คำแนะนำสุขภาพวันนี้', 'health advice today'))
  const advice = el('div', { class: 'citizen-advice' },
    ...(HEALTH_ADVICE[band] ?? HEALTH_ADVICE.normal).map((a) =>
      el('div', { class: 'citizen-advice-row' }, `· ${tr(a.th, a.en)}`)))

  // Persona section — async-filled (it calls /api/science/personal).
  // The host wrapper lets the persona module re-render in place when
  // the user picks a different persona.
  const personaHost = el('div', { class: 'citizen-persona-host', id: 'citizen-persona-host' })
  // Expose province on window so the persona module can re-render
  // when snapshot/lang changes without a hard re-render of the
  // whole citizen panel.
  window.__myProvince = province
  // Fire the async render — non-blocking, the rest of the panel
  // paints immediately.
  renderPersonaSection(province, band).then((node) => personaHost.append(node)).catch(() => {})

  // Time-of-day forecast — async, same pattern.
  const todHost = el('div', { class: 'citizen-tod-host' })
  renderTimeOfDay(province).then((node) => { if (node) todHost.append(node) }).catch(() => {})

  // Tomorrow's outlook — async, same pattern. Hides itself when
  // tomorrow is no worse than today (don't nag the user with
  // "good news" they already know).
  const tomorrowHost = el('div', { class: 'citizen-tomorrow-host' })
  renderTomorrowOutlook(province).then((node) => { if (node) tomorrowHost.append(node) }).catch(() => {})

  // Mask guide + symptom checker + migrant phrases + pet care + tell family.
  const mask = renderMaskGuide()
  const symptom = renderSymptomChecker()
  const migrant = renderMigrantPhrases(band)
  const pet = renderPetCare(band)
  const tellFamily = renderTellFamily(province, band)
  // Noise trends — top 5 loudest PCD stations with 7-day mini bars.
  // Always visible (the WHO 53 dB safe zone is a useful baseline even
  // when the air is good — readers want to know their city is quiet
  // too, not just loud).
  const noise = renderNoiseTrends()

  // "What am I breathing" — three nearest AQ stations (loaded async below)
  const stationHead = el('div', { class: 'citizen-section-head' },
    el('span', { 'aria-hidden': 'true' }, '🌫 '),
    tr('สถานีวัดฝุ่นใกล้คุณ', 'AQ stations near you'))
  // Show a "looking up..." placeholder so the section never looks broken.
  const stationList = el('div', { class: 'citizen-shelter-list' },
    el('div', { class: 'citizen-loading' },
      el('span', { class: 'citizen-loading-dot' }),
      el('span', { class: 'citizen-loading-dot' }),
      el('span', { class: 'citizen-loading-dot' }),
      el('span', { class: 'citizen-loading-text' },
        tr('กำลังค้นหาสถานีวัดฝุ่นใกล้คุณ…', 'Looking up AQ stations near you…'))))
  // Current evidence and actions stay together; reference tools expand in place.
  const out = [
    head, why,
    useTimeline ? renderActionTimeline(band) : adviceHead,
    useTimeline ? null : advice,
    el('div', { class: 'citizen-transport' }, ...[windBlock, smokeWrap].filter(Boolean)),
    todHost, reliefWrap, tomorrowHost,
    citizenDisclosure('weather', tr('อากาศและพยากรณ์ 5 วัน', 'Weather & five-day forecast'), weatherWrap),
  ].filter(Boolean)
  const tools = [
    citizenDisclosure('personal', tr('คำแนะนำตามกลุ่มของคุณ', 'Advice for your group'), personaHost),
    stationHead, stationList,
    citizenDisclosure('protection', tr('หน้ากากและการป้องกัน', 'Masks & protection'), mask, ...(useTimeline ? [adviceHead, advice] : [])),
    symptom,
    citizenDisclosure('context', tr('สัตว์เลี้ยง เสียง และคำแนะนำหลายภาษา', 'Pets, noise & language guidance'), pet, noise, migrant),
  ].filter(Boolean)
  if (province.lat != null && province.lng != null) {
    getJson(`/api/stations/nearest?lat=${province.lat}&lng=${province.lng}&limit=3`, 60_000)
      .then((data) => {
        const rows = data?.stations ?? []
        if (!rows.length) {
          stationList.replaceChildren(el('div', { class: 'citizen-empty-sub' },
            tr('ไม่พบสถานีวัดฝุ่นใกล้จังหวัดนี้', 'no AQ stations found near this province')))
          return
        }
        stationList.replaceChildren(...rows.map(stationCard))
      })
      .catch(() => {})
  } else {
    stationList.replaceChildren(el('div', { class: 'citizen-empty-sub' },
      tr('กำลังโหลดพิกัดจังหวัด…', 'loading province coords…')))
  }

  // "How do I tell my family" — share via LINE / SMS / copy
  const shareHead = el('div', { class: 'citizen-section-head' },
    el('span', {}, tr('📤 แจ้งสถานะให้ครอบครัว', '📤 share your status')))
  const shareRow = el('div', { class: 'citizen-share-row' },
    nativeShareButton(province, band, score, live),
    lineButton(province, band, score, live),
    smsButton(province, band, score, live),
    copyButton(province, band, score, live),
  )

  // LINE opt-in — follow the AirDash Official Account for dust alerts
  // (PROTECT NOW and above). One honest, low-friction route; no personal
  // token field and no promise of province-specific delivery.
  const lineHead = el('div', { class: 'citizen-section-head' },
    el('span', {}, tr('📲 รับแจ้งเตือนฝุ่นทาง LINE', '📲 dust alerts on LINE')))
  const lineCard = el('a', {
    class: 'citizen-line-follow', href: 'https://line.me/R/ti/p/@630xxaki',
    target: '_blank', rel: 'noopener',
  },
    el('span', { class: 'citizen-line-mark' }, 'LINE'),
    el('span', {}, tr('เพิ่มเพื่อน @630xxaki — แจ้งเตือนเมื่อฝุ่นถึงขั้นต้องป้องกัน', 'Add @630xxaki — alerts when dust hits PROTECT NOW')),
    el('span', { 'aria-hidden': 'true' }, '→'),
  )

  // Telegram bot (@AirDash_bot) — the targeted, per-province push channel.
  // The OA follow above is broad (every follower gets every severe
  // alert, no targeting); this is the version for someone who only wants
  // alerts for their own province. (LINE Notify used to fill this role —
  // retired 2025-03-31.) Citizens /start the bot to link their chat, then
  // bind province + language. Free + effectively unlimited, so it's the
  // recommended channel for anyone who can install Telegram. The form
  // below auto-generates a 6-char binding code, watches for the /start,
  // then asks for the province choice.
  const telegramForm = renderTelegramForm(province)

  // "I need help" — one-tap hotlines
  const helpHead = el('div', { class: 'citizen-section-head' },
    el('span', {}, tr('🆘 สายด่วน', '🆘 hotlines')))
  const helpRow = el('div', { class: 'citizen-help-row' },
    el('a', { class: 'citizen-help-btn', href: 'tel:1650' },
      el('div', { class: 'citizen-help-num' }, '1650'),
      el('div', { class: 'citizen-help-lbl' }, tr('มลพิษ (คพ.)', 'pollution (PCD)'))),
    el('a', { class: 'citizen-help-btn', href: 'tel:1422' },
      el('div', { class: 'citizen-help-num' }, '1422'),
      el('div', { class: 'citizen-help-lbl' }, tr('กรมควบคุมโรค', 'DDC health'))),
    el('a', { class: 'citizen-help-btn', href: 'tel:1669' },
      el('div', { class: 'citizen-help-num' }, '1669'),
      el('div', { class: 'citizen-help-lbl' }, tr('กู้ชีพ ฉุกเฉิน', 'EMS'))),
    // About link — only on phones (the header's about-btn is hidden
    // there to save space). On desktop the header has its own button.
    el('a', {
      class: 'citizen-help-btn phone-about-link',
      href: '#',
      onclick: (e) => {
        e.preventDefault()
        document.getElementById('about-btn')?.click()
      },
    },
      el('div', { class: 'citizen-help-num', 'aria-hidden': 'true' }, 'ⓘ'),
      el('div', { class: 'citizen-help-lbl' }, tr('เกี่ยวกับ', 'About'))),
  )

  return [el('div', { class: 'citizen-current' }, ...out),
    el('div', { class: 'citizen-tools' }, ...tools, shareHead, shareRow,
    citizenDisclosure('family', tr('ข้อความสำหรับครอบครัว', 'Family message templates'), tellFamily),
    citizenDisclosure('alerts', tr('รับการแจ้งเตือน', 'Get alerts'), lineHead, lineCard, telegramForm),
    helpHead, helpRow, renderPickerCollapsed())]
}

// Native disclosure keeps every reference tool reachable by keyboard and touch.
function citizenDisclosure(key, label, ...content) {
  return el('details', { class: 'citizen-reference', 'data-citizen-section': key },
    el('summary', {}, label), ...content.filter(Boolean))
}

// Thai AQI 2023 colour anchor for a PM2.5 value (µg/m³).
function pm25Color(v) {
  if (v === null || v === undefined) return '#B7AFA3'
  if (v >= 75) return '#A51931'
  if (v >= 37.5) return '#E86A10'
  if (v >= 25) return '#F0B400'
  return '#00933C'
}

function stationCard(s) {
  const km = s.distance_km?.toFixed?.(1) ?? '?'
  const gmaps = `https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lng}`
  const reading = displayStationPmReading(s)
  const freshness = pmReadingLabel(reading)
  return el('a', { class: 'citizen-shelter citizen-station', href: gmaps, target: '_blank', rel: 'noopener' },
    el('div', { class: 'citizen-shelter-name' },
      el('span', { class: 'citizen-station-dot', style: `display:inline-block;width:10px;height:10px;margin-right:6px;background:${pm25Color(reading?.current ? reading.value : null)}` }),
      tr(s.name_th, s.name_en) || '—'),
    el('div', { class: 'citizen-shelter-meta' },
      reading
        ? `PM2.5 ${fmtNum(reading.value, 1)} µg/m³ · ${freshness}`
        : freshness,
      ` · ${tr('ห่าง', '~')} ${km} ${tr('กม.', 'km')}`,
    ),
    el('div', { class: 'citizen-shelter-cta' }, `🧭 ${tr('นำทางไปสถานี', 'navigate')}`),
  )
}

/** Fact lines for share — PM + 24h forecast from live risk only. */
function shareFactLines(live) {
  if (!live) return { th: [], en: [] }
  const th = [], en = []
  const current = currentPmReading(live)
  if (current) {
    const evidence = `PM2.5 ${current.value} µg/m³ · ${current.observed_at}`
    th.push(evidence)
    en.push(evidence)
  }
  const tomorrow = forecastValue(live, 'pm25_fc_48h')
  if (tomorrow >= 15) {
    th.push(`พยากรณ์พรุ่งนี้ ~${Math.round(tomorrow)} µg/m³`)
    en.push(`tomorrow's forecast ~${Math.round(tomorrow)} µg/m³`)
  }
  return { th: th.slice(0, 2), en: en.slice(0, 2) }
}

function buildShareText(province, band, score, live = null) {
  const verb = (BAND[band] ?? BAND.normal)
  const link = `${location.origin}/?city=${encodeURIComponent(province.en || province.th)}`
  const facts = shareFactLines(live)
  const factTh = facts.th.length ? `\n${facts.th.map((f) => `· ${f}`).join('\n')}` : ''
  const factEn = facts.en.length ? `\n${facts.en.map((f) => `· ${f}`).join('\n')}` : ''
  return tr(
    `[AirDash] ${province.th} (${province.en}): ${verb.th} · ${score}/100${factTh}\nดูสด: ${link}`,
    `[AirDash] ${province.en}: ${verb.en} · ${score}/100${factEn}\nLive: ${link}`,
  )
}

// The OS share sheet — listed FIRST because it reaches every app the
// user has, not just the two we predicted. LINE/SMS stay as one-tap
// shortcuts; copy as the always-works fallback. (Same pattern as
// FloodDash — see public/js/share.js.)
function nativeShareButton(province, band, score, live = null) {
  const btn = el('button', { class: 'citizen-share-btn native', type: 'button',
    onclick: async (e) => {
      e.preventDefault()
      const state = await sharePlace({
        url: `${location.origin}/?city=${encodeURIComponent(province.en || province.th)}`,
        text: buildShareText(province, band, score, live),
        title: 'AirDash',
      })
      // shareFeedback owns the flash for every caller, so a failed copy
      // reports itself instead of leaving the button looking untouched.
      shareFeedback(btn, state, {
        copied: tr('คัดลอกแล้ว ✓', 'Copied ✓'),
        failed: tr('คัดลอกไม่สำเร็จ ✕', 'Copy failed ✕'),
      })
    }
  }, tr('แชร์…', 'Share…'))
  return btn
}

function lineButton(province, band, score, live = null) {
  const text = encodeURIComponent(buildShareText(province, band, score, live))
  return el('a', { class: 'citizen-share-btn line', href: `https://line.me/R/msg/text/?${text}`, target: '_blank', rel: 'noopener' }, 'LINE')
}

// Telegram bot (@AirDash_bot) — second push channel. UX is auto-bind:
//   1. Tap "Connect on Telegram" → opens t.me/AirDash_bot?start=<code>
//   2. The user hits Start in the bot, bot stores chat_id + code
//   3. Dashboard polls every 3s for the /start to land
//   4. Once the chat is detected, the province picker appears
//   5. User confirms province + language → /api/telegram/bind
//   6. Bot greets the user in their chosen language
//
// Three states the form cycles through:
//   A) idle: "Connect on Telegram" button with deeplink
//   B) waiting: "Waiting for you to tap Start in the bot…"
//   C) ready: province picker + Bind button
// The binding session outlives the widget (2026-11-18). The citizen panel
// repaints on every snapshot, and each repaint used to build a fresh form,
// fetch a NEW code and drop the old one — so a reader who had tapped the bot
// link with code A was then polled for code B, which no chat holds. Worse,
// enterIdle() set state.code = null right after init() stored it, so the poll
// always asked for an empty code and binding could never complete from the
// dashboard. The code, the phase and the chat id now live here; the widget
// is only a view of them. A code is reused for 30 minutes.
const TG_CODE_TTL_MS = 30 * 60_000
let tgSession = null   // { code, deeplink, chatId, phase: 'idle'|'waiting'|'ready', at }
export function _tgSessionForTest() { return tgSession }
function renderTelegramForm(province) {
  const status = el('div', { class: 'citizen-tg-status' })
  const actions = el('div', { class: 'citizen-tg-actions' })
  const provinceRow = el('div', { class: 'citizen-tg-province', hidden: true })
  const bindBtn = el('button', {
    class: 'citizen-tg-bind', type: 'button', hidden: true,
    onclick: async () => {
      bindBtn.disabled = true
      bindBtn.textContent = tr('กำลังเชื่อมต่อ…', 'Linking…')
      try {
        const res = await fetch('/api/telegram/bind', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            chat_id: state.chatId,
            // Proof of ownership — the server binds only when this code
            // is the one the bot recorded for this chat's /start.
            code: state.code,
            province_th: province.th,
            province_en: province.en,
            province_code: province.code,
            lang: store.lang || 'th',
          }),
          signal: AbortSignal.timeout(15_000),
        })
        const body = await res.json().catch(() => ({}))
        if (res.ok) {
          status.replaceChildren(el('span', { class: 'citizen-tg-ok' },
            tr('✅ เชื่อมต่อสำเร็จ — บอท Air จะส่งข้อความยืนยันใน Telegram ของคุณ',
               '✅ linked — the bot Air will send a confirmation message in your Telegram')))
          bindBtn.textContent = tr('เชื่อมต่อแล้ว ✓', 'Linked ✓')
          stopPolling()
        } else {
          status.replaceChildren(el('span', { class: 'citizen-tg-err' },
            body?.error ? tr(`เชื่อมต่อไม่สำเร็จ · ${body.error}`, `Link failed · ${body.error}`) :
              tr('เชื่อมต่อไม่สำเ็จ โปรดลองอีกครั้ง', 'Link failed — please try again')))
          bindBtn.disabled = false
          bindBtn.textContent = tr('เชื่อมต่อจังหวัดนี้', 'Link this province')
        }
      } catch (err) {
        status.replaceChildren(el('span', { class: 'citizen-tg-err' },
          tr('เครือข่ายมีปัญหา · ลองอีกครั้ง', 'Network error · try again')))
        bindBtn.disabled = false
        bindBtn.textContent = tr('เชื่อมต่อจังหวัดนี้', 'Link this province')
      }
    },
  }, tr('เชื่อมต่อจังหวัดนี้', 'Link this province'))

  // `state` is the per-widget view; code/deeplink/chatId/phase read and write tgSession.
  const state = {
    pollTimer: null,
    get code() { return tgSession?.code ?? null },
    get deeplink() { return tgSession?.deeplink ?? null },
    get chatId() { return tgSession?.chatId ?? null },
    set chatId(v) { if (tgSession) tgSession.chatId = v },
  }
  const openLink = el('a', {
    class: 'citizen-tg-open', target: '_blank', rel: 'noopener',
    onclick: () => { setTimeout(() => enterWaiting(), 600) },
  }, tr('เปิด Telegram →', 'Open Telegram →'))
  openLink.href = '#'

  const enterIdle = () => {
    // Keep the code: it is what the bot link carries. Only the chat is forgotten.
    state.chatId = null
    if (tgSession) tgSession.phase = 'idle'
    status.replaceChildren()
    actions.replaceChildren(openLink)
    provinceRow.hidden = true
    bindBtn.hidden = true
  }
  const enterWaiting = () => {
    if (tgSession) tgSession.phase = 'waiting'
    actions.replaceChildren(
      el('span', { class: 'citizen-tg-waiting' },
        el('span', { class: 'citizen-tg-pulse' }),
        tr('รอคุณกด Start ในบอท…', 'waiting for you to tap Start in the bot…')))
    startPolling()
  }
  const enterReady = (chatId) => {
    state.chatId = chatId
    if (tgSession) tgSession.phase = 'ready'
    stopPolling()
    status.replaceChildren(el('span', { class: 'citizen-tg-ok' },
      tr('เห็นบอทแล้ว — เลือกจังหวัดเพื่อเริ่มรับแจ้งเตือน',
         'bot connected — pick the province to start receiving alerts')))
    provinceRow.hidden = false
    bindBtn.hidden = false
    bindBtn.disabled = false
    actions.replaceChildren(
      el('span', { class: 'citizen-tg-state' },
        tr('พร้อมเชื่อมต่อแล้ว — กดปุ่มด้านล่าง', 'ready — tap the button below')))
  }
  const startPolling = () => {
    if (state.pollTimer) return
    let attempts = 0
    const poll = async () => {
      attempts++
      try {
        const r = await fetch(`/api/telegram/stats?_t=${Date.now()}`, { cache: 'no-store' })
        // The stats endpoint doesn't tell us WHICH chat landed, but
        // it's a cheap liveness probe. The real detection happens in
        // the bot webhook → bind endpoint. We poll up to 60× (3 min)
        // before giving up.
        if (attempts > 60) { stopPolling(); return }
        // Ask the server whether this code has a chat bound. We do
        // that by hitting a tiny diagnostic that returns the chat_id
        // for a code (only when the chat is waiting for binding).
        const cr = await fetch(`/api/telegram/code-status?code=${encodeURIComponent(state.code || '')}`, { cache: 'no-store' })
        if (cr.ok) {
          const body = await cr.json()
          if (body?.chat_id) {
            enterReady(body.chat_id)
            return
          }
        }
      } catch {}
      state.pollTimer = setTimeout(poll, 3000)
    }
    state.pollTimer = setTimeout(poll, 1500)
  }
  const stopPolling = () => {
    if (state.pollTimer) { clearTimeout(state.pollTimer); state.pollTimer = null }
  }

  // Initial: ask the server for a binding code.
  const init = async () => {
    try {
      if (!tgSession || Date.now() - tgSession.at > TG_CODE_TTL_MS) {
        const r = await fetch('/api/telegram/binding-code', { cache: 'no-store' })
        if (!r.ok) {
          // Bot not configured → silent no-op (the section is hidden).
          wrap.hidden = true
          return
        }
        const body = await r.json()
        tgSession = { code: body.code, deeplink: body.deeplink, chatId: null, phase: 'idle', at: Date.now() }
      }
      openLink.href = tgSession.deeplink
      wrap.hidden = false
      // Resume where the reader was before the repaint.
      if (tgSession.phase === 'ready' && tgSession.chatId) enterReady(tgSession.chatId)
      else if (tgSession.phase === 'waiting') enterWaiting()
      else enterIdle()
    } catch {
      wrap.hidden = true
    }
  }

  const wrap = el('div', { class: 'citizen-tg-subscribe', hidden: true },
    el('div', { class: 'citizen-tg-head' },
      el('span', { class: 'citizen-tg-head-icon' }, '✈️'),
      el('div', { class: 'citizen-tg-head-text' },
        el('div', { class: 'citizen-tg-head-th' },
          tr('แจ้งเตือนผ่าน Telegram (ฟรี ไม่จำกัดข้อความ)',
             'Alerts via Telegram (free, no message cap)')),
        el('div', { class: 'citizen-tg-head-en' },
          tr('แตะปุ่มเพื่อเปิด @AirDash_bot แล้วกด Start · แนะนำสำหรับคนที่ใช้ Telegram',
             'Tap to open @AirDash_bot and hit Start · recommended if you use Telegram')),
      ),
    ),
    actions,
    provinceRow,
    bindBtn,
    status,
  )
  // Bind cleanup so we don't leak the poll timer when the panel re-paints.
  wrap.addEventListener('cleanup', stopPolling, { once: true })
  init()
  return wrap
}
function smsButton(province, band, score, live = null) {
  const text = encodeURIComponent(buildShareText(province, band, score, live))
  return el('a', { class: 'citizen-share-btn sms', href: `sms:?body=${text}` }, 'SMS')
}
function copyButton(province, band, score, live = null) {
  const text = buildShareText(province, band, score, live)
  const btn = el('button', { class: 'citizen-share-btn copy', type: 'button',
    onclick: async (e) => {
      e.preventDefault()
      // copyText (share.js) adds the legacy-iOS fallback and keeps the
      // feedback honest — this used to show "Copied" even on a throw.
      const ok = await copyText(text)
      btn.textContent = ok ? tr('คัดลอกแล้ว ✓', 'Copied ✓') : tr('คัดลอกไม่ได้', 'Copy failed')
      setTimeout(() => { btn.textContent = tr('คัดลอก', 'Copy') }, 2000)
    }
  }, tr('คัดลอก', 'Copy'))
  return btn
}

function renderPickerCollapsed() {
  const wrap = el('div', { class: 'citizen-picker-wrap', id: 'citizen-picker-wrap', hidden: true })
  wrap.append(...renderPicker())
  return wrap
}

function renderPicker() {
  const search = el('input', { class: 'citizen-picker-search', type: 'search',
    placeholder: tr('ค้นหาจังหวัด…', 'Search province…'),
    oninput: (e) => filterPicker(e.target.value),
  })
  const list = el('div', { class: 'citizen-picker-list' })
  populatePickerList(list, '')
  return [search, list]
}

function populatePickerList(container, query) {
  container.replaceChildren()
  const q = query.trim().toLowerCase()
  const rows = PROVINCE_INDEX.filter((p) => !q ||
    (p.th && p.th.toLowerCase().includes(q)) ||
    (p.en && p.en.toLowerCase().includes(q)))
  if (!rows.length) {
    container.append(el('div', { class: 'citizen-empty-sub' },
      tr('ไม่พบจังหวัด', 'no provinces match')))
    return
  }
  for (const p of rows.slice(0, 100)) {
    const band = p.band ?? 'normal'
    const score = p.score ?? 0
    container.append(el('button', {
      class: `citizen-pick-row b-${pmBand(p)}`, type: 'button', title: pmTitle(p),
      onclick: () => {
        setMyProvince({ th: p.th, en: p.en, code: p.code, lat: p.lat, lng: p.lng, band, score })
        // Auto-fly to the province so the user immediately sees their area
        if (p.lat != null && p.lng != null) {
          flyToProvince(p)
        }
      },
    },
      el('div', { class: 'citizen-pick-name' }, tr(p.th, p.en)),
      el('div', { class: 'citizen-pick-meta' }, Number.isFinite(p.pm25) ? `PM2.5 ${pmShort(p)}` : '–'),
    ))
  }
}

function filterPicker(q) {
  const wrap = document.getElementById('citizen-picker-wrap')
  if (!wrap) return
  populatePickerList(wrap.querySelector('.citizen-picker-list'), q)
}

function showPicker() {
  const wrap = document.getElementById('citizen-picker-wrap')
  if (wrap) wrap.hidden = !wrap.hidden
}
