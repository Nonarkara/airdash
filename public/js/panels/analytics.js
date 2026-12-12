import { bangkokDate } from '../forecastDate.js?v=2.4.143'
import { currentPmReading, currentStationPmReading, pmReadingLabel } from '../pm25Reading.js?v=2.4.143'
import { hazePlanBlock } from './hazePlan.js?v=2.4.143'
// National analytics panel — the one-screen operator view.
// Three KPI cards · three top-5 lists · one 14-day PM2.5 bar chart · one
// rain (washout) chart · one regional donut. Same shape as the GISTDA
// สรุปสถานการณ์ panel but pulled from our richer pipeline (real-time PM2.5,
// rain, forecast, washout) and bilingual.
import { on, emit, store } from '../state.js?v=2.4.143'
import { tr } from '../i18n.js?v=2.4.143'
import { fmtNum } from '../fmt.js?v=2.4.143'
import { getJson } from '../cache.js?v=2.4.143'
import { drawBarChart, drawDonut } from '../chart.js?v=2.4.143'
import { nationalPatternsBlock } from './patterns-ui.js?v=2.4.143'

const BAND_LABEL_TH = {
  normal: 'ปกติ', watch: 'เฝ้าระวัง', elevated: 'เสี่ยงสูง', high: 'วิกฤต',
}
const BAND_LABEL_EN = {
  normal: 'Normal', watch: 'Watch', elevated: 'Elevated', high: 'Critical',
}

const DAILY_TTL = 5 * 60_000
let paintRevision = 0

export function initAnalytics() {
  for (const event of ['snapshot', 'lang', 'evidence-age', 'snapshot-status']) {
    on(event, () => render(store.snapshot))
  }
}

async function ensureDaily() {
  try { return await getJson('/api/series/daily?days=14', DAILY_TTL) }
  catch { return null }
}

function calendarSeries(rows, field, today, days = 14) {
  const byDate = new Map((rows ?? []).map(row => [row.date, row]))
  return Array.from({ length: days }, (_, i) => {
    const ms = Date.parse(today) - (days - 1 - i) * 86_400_000
    const date = new Date(ms).toISOString().slice(0, 10)
    return { label: date.slice(5), value: byDate.get(date)?.[field] ?? null,
      highlight: date === today && byDate.has(date) }
  })
}

function bandColor(band) {
  return { normal: '#3A8A6E', watch: '#D8893A', elevated: '#C8453A', high: '#6B2D5C' }[band] || '#7E8E9A'
}

function topN(provs, key, n = 5, asc = false) {
  const sorted = [...provs]
    .filter((p) => Number.isFinite(p[key]))
    .sort((a, b) => asc ? a[key] - b[key] : b[key] - a[key])
  return sorted.slice(0, n)
}

