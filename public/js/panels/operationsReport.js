import { store } from '../state.js?v=2.4.146'
import { tr } from '../i18n.js?v=2.4.146'
import { escapeHtml } from '../fmt.js?v=2.4.146'

const DATA = '/reports/operations-2026-12'
const groups = {
  all: ['กลุ่มสถานีทั้งหมด', 'All matched stations'],
  central: ['ภาคกลางและตะวันตก', 'Central and West'],
  north: ['ภาคเหนือ', 'North'],
  northeast: ['ภาคตะวันออกเฉียงเหนือ', 'Northeast'],
  east: ['ภาคตะวันออก', 'East'],
  south: ['ภาคใต้', 'South'],
}
const feeds = {
  air4thai: 'Air4Thai', gistda_pm25: 'GISTDA', openmeteo_aq: 'CAMS',
  openmeteo: 'Open-Meteo', thaiwater_rain: 'HII',
}
let pending
let report
let region = 'all'
let feed = 'air4thai'

const lang = () => store.lang === 'th' ? 'th-TH-u-ca-gregory' : 'en-GB'
const n = (value, digits = 0) => Number.isFinite(value)
  ? new Intl.NumberFormat(lang(), { maximumFractionDigits: digits }).format(value) : '—'
const dt = (date, style) => new Intl.DateTimeFormat(lang(), { timeZone: 'UTC', ...style })
  .format(new Date(date + 'T00:00:00Z'))
const day = (date) => dt(date, { day: 'numeric', month: 'short' })
const month = (period) => dt(period.first, { month: 'short' })
const periodName = (period) => month(period) + (period.partial ? '*' : '')
const scale = (value, max) => Math.max(0, Math.min(100, (value / max) * 100))

function visibleDateWindow(data) {
  return `${day(data.from)} – ${dt(data.through, { day: 'numeric', month: 'short', year: 'numeric' })}`
}

function options(entries, chosen) {
  return Object.entries(entries).map(([key, label]) =>
    `<option value="${key}"${key === chosen ? ' selected' : ''}>${escapeHtml(Array.isArray(label) ? tr(...label) : label)}</option>`).join('')
}

