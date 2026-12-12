import { availableForecastDays } from '../forecastDate.js?v=2.4.146'
// Dated heuristic watch scores use a rain adjustment internally.
// Displayed daily CAMS concentrations are the model values before that adjustment.
import { on } from '../state.js?v=2.4.146'
import { tr } from '../i18n.js?v=2.4.146'
import { fmtNum, el } from '../fmt.js?v=2.4.146'
import { getJson } from '../cache.js?v=2.4.146'
import { flyToProvince } from '../map.js?v=2.4.146'

export function initForecast() {
  const box = document.getElementById('forecast-strip')
  if (!box) return
  // Pull on boot and on every snapshot tick so the strip tracks live data.
  on('snapshot', () => refresh(box))
  on('evidence-age', () => refresh(box))
  on('lang', () => refresh(box))
  refresh(box)
}

async function refresh(box) {
  let data
  try { data = await getJson('/api/forecast', 90_000) } catch {
    box.replaceChildren(el('div', { class: 'forecast-empty' },
      tr('ยังโหลดพยากรณ์ไม่ได้ — ตรวจสอบการเชื่อมต่อ', 'Forecast unavailable — check your connection')))
    return
  }
  if (!data) {
    box.replaceChildren(el('div', { class: 'forecast-empty' },
      tr('กำลังโหลดพยากรณ์…', 'Loading forecast…')))
    return
  }
  box.replaceChildren(...renderDailyWatchForecast(data))
}

// One-line PM2.5 + rain summary for a province's 3-day outlook.
function fcLine(f, available) {
  const pm = [f.pm25_d0, f.pm25_d1, f.pm25_d2].filter((value, index) => available[index] && Number.isFinite(value))
  const probs = [f.prob_d0, f.prob_d1, f.prob_d2].filter((value, index) => available[index] && Number.isFinite(value))
  const parts = []
  if (pm.length) {
    const range = pm.length > 1 ? ` → ${fmtNum(pm.at(-1), 0)}` : ''
    parts.push(`CAMS PM2.5 ${fmtNum(pm[0], 0)}${range} µg/m³`)
  }
  if (probs.length) {
    parts.push(`${tr('โอกาสฝนรายชั่วโมงสูงสุด', 'peak hourly rain chance')} ${fmtNum(Math.max(...probs), 0)}%`)
  }
  return parts.join(' · ')
}

export function renderDailyWatchForecast(d, now = Date.now()) {
  const head = el('div', { class: 'forecast-head' },
    el('div', { class: 'eyebrow' }, tr('คะแนนเฝ้าระวัง 3 วัน', '3-DAY WATCH SCORE')),
    el('div', { class: 'forecast-method' },
      tr('คะแนนคัดกรองรายวันปรับตามผลของฝนที่คาดไว้ · ค่า PM2.5 แสดงจากแบบจำลอง CAMS',
         'Daily heuristic score with a forecast rain adjustment · CAMS model PM2.5 shown separately')))
  const daysFor = p => availableForecastDays(p.forecast, d.target_dates, now)
  const covered = (d.provinces ?? []).filter(p => daysFor(p)[2] && Number.isFinite(p.scores?.p72h)).length
  if (!covered) return [head, el('div', { class: 'forecast-empty' },
    tr('ข้อมูลแบบจำลองไม่พอสำหรับเปรียบเทียบวันสุดท้าย', 'Insufficient model coverage for the final day'))]
  const escalators = (d.escalators ?? []).filter(p =>
    daysFor(p)[2] && Number.isFinite(p.scores?.p72h) && Number.isFinite(p.scores?.now) && Number.isFinite(p.delta))
  if (escalators.length === 0) {
    return [head, el('div', { class: 'forecast-empty' },
      tr(`ไม่มีคะแนนวันสุดท้ายสูงขึ้นใน ${covered} จังหวัดที่มีข้อมูล`,
         `No higher final-day score among ${covered} reporting provinces`))]
  }
  const sub = el('div', { class: 'forecast-sub eyebrow' },
    tr('จังหวัดที่คะแนนเฝ้าระวังสูงขึ้นในวันสุดท้าย', 'HIGHER WATCH SCORE ON FINAL DAY'))
  const rows = escalators.map(p => {
    const available = daysFor(p)
    return el('a', {
    class: `forecast-row b-${p.scores.b72h}`,
    href: '#',
    onclick: (e) => { e.preventDefault(); flyToProvince({ province_code: p.code, lat: p.lat, lng: p.lng, province_th: p.name_th, province_en: p.name_en }) },
  },
    el('div', { class: 'forecast-name' },
      el('div', { class: 'th' }, tr(p.name_th, p.name_en)),
      el('div', { class: 'forecast-rain' }, fcLine(p.forecast, available))),
    el('div', { class: 'forecast-rail' },
      el('div', { class: 'forecast-col' },
        el('div', { class: 'forecast-h' }, tr('ตอนนี้', 'NOW')),
        el('div', { class: `forecast-score b-${p.scores.band}` }, String(p.scores.now))),
      el('div', { class: 'forecast-col' },
        el('div', { class: 'forecast-h' }, available[0] ? d.target_dates[0] : '—'),
        el('div', { class: `forecast-score b-${p.scores.b24h}` }, available[0] && Number.isFinite(p.scores.p24h) ? String(p.scores.p24h) : '—')),
      el('div', { class: 'forecast-col' },
        el('div', { class: 'forecast-h' }, available[1] ? d.target_dates[1] : '—'),
        el('div', { class: `forecast-score b-${p.scores.b48h}` }, available[1] && Number.isFinite(p.scores.p48h) ? String(p.scores.p48h) : '—')),
      el('div', { class: 'forecast-col' },
        el('div', { class: 'forecast-h' }, d.target_dates[2]),
        el('div', { class: `forecast-score b-${p.scores.b72h}` }, String(p.scores.p72h))),
    ),
    el('div', { class: 'forecast-delta' },
      el('span', { class: 'forecast-arrow' },
        p.delta > 0 ? '▲' : p.delta < 0 ? '▼' : '·'),
      el('span', { class: 'forecast-delta-num' },
        p.delta > 0 ? `+${p.delta}` : p.delta === 0 ? '0' : `${p.delta}`)),
    )
  })
  // Footnote disclaimer
  const foot = el('div', { class: 'forecast-foot' },
    tr('คะแนนใช้ค่ามลพิษชนิดอื่นและการระบายอากาศจากการสังเกตปัจจุบัน',
       'The score holds other pollutants and ventilation at their current observed levels.'))
  return [head, sub, ...rows, foot]
}