async function render(snap) {
  const host = document.getElementById('analytics')
  if (!host || !snap?.risk?.provinces) return

  // Strip cross-border spillover entries (e.g. Myanmar HII gauges arrive
  // with 5-digit geocodes like '10499') — real DOPA codes are 2 digits.
  const provs = snap.risk.provinces.filter((p) => p.province_code && p.province_code.length === 2)
  const revision = ++paintRevision
  const now = Date.now()
  const current = provs.map(p => ({ p, reading: currentPmReading(p, now) })).filter(item => item.reading)
  const isEn = store.lang === 'en'
  const L = (th, en) => isEn ? en : th

  // ── National aggregates ────────────────────────────────────────────
  const avgRisk = provs.length ? provs.reduce((s, p) => s + (p.score ?? 0), 0) / provs.length : 0
  const elevatedCount = provs.filter((p) => p.band === 'elevated' || p.band === 'high').length
  const dustSampled = current.length
  const dustyCount = current.filter(({ reading }) => reading.value >= 25).length
  const dustLoadPct = dustSampled ? Math.round(dustyCount * 100 / dustSampled) : null
  const highest = current.sort((a, b) => b.reading.value - a.reading.value)[0]
  const worst = highest?.p
  const worstReading = highest?.reading

  // ── Top-5 lists ─────────────────────────────────────────────────────
  const topRisk = topN(provs, 'score', 5)
  const topPm   = topN(provs.map((p) => ({ ...p, pm25: currentPmReading(p)?.value })), 'pm25', 5)
  const topRain = topN(provs, 'rain_obs_24h', 5)
  const regionalDist = regionDist(provs)

  // ── 14-day daily aggregates ────────────────────────────────────────
  const daily = await ensureDaily()
  if (revision !== paintRevision) return
  const today = bangkokDate()
  const pmSeries = calendarSeries(daily?.ground, 'max_ug', today)
  const rainSeries = calendarSeries(daily?.rain, 'max_mm', today)
  const groundToday = daily?.ground?.find(row => row.date === today)
  const maxPmDaily = Math.max(0, ...pmSeries.map(row => row.value ?? 0))
  const maxRainDaily = Math.max(0, ...rainSeries.map(row => row.value ?? 0))

  // ── Render host ────────────────────────────────────────────────────
  host.replaceChildren(
    headerRow(snap, L),

    // Severity leads: the reader's first question is "where is it bad?",
    // not "where is it fine?" — worst number first, averages last.
    severeRow(snap, L),
    hazePlanBlock(snap),

    kpiRow([
      { th: 'PM2.5 สูงสุดตอนนี้', en: 'WORST PM2.5 NOW',
        value: worstReading ? fmtNum(worstReading.value, 1) + ' µg' : '—',
        sub: worstReading ? `${L(worst.province_th ?? '', worst.province_en ?? worst.province_th ?? '')} · ${pmReadingLabel(worstReading)}` : L('ไม่มีข้อมูลปัจจุบัน', 'no current data'),
        color: '#C8453A' },
      { th: 'จังหวัดฝุ่นเกินเกณฑ์', en: 'DUST LOAD',
        value: dustLoadPct === null ? '—' : dustLoadPct + '%',
        sub: !dustSampled ? L('ไม่มีจังหวัดที่มีค่า PM2.5 ปัจจุบัน', 'No provinces with current PM2.5') : L(`${dustyCount} / ${dustSampled} จังหวัด ≥ 25 µg/m³`, `${dustyCount} / ${dustSampled} provinces ≥ 25 µg/m³`),
        color: '#2D7A8C' },
      { th: 'คะแนนเฉลี่ยทั้งประเทศ', en: 'NATIONAL AVG RISK',
        value: fmtNum(avgRisk, 0) + '/100',
        sub: L(`${elevatedCount} จังหวัด ≥ เสี่ยงสูง`, `${elevatedCount} provinces at elevated+`),
        color: bandColor(avgRisk < 20 ? 'normal' : avgRisk < 45 ? 'watch' : avgRisk < 70 ? 'elevated' : 'high') },
    ], L),

    listsRow(topRisk, topPm, topRain, L),

    chartRow(pmSeries, groundToday, L),

    rainChartRow(rainSeries, L),

    donutRow(regionalDist, L),

    // WHAT history teaches — national hour-of-day profile, weekday delta,
    // per-region worst-month table + insights from /api/patterns.
    nationalPatternsBlock(),

    footerRow(provs.length, L),
  )

  // Paint charts after DOM commit so clientWidth/Height are correct.
  requestAnimationFrame(() => {
    const bar = host.querySelector('#ana-bar')
    if (bar) drawBarChart(bar, pmSeries, {
      color: '#0E4A5E', altColor: '#C8453A', valueLabel: true, yMax: Math.max(maxPmDaily * 1.1, 50),
    })

    const rainBar = host.querySelector('#ana-rain')
    if (rainBar) drawBarChart(rainBar, rainSeries, {
      color: '#2D7A8C', altColor: '#D8893A', valueLabel: true, yMax: Math.max(maxRainDaily * 1.1, 50),
    })

    const donut = host.querySelector('#ana-donut')
    if (donut) drawDonut(donut, regionalDist, { showCenter: true })
  })
}

// Region from the DOPA province code. AQ stations carry region_th: null
// (air4thai.js never fills it), so matching on region_th made every donut
// slice zero — the code ranges are the reliable signal (same mapping as
// server/patterns.js regionOf).
function regionOfCode(code) {
  const n = parseInt(code, 10)
  if (!Number.isFinite(n)) return null
  if (n === 10) return 'bkk'
  if ((n >= 50 && n <= 58) || (n >= 60 && n <= 67)) return 'north'
  if (n >= 30 && n <= 49) return 'northeast'
  if (n >= 80 && n <= 96) return 'south'
  return 'central'
}

function regionDist(provs) {
  const order = [
    { id: 'north',     key: 'ภาคเหนือ',            en: 'North',     color: '#0E4A5E' },
    { id: 'central',   key: 'ภาคกลาง',             en: 'Central',   color: '#C8453A' },
    { id: 'northeast', key: 'ภาคตะวันออกเฉียงเหนือ', en: 'Northeast', color: '#D8893A' },
    { id: 'south',     key: 'ภาคใต้',              en: 'South',     color: '#3A8A6E' },
    { id: 'bkk',       key: 'กรุงเทพมหานคร',       en: 'Bangkok',   color: '#6B2D5C' },
  ]
  return order.map((o) => {
    const regionProvs = provs.filter((p) => regionOfCode(p.province_code) === o.id)
    const scoreSum = regionProvs.reduce((s, p) => s + (p.score ?? 0), 0)
    return {
      label_th: o.key, label_en: o.en, color: o.color,
      value: scoreSum, count: regionProvs.length,
    }
  })
}