function table(headings, rows) {
  return `<table class="ops-report-table"><thead><tr><th scope="col">${tr('ช่วงเวลา', 'Period')}</th>${headings.map(h => `<th scope="col">${h}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(([heading, ...cells]) => `<tr><th scope="row">${heading}</th>${cells.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`
}

function pmFigure(data, area) {
  const samples = data.periods.map(period => ({ period, ...period.air[area] }))
  const stations = samples[0]?.stations ?? 0
  if (!stations) return `<p>${tr('ไม่มีสถานีที่ผ่านเกณฑ์ครบทุกช่วงเวลาในกลุ่มนี้', 'No stations in this group qualified in every period.')}</p>`
  const highest = Math.max(...samples.map(row => row.q75))
  const upper = Math.max(10, Math.ceil(highest / 10) * 10)
  const ticks = Array.from({ length: 5 }, (_, i) => upper * i / 4)
  const dots = samples.map(({ period, median, q25, q75 }) =>
    `<div class="ops-report-col${period.partial ? ' is-partial' : ''}" style="--p50:${scale(median, upper)}%;--p25:${scale(q25, upper)}%;--p75:${scale(q75, upper)}%">
       <div class="ops-report-range"></div><b class="ops-report-dot"><span>${n(median, 1)}</span></b>
       <span class="ops-report-month">${periodName(period)}</span>
     </div>`).join('')
  const thin = stations < 10
    ? tr('กลุ่มตัวอย่างขนาดเล็ก ใช้อธิบายเฉพาะสถานีในกลุ่ม', 'Small sample. Interpret these results for the included stations.')
    : tr('ค่ากลางของค่าเฉลี่ยรายสถานี · ช่วงระหว่างเปอร์เซ็นไทล์ 25–75', 'Median of station means · range from the 25th to 75th percentile')
  return `<figure class="ops-report-figure">
    <figcaption><strong>${tr('ค่ากลาง PM2.5 รายช่วงเวลา', 'Median PM2.5 by period')}</strong><span>µg/m³</span></figcaption>
    <p class="ops-report-chart-key">${tr('จุดทึบ = เดือนเต็ม · จุดโปร่ง = บางส่วนของเดือน', 'Filled dots = full months · open dots = partial months')}</p>
    <div class="ops-report-plot" aria-hidden="true">
      ${ticks.map(tick => `<div class="ops-report-rule" style="--at:${scale(tick, upper)}%"><span>${n(tick, 1)}</span></div>`).join('')}
      <div class="ops-report-columns" style="--periods:${samples.length}">${dots}</div>
    </div>
    <p class="ops-report-caption">${n(stations)} ${tr('สถานีเดิมในทุกช่วง ·', 'matched stations ·')} ${thin}</p>
    <details class="ops-report-disclosure"><summary>${tr('ดูตัวเลขในกราฟ', 'View chart data')}</summary>
      ${table([tr('สถานี', 'Stations'), 'P25', tr('ค่ากลาง', 'Median'), 'P75'], samples.map(({ period, median, q25, q75 }) =>
        [periodName(period), n(stations), n(q25, 2), n(median, 2), n(q75, 2)]))}
    </details>
  </figure>`
}

function coverageFigure(data) {
  const peak = Math.max(1, ...data.days.map(row => row.reporting))
  const upper = Math.ceil(peak / 20) * 20
  const qualified = data.days.map(row => row.qualifying).sort((a, b) => a - b)
  const mid = (qualified.length - 1) / 2
  const typical = (qualified[Math.floor(mid)] + qualified[Math.ceil(mid)]) / 2
  const dates = data.periods.map(period => {
    const count = data.days.filter(row => row.date.startsWith(period.month)).length
    return `<span style="flex:${count}">${periodName(period)}</span>`
  }).join('')
  const bars = data.days.map(row =>
    `<span style="--seen:${scale(row.reporting, upper)}%;--qualified:${scale(row.qualifying, row.reporting || 1)}%"></span>`).join('')
  return `<figure class="ops-report-figure ops-report-coverage">
    <figcaption><strong>${tr('จำนวนสถานีที่รายงานในแต่ละวัน', 'Stations reporting each day')}</strong><span>${tr('สูงสุด', 'Peak')} ${n(peak)}</span></figcaption>
    <div class="ops-report-coverage-plot" aria-hidden="true">
      <div class="ops-report-coverage-scale">${[upper, upper / 2, 0].map(value => `<span>${n(value)}</span>`).join('')}</div>
      <div class="ops-report-bars" style="--days:${data.days.length}">${bars}</div>
      <div class="ops-report-months">${dates}</div>
    </div>
    <p class="ops-report-caption"><span class="ops-report-swatch"></span> ${tr('มีอย่างน้อย 18 ชั่วโมง', 'At least 18 hourly values')} <span class="ops-report-swatch muted"></span> ${tr('รายงานบางช่วงของวัน', 'Reported fewer hours')}</p>
    <p class="ops-report-caption">${tr(`ค่ากลางรายวันอยู่ที่ ${n(typical, 1)} สถานีที่มีข้อมูลอย่างน้อย 18 ชั่วโมง`,
      `On a median day, ${n(typical, 1)} stations recorded at least 18 hourly values.`)}</p>
    <details class="ops-report-disclosure"><summary>${tr('ดูข้อมูลครอบคลุมรายเดือน', 'View coverage by month')}</summary>
    ${table([tr('สถานี', 'Stations'), tr('จังหวัด', 'Provinces'), tr('ชั่วโมงสถานี', 'Station-hours')], data.periods.map(p =>
      [periodName(p), n(p.reportingStations), n(p.provinces), n(p.stationHours)]))}
    </details>
  </figure>`
}

function runFigure(data, source) {
  return `<figure class="ops-report-figure">
    <figcaption><strong>${tr('ผลการดึงข้อมูลที่บันทึกไว้', 'Recorded ingestion runs')}</strong><span>0–100%</span></figcaption>
    <ul class="ops-report-runs">${data.periods.map(period => {
      const run = period.runs[source]
      const completed = run ? (100 * run.ok / run.total) : null
      const added = run ? (100 * run.added / run.total) : null
      const label = run
        ? `${n(completed, 1)}% · ${n(run.ok)}/${n(run.total)} ${tr('สำเร็จ', 'succeeded')} · ${n(run.added)} ${tr('เพิ่มข้อมูล', 'added rows')}`
        : tr('ไม่มีบันทึกในช่วงนี้', 'No retained log for this period')
      return `<li><span>${periodName(period)}</span>
      <span class="run-track${run ? '' : ' no-log'}" style="--ok:${scale(completed, 100)}%;--added:${scale(added, 100)}%" aria-hidden="true"></span>
      <span class="run-value">${label}</span></li>`
    }).join('')}</ul>
    <p class="ops-report-caption"><span class="ops-report-swatch"></span> ${tr('สำเร็จและเพิ่มข้อมูล', 'Succeeded and added rows')} <span class="ops-report-swatch muted"></span> ${tr('สำเร็จแต่ไม่มีข้อมูลใหม่', 'Succeeded without new rows')}</p>
    <p class="ops-report-caption">${tr('เริ่มนับจาก', 'Log analysis starts on')} ${day(data.runFrom)}. ${tr('คิดจากงานที่บันทึกไว้ จึงใช้วัดเวลาที่ระบบออนไลน์หรือความสดของข้อมูลไม่ได้', 'The denominator is recorded runs. This measure cannot establish system uptime or observation freshness.')}</p>
  </figure>`
}

function render(host, data) {
  const first = data.periods.find(p => !p.partial && p.air.all.median !== null)
  const last = data.periods.findLast(p => !p.partial && p.air.all.median !== null)
  const cohort = first?.air.all.stations ?? 0
  const hours = data.periods.reduce((sum, period) => sum + period.stationHours, 0)
  const central = first?.air.central.stations ?? 0
  const comparable = first && last && first !== last
  const summary = comparable
    ? `${month(first)} ${n(first.air.all.median, 1)} → ${month(last)} ${n(last.air.all.median, 1)} µg/m³`
    : tr('ข้อมูลเดือนเต็มยังไม่เพียงพอ', 'Insufficient complete months')
  host.innerHTML = `<article class="ops-report">
    <div class="ops-report-intro">
      <p class="ops-report-kicker">${tr('รายงานจากระบบ AirDash', 'AirDash monitoring report')} <span>${visibleDateWindow(data)}</span></p>
      <h2>${tr('ฝุ่นและการเฝ้าระวังตลอด', 'Air quality across')} ${n(data.days.length)} ${tr('วัน', 'days')}</h2>
      <p>${tr('เปรียบเทียบสถานีเดิมในแต่ละเดือน แล้วดูว่าข้อมูลที่บันทึกได้ครอบคลุมเพียงใด',
        'Compare monthly PM2.5 at the same stations and see how much of the network reported.')}</p>
      <div class="ops-report-lead">
        <div><strong>${summary}</strong><span>${tr('ค่ากลางจากเดือนเต็มแรกถึงเดือนเต็มล่าสุด', 'Median from first to latest full month')}</span></div>
        <div><strong>${n(cohort)}</strong><span>${tr('สถานีที่ใช้เทียบ', 'matched stations')}</span></div>
        <div><strong>${n(hours)}</strong><span>${tr('ชั่วโมงสถานีจากทั้งเครือข่าย', 'station-hours across the network')}</span></div>
      </div>
      <nav aria-label="${tr('ในรายงานนี้', 'In this report')}">
        <button type="button" data-report-jump="report-air">${tr('ค่าฝุ่น', 'Air quality')}</button>
        <button type="button" data-report-jump="report-coverage">${tr('ความครอบคลุม', 'Coverage & ingestion')}</button>
        <button type="button" data-report-jump="report-download">${tr('ข้อมูลและวิธีวิเคราะห์', 'Data & methods')}</button>
      </nav>
    </div>
    <section aria-labelledby="report-air">
      <div class="ops-report-heading">
        <h3 id="report-air" tabindex="-1">${tr('ค่าฝุ่นเปลี่ยนอย่างไร', 'How PM2.5 changed')}</h3>
        <label>${tr('พื้นที่', 'Area')} <select data-report-region>${options(groups, region)}</select></label>
      </div>
      <div id="report-air-figure">${pmFigure(data, region)}</div>
      <p>${tr(`ในกลุ่มเปรียบเทียบมีสถานีภาคกลางและตะวันตก ${n(central)} จาก ${n(cohort)} แห่ง`,
        `Central and West account for ${n(central)} of the ${n(cohort)} matched stations.`)}
        ${tr('ตัวเลขสะท้อนสถานีกลุ่มนี้โดยให้น้ำหนักสถานีเท่ากัน การกระจายประชากรและความเสี่ยงต่อสุขภาพไม่ได้รวมอยู่ในสถิตินี้',
          'Each station has equal weight. The figures describe the reporting network. Population exposure requires a separate analysis.')}</p>
    </section>
    <section aria-labelledby="report-coverage">
      <h3 id="report-coverage" tabindex="-1">${tr('มีข้อมูลให้วิเคราะห์มากแค่ไหน', 'How much data did AirDash capture?')}</h3>
      ${coverageFigure(data)}
      <label class="ops-report-feed">${tr('แหล่งข้อมูล', 'Source')} <select data-report-feed>${options(feeds, feed)}</select></label>
      <div id="report-run-figure">${runFigure(data, feed)}</div>
    </section>
    <section aria-labelledby="report-download">
      <h3 id="report-download" tabindex="-1">${tr('ข้อมูลและวิธีวิเคราะห์', 'Data and methods')}</h3>
      <p>${tr('คำนวณจาก PM2.5 ของ Air4Thai ในสำเนาฐานข้อมูลวันที่', 'Air4Thai PM2.5 from the database snapshot dated')}
      ${dt(data.edition, { day: 'numeric', month: 'long', year: 'numeric' })}. ${tr('ใช้เวลาไทยทุกวัน',
        'Dates follow Bangkok time.')}</p>
      <ol class="ops-report-method">
        <li>${tr('เลือกหนึ่งค่าต่อสถานีต่อชั่วโมง โดยใช้ข้อมูลดิบเมื่อมีทั้งข้อมูลดิบและสรุปรายชั่วโมง',
          'Use one value per station-hour, preferring raw observations when both raw and hourly rollups are present.')}</li>
        <li>${tr('เฉลี่ยรายวันที่มีข้อมูลอย่างน้อย 18 ชั่วโมง กลุ่มเทียบใช้สถานีที่มีวันผ่านเกณฑ์อย่างน้อย 75% ในทุกช่วงที่แสดง',
          'Average days with at least 18 hours. The comparison includes stations with qualifying days on at least 75% of each displayed period.')}</li>
        <li>${tr('เฉลี่ยวันภายในแต่ละสถานี แล้วหาค่ากลางและช่วงเปอร์เซ็นไทล์ระหว่างสถานี ข้อมูลเดือนแรกและเดือนสุดท้ายเป็นบางส่วนของเดือน',
          'Average qualifying days within each station, then calculate percentiles across stations. The first and last periods contain partial months.')}</li>
      </ol>
      <div class="ops-report-links">
        <a href="${DATA}.csv" download>${tr('ดาวน์โหลดผลสรุป CSV', 'Download summary CSV')}</a>
        <a href="${DATA}.json" download>${tr('ดาวน์โหลดข้อมูลกราฟและบันทึก JSON', 'Download chart and run data JSON')}</a>
      </div>
    </section>
  </article>`
  host.querySelector('[data-report-region]').addEventListener('change', event => {
    region = event.target.value
    host.querySelector('#report-air-figure').innerHTML = pmFigure(data, region)
  })
  host.querySelector('[data-report-feed]').addEventListener('change', event => {
    feed = event.target.value
    host.querySelector('#report-run-figure').innerHTML = runFigure(data, feed)
  })
  for (const button of host.querySelectorAll('[data-report-jump]')) {
    button.addEventListener('click', () => {
      const section = document.getElementById(button.dataset.reportJump)
      section.focus({ preventScroll: true })
      section.scrollIntoView({ block: 'start' })
    })
  }
}

export function showOperationsReport(host) {
  if (!host) return
  if (report) { render(host, report); return }
  host.innerHTML = `<p class="ops-report-state" role="status">${tr('กำลังเปิดรายงานข้อมูลย้อนหลัง', 'Opening the historical report…')}</p>`
  if (pending) return
  pending = fetch(DATA + '.json', { signal: AbortSignal.timeout(10_000) }).then(async response => {
    if (!response.ok) throw new Error('Report unavailable')
    const data = await response.json()
    if (data.schema !== 1 || !data.periods?.length || !data.days?.length) throw new Error('Unknown report format')
    report = data
    render(host, report)
  }).catch(() => {
    host.innerHTML = `<div class="ops-report-state"><p role="status">${tr('เปิดรายงานย้อนหลังไม่ได้', 'The historical report is unavailable.')}</p>
      <button type="button">${tr('ลองอีกครั้ง', 'Retry')}</button></div>`
    host.querySelector('button').addEventListener('click', () => showOperationsReport(host), { once: true })
  }).finally(() => { pending = null })
}