function el(tag, attrs = {}, ...children) {
  const n = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') n.className = v
    else if (k === 'html') n.innerHTML = v
    else if (k === 'style') n.setAttribute('style', v)
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v)
    else n.setAttribute(k, v)
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined) continue
    n.append(c.nodeType ? c : document.createTextNode(String(c)))
  }
  return n
}

function headerRow(snap, L) {
  const now = snap.now ? new Date(snap.now) : new Date()
  const dateStr = now.toLocaleDateString(L('th-TH', 'en-US'),
    { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Bangkok' })
  const v = snap.risk?.national_verdict
  return el('div', { class: 'ana-head' },
    el('div', { class: 'ana-eyebrow' }, L('สรุปสถานการณ์ฝุ่นประเทศไทย', 'THAILAND AIR QUALITY SITUATION')),
    el('div', { class: 'ana-sub' },
      (store.snapshotMode === 'retained' || store.snapshotMode === 'mirror' ? L('ข้อมูลครั้งก่อน', 'Last known snapshot') : L('ภาพรวมวันที่', 'Snapshot date')) + ' · ' + dateStr),
    // Plain-language national one-liner — the "so what" for the whole country.
    v ? el('div', { class: `ana-verdict pv-${v.level}` }, L(v.th, v.en)) : null,
  )
}
// Note: every L(th, en) call in this file is single-language in each arg.
// Earlier versions stored bilingual text in BOTH args (e.g. "TH · EN" in
// both) and picked one — that defeats the language toggle.

// "SEVERE NOW" strip — the stations past the Thai health line (≥37.5 µg/m³),
// worst first, each clickable to fly the map there. When nothing is severe
// the strip says so honestly instead of hiding (absence of red IS the news
// during the wet season).
const SEVERE_UG = 37.5
const VERY_SEVERE_UG = 75

function severeRow(snap, L) {
  const now = Date.now()
  const current = (snap?.air ?? []).map((station) => ({ station, reading: currentStationPmReading(station, now) }))
    .filter(({ reading }) => reading)
  const severe = current.filter(({ reading }) => reading.value >= SEVERE_UG)
    .sort((a, b) => b.reading.value - a.reading.value)
    .slice(0, 6)

  const head = el('div', { class: 'ana-severe-head' },
    L('จุดฝุ่นรุนแรงตอนนี้', 'SEVERE NOW'))

  if (!severe.length) {
    return el('div', { class: 'ana-severe ana-severe--clear' }, head,
      el('div', { class: 'ana-severe-empty' },
        current.length
          ? L('ไม่มีสถานีที่รายงานค่าปัจจุบันถึงเส้นเฝ้าระวัง 37.5 µg/m³', 'No current station reading at or above the 37.5 µg/m³ watch line')
          : L('ไม่มีค่าฝุ่นปัจจุบันจากสถานีภาคพื้น', 'No current PM2.5 from ground stations')))
  }

  return el('div', { class: 'ana-severe' }, head,
    ...severe.map(({ station: s, reading }) => {
      const isVery = reading.value >= VERY_SEVERE_UG
      const chip = el('button', {
        class: 'ana-severe-chip' + (isVery ? ' ana-severe-chip--critical' : ''),
        type: 'button',
        title: pmReadingLabel(reading, now),
      },
        el('span', { class: 'ana-severe-ug' }, `${fmtNum(reading.value, 1)} µg`),
        el('span', { class: 'ana-severe-name' },
          `${[...new Set([L(s.name_th, s.name_en ?? s.name_th), L(s.province_th, s.province_en ?? s.province_th)].filter(Boolean))].join(' · ')}`))
      chip.addEventListener('click', () => emit('station-select', { source: 'air4thai', station: s }))
      return chip
    }))
}

function kpiRow(cards, L) {
  return el('div', { class: 'ana-kpis' },
    ...cards.map((c) => el('div', { class: 'ana-kpi' },
      el('div', { class: 'ana-kpi-label' }, L(c.th, c.en)),
      el('div', { class: 'ana-kpi-value', style: `color:${c.color}` }, c.value),
      el('div', { class: 'ana-kpi-sub' }, c.sub),
    )),
  )
}

function listsRow(topRisk, topPm, topRain, L) {
  function row(p, idx, valueField, valueFmt) {
    const band = bandColor(p.band || 'normal')
    return el('div', { class: 'ana-list-row' },
      el('span', { class: 'ana-list-idx' }, String(idx + 1)),
      el('span', { class: 'ana-list-name' },
        L(p.province_th, p.province_en) || '—'),
      el('span', { class: 'ana-list-val', style: valueField === 'score' ? `color:${band}` : '' },
        valueFmt(p[valueField])),
    )
  }
  return el('div', { class: 'ana-lists' },
    el('div', { class: 'ana-list' },
      el('div', { class: 'ana-list-head' }, L('5 จังหวัดเสี่ยงสูงสุด', 'TOP 5 AT-RISK')),
      ...topRisk.map((p, i) => row(p, i, 'score', (v) => `${fmtNum(v, 0)}/100`)),
    ),
    el('div', { class: 'ana-list' },
      el('div', { class: 'ana-list-head' }, L('5 จังหวัดฝุ่นสูงสุด', 'TOP 5 PM2.5')),
      ...topPm.map((p, i) => row(p, i, 'pm25', (v) => `${fmtNum(v, 0)} µg`)),
    ),
    el('div', { class: 'ana-list' },
      el('div', { class: 'ana-list-head' }, L('5 จังหวัดฝนมาก (ช่วยล้างฝุ่น)', 'TOP 5 RAIN 24H (WASHOUT)')),
      ...topRain.map((p, i) => row(p, i, 'rain_obs_24h', (v) => `${fmtNum(v, 0)} ${L('มม.', 'mm')}`)),
    ),
  )
}

function chartRow(pmSeries, groundToday, L) {
  return el('div', { class: 'ana-card' },
    el('div', { class: 'ana-card-head' },
      el('div', { class: 'ana-card-title' }, L('PM2.5 สูงสุดรายวันจากสถานีภาคพื้น · 14 วัน', 'DAILY GROUND PM2.5 MAX · 14 DAYS')),
      el('div', { class: 'ana-card-sub' }, L('µg/m³ · วันนี้ยังไม่ครบวัน · ช่องว่างคือไม่มีข้อมูล', 'µg/m³ · Today is partial · gaps have no data')),
    ),
    el('canvas', { id: 'ana-bar', class: 'ana-bar' }),
    el('div', { class: 'ana-meta' }, groundToday
      ? L(`วันนี้ · ${groundToday.above_watch}/${groundToday.reporting} สถานี ≥37.5 · ${groundToday.above_high} ≥75 µg/m³`,
          `Today · ${groundToday.above_watch}/${groundToday.reporting} stations ≥37.5 · ${groundToday.above_high} ≥75 µg/m³`)
      : L('วันนี้ยังไม่มีรายงานจากสถานีภาคพื้น', 'No ground station reports today')),
    // ^ note: this is a single-language template with two numbers — the L
    //   args are each fully in one language, so the toggle works correctly.
  )
}

function rainChartRow(rainSeries, L) {
  if (!rainSeries.length) return null
  return el('div', { class: 'ana-card' },
    el('div', { class: 'ana-card-head' },
      el('div', { class: 'ana-card-title' }, L('ฝน 24 ชม. สูงสุดรายวัน — บริบทฝนล้างฝุ่น', 'DAILY MAX OF GAUGES’ ROLLING 24-HOUR RAIN')),
      el('div', { class: 'ana-card-sub' }, L('ฝน ≥5 มม. เริ่มชะล้างฝุ่นได้', 'rain ≥5 mm starts scrubbing dust')),
    ),
    el('canvas', { id: 'ana-rain', class: 'ana-bar' }),
  )
}

function donutRow(slices, L) {
  return el('div', { class: 'ana-card ana-card-donut' },
    el('div', { class: 'ana-card-head' },
      el('div', { class: 'ana-card-title' },
        L('คะแนนเฝ้าระวังรวมตามภูมิภาค', 'TOTAL WATCH SCORE BY REGION')),
      el('div', { class: 'ana-card-sub' },
        L('วงกลม = ผลรวมคะแนน · ตัวเลขกลาง = คะแนนรวม',
          'donut = sum of scores · center = total score')),
    ),
    el('div', { class: 'ana-donut-wrap' },
      el('canvas', { id: 'ana-donut', class: 'ana-donut' }),
      el('div', { class: 'ana-donut-legend' },
        ...slices.map((s) => el('div', { class: 'ana-legend-row' },
          el('span', { class: 'sw', style: `background:${s.color}` }),
          el('span', { class: 'lbl' }, L(s.label_th, s.label_en)),
          el('span', { class: 'val' },
            `${fmtNum(s.value, 0)} ${L('คะแนน', 'pts')} · ${s.count} ${L('จ.', 'pv')}`),
        )),
      ),
    ),
  )
}

function footerRow(provCount, L) {
  return el('div', { class: 'ana-foot' },
    el('div', { class: 'ana-foot-cell' },
      L('ข้อมูลสดจากแหล่งข้อมูลภาครัฐ · ดัชนีบ่งชี้ ไม่ใช่การพยากรณ์',
        'Live from public pipelines · indicator, not a forecast')),
    el('div', { class: 'ana-foot-cell ana-foot-right' },
      L('ฟังประกาศ คพ. / กรมอุตุฯ เสมอ',
        'Always follow PCD / TMD'),
    ),
  )
}
