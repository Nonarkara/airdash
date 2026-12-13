import { showOperationsReport } from './operationsReport.js?v=2.4.148'
// Research Paper panel — renders the full bilingual academic paper inside
// the About overlay's "Research Paper" tab, with custom SVG infographics,
// the complete source catalog, citations, and CSV dataset download.
import { on, store, setLang } from '../state.js?v=2.4.148'
import { getJson } from '../cache.js?v=2.4.148'
import { escapeHtml } from '../fmt.js?v=2.4.148'
import { REGION_COUNTRIES, zoneLabel } from '../regional-places.js?v=2.4.148'
import { countryCoverage, coverageLabel } from '../regional-directory.js?v=2.4.148'

function tr(th, en) { return store.lang === 'th' ? th : en }

function sectionRegionalCoverage() {
  return `<section id="rp-regional">
    <h2>${tr('หลักฐานเอเชียตะวันออกเฉียงใต้','Southeast Asia evidence')}</h2>
    <p>${tr('AirDash เชื่อมต่อรายงาน PM2.5 จากไทยและสิงคโปร์ แผนที่ภูมิภาคแสดงข้อจำกัดของแหล่งข้อมูลแต่ละพื้นที่',
      'AirDash connects PM2.5 reports from Thailand and Singapore. Regional watch shows source coverage and gaps by place.')}</p>
    <p><a href="/region.html?view=text">${tr('เปิดมุมมองภูมิภาคแบบข้อความ','Open regional text view')}</a></p>
    <button type="button" data-check-regional>${tr('ตรวจเวลารายงานล่าสุด','Check latest regional report times')}</button>
    <div role="status" data-regional-report></div>
  </section>`
}

async function regionalResearchStatus(section){
  const button=section.querySelector('[data-check-regional]')
  const report=section.querySelector('[data-regional-report]')
  button.disabled=true
  try {
    const overview=await getJson('/api/region?view=haze-v1',60_000)
    const now=Date.now()
    report.innerHTML='<ul>'+Object.values(REGION_COUNTRIES).map(country=>{
      const result=countryCoverage(country,overview,now,'error')
      const at=result.newest && country.zone ? new Intl.DateTimeFormat(store.lang==='th'?'th-TH-u-ca-gregory':'en-GB',{
        timeZone:country.zone,day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23',
      }).format(new Date(result.newest))+' '+zoneLabel(country.zone,Date.parse(result.newest),false):''
      return `<li>${escapeHtml(country[store.lang]??country.en)} · ${escapeHtml(coverageLabel(result.state,tr))}${at?' · '+escapeHtml(at):''}</li>`
    }).join('')+'</ul>'
  }catch{
    report.textContent=tr('ยังตรวจข้อมูลภูมิภาคไม่ได้','Regional report times are unavailable.')
  }finally{button.disabled=false}
}

// ── SVG generators ──────────────────────────────────────────────────────────

function svgArchitecture() {
  const w = 760, h = 320
  const sources = [
    { y: 36, label: 'AIR4', sub: 'ground PM2.5', color: 'var(--aqi)' },
    { y: 70, label: 'RAIN', sub: 'rain gauges', color: 'var(--rain)' },
    { y: 104, label: 'OMET', sub: 'weather fc', color: 'var(--band-watch)' },
    { y: 138, label: 'CAMS', sub: 'PM2.5 forecast', color: 'var(--aqi)' },
    { y: 172, label: 'IMERG', sub: 'satellite rain', color: 'var(--rain)' },
    { y: 206, label: 'ONI', sub: 'ENSO', color: 'var(--band-elevated)' },
    { y: 240, label: 'NEWS', sub: 'RSS ฝุ่น/หมอกควัน', color: 'var(--ink-mid)' },
  ]
  let svg = `<svg viewBox="0 0 ${w} ${h}" class="research-svg" xmlns="http://www.w3.org/2000/svg">`
  // Source boxes
  for (const s of sources) {
    svg += `<rect x="10" y="${s.y}" width="110" height="26" fill="${s.color}" opacity="0.15" stroke="${s.color}" stroke-width="1"/>`
    svg += `<text x="18" y="${s.y + 12}" font-family="var(--font-num)" font-size="10" font-weight="700" fill="var(--ink)">${s.label}</text>`
    svg += `<text x="18" y="${s.y + 22}" font-family="var(--font-num)" font-size="8" fill="var(--ink-mid)">${s.sub}</text>`
    // Arrow to scheduler
    svg += `<line x1="120" y1="${s.y + 13}" x2="165" y2="160" stroke="var(--ink-low)" stroke-width="0.8" stroke-dasharray="2,2"/>`
  }
  // Scheduler
  svg += `<rect x="165" y="130" width="100" height="60" fill="var(--th-navy)" opacity="0.1" stroke="var(--th-navy)" stroke-width="1.5"/>`
  svg += `<text x="215" y="155" text-anchor="middle" font-family="var(--font-num)" font-size="10" font-weight="700" fill="var(--th-navy)">SCHEDULER</text>`
  svg += `<text x="215" y="170" text-anchor="middle" font-family="var(--font-num)" font-size="8" fill="var(--ink-mid)">timers · jitter</text>`
  svg += `<text x="215" y="180" text-anchor="middle" font-family="var(--font-num)" font-size="8" fill="var(--ink-mid)">backoff</text>`
  // Arrow to DB
  svg += `<line x1="265" y1="160" x2="310" y2="160" stroke="var(--th-navy)" stroke-width="1.5" marker-end="url(#arrowNavy)"/>`
  // SQLite WAL
  svg += `<rect x="310" y="125" width="100" height="70" fill="var(--dam)" opacity="0.1" stroke="var(--dam)" stroke-width="1.5"/>`
  svg += `<text x="360" y="148" text-anchor="middle" font-family="var(--font-num)" font-size="10" font-weight="700" fill="var(--dam)">SQLite</text>`
  svg += `<text x="360" y="162" text-anchor="middle" font-family="var(--font-num)" font-size="9" fill="var(--ink-mid)">WAL mode</text>`
  svg += `<text x="360" y="175" text-anchor="middle" font-family="var(--font-num)" font-size="8" fill="var(--ink-mid)">readings +</text>`
  svg += `<text x="360" y="186" text-anchor="middle" font-family="var(--font-num)" font-size="8" fill="var(--ink-mid)">hourly rollups</text>`
  // Arrow to bus
  svg += `<line x1="410" y1="160" x2="450" y2="160" stroke="var(--dam)" stroke-width="1.5" marker-end="url(#arrowDam)"/>`
  // Bus
  svg += `<rect x="450" y="130" width="90" height="60" fill="var(--band-elevated)" opacity="0.1" stroke="var(--band-elevated)" stroke-width="1.5"/>`
  svg += `<text x="495" y="155" text-anchor="middle" font-family="var(--font-num)" font-size="10" font-weight="700" fill="var(--band-elevated)">EVENT BUS</text>`
  svg += `<text x="495" y="170" text-anchor="middle" font-family="var(--font-num)" font-size="8" fill="var(--ink-mid)">SSE fanout</text>`
  svg += `<text x="495" y="180" text-anchor="middle" font-family="var(--font-num)" font-size="8" fill="var(--ink-mid)">+ events log</text>`
  // Arrow to API
  svg += `<line x1="540" y1="160" x2="580" y2="160" stroke="var(--band-elevated)" stroke-width="1.5" marker-end="url(#arrowOrange)"/>`
  // API
  svg += `<rect x="580" y="130" width="90" height="60" fill="var(--th-navy)" opacity="0.1" stroke="var(--th-navy)" stroke-width="1.5"/>`
  svg += `<text x="625" y="155" text-anchor="middle" font-family="var(--font-num)" font-size="10" font-weight="700" fill="var(--th-navy)">HTTP API</text>`
  svg += `<text x="625" y="170" text-anchor="middle" font-family="var(--font-num)" font-size="8" fill="var(--ink-mid)">JSON + SSE</text>`
  svg += `<text x="625" y="180" text-anchor="middle" font-family="var(--font-num)" font-size="8" fill="var(--ink-mid)">+ RAG chat</text>`
  // Arrow to dashboard
  svg += `<line x1="670" y1="160" x2="710" y2="160" stroke="var(--th-navy)" stroke-width="1.5" marker-end="url(#arrowNavy)"/>`
  // Dashboard
  svg += `<rect x="710" y="125" width="40" height="70" fill="var(--th-red)" opacity="0.1" stroke="var(--th-red)" stroke-width="1.5"/>`
  svg += `<text x="730" y="155" text-anchor="middle" font-family="var(--font-num)" font-size="9" font-weight="700" fill="var(--th-red)">DASH</text>`
  svg += `<text x="730" y="168" text-anchor="middle" font-family="var(--font-num)" font-size="9" font-weight="700" fill="var(--th-red)">BOARD</text>`
  // Retention note
  svg += `<text x="360" y="250" text-anchor="middle" font-family="var(--font-num)" font-size="9" fill="var(--ink-low)">raw → 90 days → hourly rollups (permanent)</text>`
  // Markers
  svg += `<defs>
    <marker id="arrowNavy" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto"><polygon points="0,0 6,3 0,6" fill="var(--th-navy)"/></marker>
    <marker id="arrowDam" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto"><polygon points="0,0 6,3 0,6" fill="var(--dam)"/></marker>
    <marker id="arrowOrange" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto"><polygon points="0,0 6,3 0,6" fill="var(--band-elevated)"/></marker>
  </defs>`
  svg += `</svg>`
  return svg
}

function svgScoreFormula() {
  const w = 600, h = 100
  let svg = `<svg viewBox="0 0 ${w} ${h}" class="research-svg" xmlns="http://www.w3.org/2000/svg">`
  // PM2.5 40%
  svg += `<rect x="10" y="20" width="224" height="50" fill="var(--aqi)" opacity="0.15" stroke="var(--aqi)" stroke-width="1"/>`
  svg += `<text x="122" y="42" text-anchor="middle" font-family="var(--font-num)" font-size="14" font-weight="700" fill="var(--aqi)">PM2.5 40%</text>`
  svg += `<text x="122" y="58" text-anchor="middle" font-family="var(--font-num)" font-size="9" fill="var(--ink-mid)">worst fresh station (3h)</text>`
  // Forecast 20%
  svg += `<rect x="242" y="20" width="116" height="50" fill="var(--band-elevated)" opacity="0.15" stroke="var(--band-elevated)" stroke-width="1"/>`
  svg += `<text x="300" y="42" text-anchor="middle" font-family="var(--font-num)" font-size="13" font-weight="700" fill="var(--band-elevated)">FC 20%</text>`
  svg += `<text x="300" y="58" text-anchor="middle" font-family="var(--font-num)" font-size="9" fill="var(--ink-mid)">CAMS pm25 24/48h</text>`
  // Trend 15%
  svg += `<rect x="366" y="20" width="86" height="50" fill="var(--band-watch)" opacity="0.2" stroke="var(--band-watch)" stroke-width="1"/>`
  svg += `<text x="409" y="42" text-anchor="middle" font-family="var(--font-num)" font-size="12" font-weight="700" fill="var(--band-elevated)">TREND 15%</text>`
  svg += `<text x="409" y="58" text-anchor="middle" font-family="var(--font-num)" font-size="8" fill="var(--ink-mid)">6h PM2.5 rise</text>`
  // Stagnation 15%
  svg += `<rect x="460" y="20" width="86" height="50" fill="var(--band-high)" opacity="0.15" stroke="var(--band-high)" stroke-width="1"/>`
  svg += `<text x="503" y="42" text-anchor="middle" font-family="var(--font-num)" font-size="11" font-weight="700" fill="var(--band-high)">STAG 15%</text>`
  svg += `<text x="503" y="58" text-anchor="middle" font-family="var(--font-num)" font-size="7.5" fill="var(--ink-mid)">wind + dry air</text>`
  // Pollutants 10%
  svg += `<rect x="554" y="20" width="40" height="50" fill="var(--ink-mid)" opacity="0.12" stroke="var(--ink-mid)" stroke-width="1"/>`
  svg += `<text x="574" y="42" text-anchor="middle" font-family="var(--font-num)" font-size="9" font-weight="700" fill="var(--ink-mid)">POL 10%</text>`
  svg += `<text x="574" y="58" text-anchor="middle" font-family="var(--font-num)" font-size="7" fill="var(--ink-mid)">pm10·o3·no2</text>`
  // = sign
  svg += `<text x="300" y="90" text-anchor="middle" font-family="var(--font-num)" font-size="10.5" fill="var(--ink-mid)">score = 0.40·pm25 + 0.10·pollutants + 0.15·trend + 0.20·forecast + 0.15·stagnation → round(0–100)</text>`
  svg += `</svg>`
  return svg
}

function svgRiskBands() {
  const w = 600, h = 50
  let svg = `<svg viewBox="0 0 ${w} ${h}" class="research-svg" xmlns="http://www.w3.org/2000/svg">`
  const bands = [
    { x: 10, w: 120, c: 'var(--band-normal)', label: 'NORMAL', range: '0–19' },
    { x: 140, w: 140, c: 'var(--band-watch)', label: 'WATCH', range: '20–44' },
    { x: 290, w: 140, c: 'var(--band-elevated)', label: 'ELEVATED', range: '45–69' },
    { x: 440, w: 150, c: 'var(--band-high)', label: 'CRITICAL', range: '70–100' },
  ]
  for (const b of bands) {
    svg += `<rect x="${b.x}" y="8" width="${b.w}" height="28" fill="${b.c}" opacity="0.2" stroke="${b.c}" stroke-width="1.5"/>`
    svg += `<text x="${b.x + b.w / 2}" y="24" text-anchor="middle" font-family="var(--font-num)" font-size="11" font-weight="700" fill="${b.c}">${b.label}</text>`
    svg += `<text x="${b.x + b.w / 2}" y="36" text-anchor="middle" font-family="var(--font-num)" font-size="8" fill="var(--ink-mid)">${b.range}</text>`
  }
  svg += `</svg>`
  return svg
}

function svgWashout() {
  const w = 760, h = 190
  let svg = `<svg viewBox="0 0 ${w} ${h}" class="research-svg" xmlns="http://www.w3.org/2000/svg">`
  // Rain-relief steps: forecast mm → % of PM2.5 scrubbed out (wet deposition).
  const steps = [
    { x: 40,  label: '<1 mm',    relief: '0%',  c: 'var(--ink-low)' },
    { x: 190, label: '1–5 mm',   relief: '8%',  c: 'var(--rain)' },
    { x: 340, label: '5–15 mm',  relief: '20%', c: 'var(--rain)' },
    { x: 490, label: '15–35 mm', relief: '30%', c: 'var(--th-navy)' },
    { x: 640, label: '>35 mm',   relief: '40%', c: 'var(--th-navy)' },
  ]
  let prev = null
  for (const s of steps) {
    svg += `<rect x="${s.x}" y="40" width="100" height="46" fill="${s.c}" opacity="0.12" stroke="${s.c}" stroke-width="1.5"/>`
    svg += `<text x="${s.x + 50}" y="58" text-anchor="middle" font-family="var(--font-num)" font-size="10" font-weight="700" fill="${s.c}">${s.label}</text>`
    svg += `<text x="${s.x + 50}" y="76" text-anchor="middle" font-family="var(--font-num)" font-size="13" font-weight="700" fill="var(--ink)">−${s.relief}</text>`
    if (prev !== null) {
      svg += `<line x1="${prev + 100}" y1="63" x2="${s.x}" y2="63" stroke="var(--ink-low)" stroke-width="1" marker-end="url(#arrWash)"/>`
    }
    prev = s.x
  }
  svg += `<text x="380" y="24" text-anchor="middle" font-family="var(--font-num)" font-size="10" font-weight="700" fill="var(--th-navy)">${'ฝนพยากรณ์ 24 ชม. → % PM2.5 ที่ถูกชะล้าง (wet deposition)'}</text>`
  svg += `<text x="380" y="120" text-anchor="middle" font-family="var(--font-num)" font-size="10" fill="var(--ink-mid)">expected_relief = relief × P(rain) · projected_pm25 = pm25 × (1 − relief/100)</text>`
  svg += `<text x="380" y="140" text-anchor="middle" font-family="var(--font-num)" font-size="9" fill="var(--ink-low)">band: strong ≥15mm ∧ prob ≥60% · moderate ≥5mm ∧ ≥40% · light ≥1mm ∧ ≥25% · else none</text>`
  svg += `<text x="380" y="160" text-anchor="middle" font-family="var(--font-num)" font-size="9" fill="var(--ink-low)">helps_dust = pm25 > 25 µg/m³ ∧ band ∈ {moderate, strong}</text>`
  svg += `<defs><marker id="arrWash" markerWidth="5" markerHeight="5" refX="4" refY="2.5" orient="auto"><polygon points="0,0 5,2.5 0,5" fill="var(--ink-low)"/></marker></defs>`
  svg += `</svg>`
  return svg
}

function svgAqiBreakpoints() {
  const w = 600, h = 60
  let svg = `<svg viewBox="0 0 ${w} ${h}" class="research-svg" xmlns="http://www.w3.org/2000/svg">`
  const segs = [
    { x: 10, w: 100, c: 'var(--band-normal)', label: '0–15', sub: 'ดีมาก' },
    { x: 110, w: 100, c: '#8BB174', label: '15–25', sub: 'ดี' },
    { x: 210, w: 120, c: 'var(--band-watch)', label: '25–37.5', sub: 'ปานกลาง' },
    { x: 330, w: 130, c: 'var(--band-elevated)', label: '37.5–75', sub: 'เริ่มมีผลต่อสุขภาพ' },
    { x: 460, w: 130, c: 'var(--band-high)', label: '≥75', sub: 'มีผลต่อสุขภาพ' },
  ]
  for (const s of segs) {
    svg += `<rect x="${s.x}" y="10" width="${s.w}" height="28" fill="${s.c}" opacity="0.25" stroke="${s.c}" stroke-width="1.5"/>`
    svg += `<text x="${s.x + s.w / 2}" y="26" text-anchor="middle" font-family="var(--font-num)" font-size="10" font-weight="700" fill="var(--ink)">${s.label}</text>`
    svg += `<text x="${s.x + s.w / 2}" y="50" text-anchor="middle" font-family="var(--font-num)" font-size="8" fill="var(--ink-mid)">${s.sub}</text>`
  }
  svg += `</svg>`
  return svg
}

function svgEnso() {
  const w = 500, h = 80
  let svg = `<svg viewBox="0 0 ${w} ${h}" class="research-svg" xmlns="http://www.w3.org/2000/svg">`
  // La Niña
  svg += `<rect x="20" y="15" width="140" height="50" fill="#0039A6" opacity="0.12" stroke="#0039A6" stroke-width="1.5"/>`
  svg += `<text x="90" y="35" text-anchor="middle" font-family="var(--font-num)" font-size="12" font-weight="700" fill="#0039A6">LA NIÑA</text>`
  svg += `<text x="90" y="50" text-anchor="middle" font-family="var(--font-num)" font-size="8" fill="var(--ink-mid)">ONI ≤ −0.5</text>`
  svg += `<text x="90" y="60" text-anchor="middle" font-family="var(--font-num)" font-size="8" fill="var(--ink-mid)">↑ washout rain</text>`
  // Neutral
  svg += `<rect x="180" y="15" width="140" height="50" fill="var(--ink-low)" opacity="0.12" stroke="var(--ink-low)" stroke-width="1.5"/>`
  svg += `<text x="250" y="35" text-anchor="middle" font-family="var(--font-num)" font-size="12" font-weight="700" fill="var(--ink-mid)">NEUTRAL</text>`
  svg += `<text x="250" y="50" text-anchor="middle" font-family="var(--font-num)" font-size="8" fill="var(--ink-low)">−0.5 < ONI < +0.5</text>`
  svg += `<text x="250" y="60" text-anchor="middle" font-family="var(--font-num)" font-size="8" fill="var(--ink-low)">baseline</text>`
  // El Niño
  svg += `<rect x="340" y="15" width="140" height="50" fill="#E86A10" opacity="0.12" stroke="#E86A10" stroke-width="1.5"/>`
  svg += `<text x="410" y="35" text-anchor="middle" font-family="var(--font-num)" font-size="12" font-weight="700" fill="#E86A10">EL NIÑO</text>`
  svg += `<text x="410" y="50" text-anchor="middle" font-family="var(--font-num)" font-size="8" fill="var(--ink-mid)">ONI ≥ +0.5</text>`
  svg += `<text x="410" y="60" text-anchor="middle" font-family="var(--font-num)" font-size="8" fill="var(--ink-mid)">drier → worse haze</text>`
  svg += `</svg>`
  return svg
}

function svgRetention() {
  const w = 600, h = 120
  let svg = `<svg viewBox="0 0 ${w} ${h}" class="research-svg" xmlns="http://www.w3.org/2000/svg">`
  // Raw readings
  svg += `<rect x="10" y="30" width="130" height="50" fill="var(--band-elevated)" opacity="0.1" stroke="var(--band-elevated)"/>`
  svg += `<text x="75" y="50" text-anchor="middle" font-family="var(--font-num)" font-size="10" font-weight="700" fill="var(--band-elevated)">RAW READINGS</text>`
  svg += `<text x="75" y="65" text-anchor="middle" font-family="var(--font-num)" font-size="9" fill="var(--ink-mid)">~2–3 GB</text>`
  svg += `<text x="75" y="75" text-anchor="middle" font-family="var(--font-num)" font-size="9" fill="var(--ink-mid)">retained 90 days</text>`
  // Arrow
  svg += `<line x1="140" y1="55" x2="195" y2="55" stroke="var(--th-navy)" stroke-width="1.5" marker-end="url(#arrR)"/>`
  svg += `<text x="167" y="48" text-anchor="middle" font-family="var(--font-num)" font-size="8" fill="var(--ink-low)">nightly</text>`
  // Hourly rollups
  svg += `<rect x="195" y="30" width="140" height="50" fill="var(--dam)" opacity="0.1" stroke="var(--dam)"/>`
  svg += `<text x="265" y="50" text-anchor="middle" font-family="var(--font-num)" font-size="10" font-weight="700" fill="var(--dam)">HOURLY ROLLUPS</text>`
  svg += `<text x="265" y="65" text-anchor="middle" font-family="var(--font-num)" font-size="9" fill="var(--ink-mid)">min/max/avg</text>`
  svg += `<text x="265" y="75" text-anchor="middle" font-family="var(--font-num)" font-size="9" fill="var(--ink-mid)">PERMANENT</text>`
  // Arrow
  svg += `<line x1="335" y1="55" x2="390" y2="55" stroke="var(--dam)" stroke-width="1.5" marker-end="url(#arrR)"/>`
  // Events log
  svg += `<rect x="390" y="30" width="120" height="50" fill="var(--th-navy)" opacity="0.1" stroke="var(--th-navy)"/>`
  svg += `<text x="450" y="50" text-anchor="middle" font-family="var(--font-num)" font-size="10" font-weight="700" fill="var(--th-navy)">EVENTS LOG</text>`
  svg += `<text x="450" y="65" text-anchor="middle" font-family="var(--font-num)" font-size="9" fill="var(--ink-mid)">auditable</text>`
  svg += `<text x="450" y="75" text-anchor="middle" font-family="var(--font-num)" font-size="9" fill="var(--ink-mid)">replay</text>`
  // Arrow to export
  svg += `<line x1="510" y1="55" x2="555" y2="55" stroke="var(--th-navy)" stroke-width="1.5" marker-end="url(#arrR)"/>`
  // Export
  svg += `<rect x="555" y="35" width="35" height="40" fill="var(--th-red)" opacity="0.1" stroke="var(--th-red)"/>`
  svg += `<text x="572" y="55" text-anchor="middle" font-family="var(--font-num)" font-size="8" font-weight="700" fill="var(--th-red)">CSV</text>`
  svg += `<text x="572" y="67" text-anchor="middle" font-family="var(--font-num)" font-size="7" fill="var(--ink-mid)">↓</text>`
  svg += `<defs><marker id="arrR" markerWidth="5" markerHeight="5" refX="4" refY="2.5" orient="auto"><polygon points="0,0 5,2.5 0,5" fill="var(--th-navy)"/></marker></defs>`
  svg += `</svg>`
  return svg
}

// ── §10 figures — what the accumulated record actually shows ────────────────
// Three charts drawn from live aggregates, not from prose. Each one exists
// because the raw table behind it is too large to eyeball: 611k observations,
// 45k alerts, 5.7k stations. Axis choices are stated in the caption wherever
// they are not the obvious one (the diurnal axis does not start at zero).

function svgDiurnal(hourly, peak) {
  const pts = (Array.isArray(hourly) ? hourly : [])
    .filter((h) => Number.isFinite(h.hour) && Number.isFinite(h.avg))
    .sort((a, b) => a.hour - b.hour)
  if (pts.length < 8) return ''
  const w = 760, h = 250, ml = 54, mr = 16, mt = 18, mb = 44
  const lo = 0
  const hi = Math.max(Math.ceil(Math.max(...pts.map((p) => p.avg)) + 1), 40)
  const X = (hr) => ml + (hr / 23) * (w - ml - mr)
  const Y = (v) => h - mb - ((v - lo) / (hi - lo)) * (h - mt - mb)
  let s = `<svg viewBox="0 0 ${w} ${h}" class="research-svg" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${tr(
    'กราฟเส้น: ค่าเฉลี่ย PM2.5 รายชั่วโมงของประเทศ',
    'Line chart: national mean PM2.5 by hour of day'
  )}">`
  // The 24-hour standard (PCD 2023) sits above the national mean every hour;
  // drawing it is the honest way to show the mean alone never crosses it.
  const std = 37.5
  if (std >= lo && std <= hi) {
    s += `<line x1="${ml}" y1="${Y(std)}" x2="${w - mr}" y2="${Y(std)}" stroke="var(--band-watch)" stroke-width="1.2" stroke-dasharray="4,3"/>`
    s += `<text x="${w - mr}" y="${Y(std) - 6}" text-anchor="end" font-family="var(--font-num)" font-size="9.5" fill="var(--ink)">${tr('อ้างอิง 24 ชม. ไทย 37.5 µg/m³', 'Thai 24-h reference 37.5 µg/m³')}</text>`
  }
  // Shade exactly the API's three-hour window, including midnight wrap.
  if (peak && Number.isInteger(peak.start) && peak.start >= 0 && peak.start < 24) {
    for (let i = 0; i < 3; i++) {
      const hr = (peak.start + i) % 24
      const left = X(Math.max(0, hr - 0.5)), right = X(Math.min(23, hr + 0.5))
      s += `<rect x="${left}" y="${mt}" width="${right-left}" height="${h-mt-mb}" fill="var(--well-dim)" opacity="0.85"/>`
    }
  }
  for (let v = lo; v <= hi; v += Math.max(5, Math.ceil(hi / 8 / 5) * 5)) {
    s += `<line x1="${ml}" y1="${Y(v)}" x2="${w - mr}" y2="${Y(v)}" stroke="var(--rule)" stroke-width="1"/>`
    s += `<text x="${ml - 8}" y="${Y(v) + 3}" text-anchor="end" font-family="var(--font-num)" font-size="10" fill="var(--ink-mid)">${v}</text>`
  }
  for (let hr = 0; hr <= 23; hr += 3) {
    s += `<text x="${X(hr)}" y="${h - mb + 16}" text-anchor="middle" font-family="var(--font-num)" font-size="10" fill="var(--ink-mid)">${String(hr).padStart(2, '0')}</text>`
  }
  s += `<polyline fill="none" stroke="var(--th-navy)" stroke-width="2" points="${pts.map((p) => `${X(p.hour)},${Y(p.avg)}`).join(' ')}"/>`
  for (const p of pts) {
    s += `<circle cx="${X(p.hour)}" cy="${Y(p.avg)}" r="2.6" fill="var(--th-navy)"><title>${String(p.hour).padStart(2, '0')}:00 · ${p.avg} µg/m³</title></circle>`
  }
  s += `<text x="${(ml + w - mr) / 2}" y="${h - 8}" text-anchor="middle" font-family="var(--font-num)" font-size="10" fill="var(--ink-mid)">${tr('ชั่วโมง (เวลาไทย)', 'hour (ICT)')}</text>`
  s += `<text x="14" y="${(mt + h - mb) / 2}" text-anchor="middle" font-family="var(--font-num)" font-size="10" fill="var(--ink-mid)" transform="rotate(-90 14 ${(mt + h - mb) / 2})">PM2.5 µg/m³</text>`
  s += `</svg>`
  return s
}

function svgRegionMonths(regions) {
  const rows = (Array.isArray(regions) ? regions : [])
    .map((r) => ({
      label: r.label_en ?? r.region,
      pts: (Array.isArray(r.monthly) ? r.monthly : [])
        .filter((m) => Number.isFinite(m.month) && Number.isFinite(m.avg))
        .sort((a, b) => a.month - b.month),
    }))
    .filter((r) => r.pts.length >= 2)
  if (!rows.length) return ''
  const months = [...new Set(rows.flatMap((r) => r.pts.map((p) => p.month)))].sort((a, b) => a - b)
  const maxV = Math.max(...rows.flatMap((r) => r.pts.map((p) => p.avg)))
  const hi = Math.max(10, Math.ceil(maxV / 10) * 10)
  const w = 760, h = 330, ml = 50, mr = 30, mt = 16, mb = 82
  const X = (m) => ml + ((m - months[0]) / Math.max(1, months[months.length - 1] - months[0])) * (w - ml - mr)
  const Y = (v) => h - mb - (v / hi) * (h - mt - mb)
  const ink = ['var(--th-red)', 'var(--band-elevated)', 'var(--rain)', 'var(--band-watch)', 'var(--dam)', 'var(--aqi)']
  let s = `<svg viewBox="0 0 ${w} ${h}" class="research-svg" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${tr(
    'กราฟเส้นหลายเส้น: ค่าเฉลี่ย PM2.5 รายเดือนของแต่ละภาค',
    'Multi-line chart: monthly mean PM2.5 by region'
  )}">`
  for (let v = 0; v <= hi; v += 10) {
    s += `<line x1="${ml}" y1="${Y(v)}" x2="${w - mr}" y2="${Y(v)}" stroke="var(--rule)" stroke-width="1"/>`
    s += `<text x="${ml - 8}" y="${Y(v) + 3}" text-anchor="end" font-family="var(--font-num)" font-size="10" fill="var(--ink-mid)">${v}</text>`
  }
  for (const m of months) {
    s += `<text x="${X(m)}" y="${h - mb + 16}" text-anchor="middle" font-family="var(--font-num)" font-size="10" fill="var(--ink-mid)">${m}</text>`
  }
  rows.forEach((r, i) => {
    const c = ink[i % ink.length]
    s += `<polyline fill="none" stroke="${c}" stroke-width="1.8" points="${r.pts.map((p) => `${X(p.month)},${Y(p.avg)}`).join(' ')}"/>`
    for (const p of r.pts) s += `<circle cx="${X(p.month)}" cy="${Y(p.avg)}" r="2.4" fill="${c}"><title>${escapeHtml(String(r.label))} · ${p.month} · ${p.avg} µg/m³</title></circle>`
    const lx = ml + (i % 3) * 225, ly = h - 28 + Math.floor(i / 3) * 17
    s += `<line x1="${lx}" y1="${ly-3}" x2="${lx+18}" y2="${ly-3}" stroke="${c}" stroke-width="3"/>`
    s += `<text x="${lx+24}" y="${ly}" font-family="var(--font-num)" font-size="11" fill="var(--ink)">${escapeHtml(String(r.label))}</text>`
  })
  s += `<text x="${(ml + w - mr) / 2}" y="${h - mb + 36}" text-anchor="middle" font-family="var(--font-num)" font-size="10" fill="var(--ink-mid)">${tr('เดือน', 'month')}</text>`
  s += `<text x="14" y="${(mt + h - mb) / 2}" text-anchor="middle" font-family="var(--font-num)" font-size="10" fill="var(--ink-mid)" transform="rotate(-90 14 ${(mt + h - mb) / 2})">PM2.5 µg/m³</text>`
  s += `</svg>`
  return s
}

function svgAlertLedger(byRule) {
  // washout_rain is ${rainPct} of every alert the system has ever raised. Plotting
  // it on the same axis as the rest would flatten them to nothing, so it is
  // left off the bars and named in the caption instead.
  const rows = (Array.isArray(byRule) ? byRule : [])
    .filter((r) => r.rule !== 'washout_rain' && Number.isFinite(r.n))
    .sort((a, b) => b.n - a.n)
  if (!rows.length) return ''
  const max = Math.max(1, ...rows.map((r) => r.n))
  const w = 760, rowH = 34, ml = 210, mr = 90
  const h = rows.length * rowH + 34
  const barW = w - ml - mr
  let s = `<svg viewBox="0 0 ${w} ${h}" class="research-svg" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${tr(
    'กราฟแท่งแนวนอน: จำนวนการแจ้งเตือนตามกฎ',
    'Horizontal bar chart: alert counts by rule'
  )}">`
  const ink = ['var(--th-navy)', 'var(--rain)', 'var(--band-watch)', 'var(--band-elevated)', 'var(--dam)', 'var(--ink-mid)']
  rows.forEach((r, i) => {
    const y = 10 + i * rowH
    const bw = (r.n / max) * barW
    const c = ink[i % ink.length]
    s += `<text x="${ml - 10}" y="${y + 15}" text-anchor="end" font-family="var(--font-num)" font-size="11" font-weight="700" fill="var(--ink)">${escapeHtml(r.rule)}</text>`
    s += `<rect x="${ml}" y="${y + 4}" width="${bw}" height="17" fill="${c}" opacity="0.85"/>`
    s += `<text x="${ml + bw + 8}" y="${y + 17}" font-family="var(--font-num)" font-size="11" font-weight="700" fill="var(--ink)">${r.n.toLocaleString('en-US')}</text>`
  })
  s += `</svg>`
  return s
}

function svgNetwork(summary) {
  const total = summary?.total_stations
  const stale = summary?.stale
  if (!Number.isFinite(total) || total <= 0 || !Number.isFinite(stale) || stale < 0 || stale > total) return ''
  const ok = Math.max(0, total - (Number.isFinite(stale) ? stale : 0))
  const w = 760, h = 78, ml = 10, mr = 10
  const barW = w - ml - mr
  const okW = (ok / total) * barW
  let s = `<svg viewBox="0 0 ${w} ${h}" class="research-svg" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${tr(
    'แถบสแต็ก: สัดส่วนสถานีที่ยังรายงานเทียบกับสถานีที่เงียบ',
    'Stacked bar: reporting stations against silent ones'
  )}">`
  s += `<rect x="${ml}" y="10" width="${okW}" height="30" fill="var(--band-normal)" opacity="0.85"/>`
  s += `<rect x="${ml + okW}" y="10" width="${barW - okW}" height="30" fill="var(--dam)" opacity="0.55"/>`
  s += `<text x="${ml + 10}" y="30" font-family="var(--font-num)" font-size="11" font-weight="700" fill="var(--ink-inv)">${tr('ยังรายงาน', 'reporting')} ${ok.toLocaleString('en-US')}</text>`
  s += `<text x="${w - mr - 10}" y="30" text-anchor="end" font-family="var(--font-num)" font-size="11" font-weight="700" fill="var(--ink)">${tr('เงียบ', 'silent')} ${stale.toLocaleString('en-US')}</text>`
  s += `<text x="${ml}" y="58" font-family="var(--font-num)" font-size="10" fill="var(--ink-mid)">${tr('ทั้งหมด', 'total')} ${total.toLocaleString('en-US')}</text>`
  s += `<text x="${w - mr}" y="58" text-anchor="end" font-family="var(--font-num)" font-size="10" fill="var(--ink-mid)">${tr('คงที่ / ค่าผิดปกติ / ไม่ตรงกัน', 'flatline / outlier / mismatch')} ${['flatline', 'outlier', 'mismatch'].map(k => Number.isFinite(summary[k]) ? summary[k].toLocaleString('en-US') : '—').join(' · ')}</text>`
  s += `</svg>`
  return s
}

// ── Content sections ────────────────────────────────────────────────────────

function sectionHero() {
  return `
    <div class="rp-hero">
      <div class="rp-hero-eyebrow">RESEARCH & METHODS · 2026-10-21</div>
      <h1 class="rp-hero-title">${tr('จากข้อมูลดิบ สู่การเฝ้าระวัง', 'From raw data to public watch')}</h1>
      <p class="rp-deck">${tr('AirDash 3.0 · หลักฐาน วิธีคำนวณ และข้อจำกัด', 'AirDash 3.0 · Evidence, methods and limits')}</p>
      <figure class="rp-evidence-flow">
        <figcaption>${tr('อ่านข้อมูลอย่างไร ก่อนตัดสินใจ', 'How evidence informs a decision')}</figcaption>
        <ol>
          <li><strong>${tr('01 · รับข้อมูล', '01 · Observe')}</strong><span>${tr('สถานีวัดฝุ่น · จุดความร้อนดาวเทียม · ลม · ฝน', 'PM stations · satellite hotspots · wind · rain')}</span><small>${tr('ค่าตรวจวัดและค่าพยากรณ์เป็นคนละหลักฐาน', 'Measurements and forecasts are different evidence')}</small></li>
          <li><strong>${tr('02 · ตรวจและตีความ', '02 · Check & interpret')}</strong><span>${tr('เวลา · พิกัด · ความครบถ้วน · แบบจำลอง', 'Time · location · coverage · models')}</span><small>${tr('การพัดพาเป็นแนวโน้ม ไม่ใช่เวลาเดินทางที่แน่นอน', 'Transport indicates a tendency, not an exact arrival time')}</small></li>
          <li><strong>${tr('03 · ใช้เฝ้าระวัง', '03 · Keep watch')}</strong><span>${tr('สภาพปัจจุบัน · แนวโน้ม · พื้นที่ควรติดตาม', 'Current conditions · outlook · areas to watch')}</span><small>${tr('คะแนนวิจัยไม่ใช่ค่าความเข้มข้นหรือดัชนีทางคลินิก', 'Research scores are not concentrations or clinical indices')}</small></li>
        </ol>
      </figure>
      <div class="rp-hero-meta">
        <div><strong>Dr Non Arkaraprasertkul</strong> · ดร.นน อัครประเสริฐกุล</div>
        <div>Senior Expert, Smart City Promotion Department · depa</div>
        <div><code>non.ar@depa.or.th</code> · <a href="https://smartcitythailand.or.th" target="_blank" rel="noopener">smartcitythailand.or.th</a></div>
      </div>
      <div class="rp-abstract">
        <p>${tr("เอกสารนี้อธิบายแหล่งข้อมูล วิธีคำนวณ และข้อจำกัดของระบบเฝ้าระวังอากาศและน้ำท่วม แยกค่าตรวจวัด ค่าพยากรณ์ และคะแนนวิจัยออกจากกัน ข้อมูลที่ขาดหรือเก่าไม่ใช่หลักฐานว่าปลอดภัย", "This paper explains the sources, calculations and limits behind air and flood watch. Measurements, forecasts and research scores are distinguished. Missing or stale data is not evidence of safety.")}</p>
      </div>
    </div>`
}

function sectionWhatsNew() {
  // Unnumbered generation note between the hero and the Introduction —
  // deliberately outside the numbered flow so the paper's section
  // numbering (§1 Why … §N) survives untouched. Every row is a shipped,
  // verifiable change (CHANGELOG.md carries the full engineering log);
  // nothing here is roadmap.
  const row = (topic, v1, v2) => `
    <tr>
      <td><strong>${topic}</strong></td>
      <td>${v1}</td>
      <td>${v2}</td>
    </tr>`
  return `
    <section class="rp-section rp-section-v2">
      <h2 data-th="AirDash 2.0 — อะไรเปลี่ยนไปจากรุ่น 1.0" data-en="AirDash 2.0 — What Changed Since 1.0">
        ${tr('AirDash 2.0 — อะไรเปลี่ยนไปจากรุ่น 1.0', 'AirDash 2.0 — What Changed Since 1.0')}
      </h2>

      <p data-th="รุ่น 1.0 คือแดชบอร์ดเฝ้าระวังที่พอร์ตจากโครงสร้าง FloodDash — แสดงค่าฝุ่นสดและดัชนี heuristic ได้ครบ แต่เป็น 'จอแสดงผล' เป็นหลัก รุ่น 2.0 ยกระดับเป็น 'เครื่องมือประกอบการตัดสินใจ' ด้วยการเปลี่ยนแปลงเชิงโครงสร้าง 6 ด้าน — ทุกข้อตรวจสอบได้จริงในระบบที่รันอยู่ และบันทึกไว้ใน CHANGELOG ของโครงการ" data-en="Version 1.0 was a monitoring dashboard ported from the FloodDash backbone — it displayed live readings and heuristic scores well, but it was fundamentally a display. Version 2.0 restructures it into a decision instrument along six axes — every row below is shipped, observable in the running system, and logged in the project CHANGELOG.">
        ${tr(
          'รุ่น 1.0 คือแดชบอร์ดเฝ้าระวังที่พอร์ตจากโครงสร้าง FloodDash — แสดงค่าฝุ่นสดและดัชนี heuristic ได้ครบ แต่เป็น "จอแสดงผล" เป็นหลัก รุ่น 2.0 ยกระดับเป็น "เครื่องมือประกอบการตัดสินใจ" ด้วยการเปลี่ยนแปลงเชิงโครงสร้าง 6 ด้าน — ทุกข้อตรวจสอบได้จริงในระบบที่รันอยู่',
          'Version 1.0 was a monitoring dashboard ported from the FloodDash backbone — it displayed live readings and heuristic scores well, but it was fundamentally a display. Version 2.0 restructures it into a decision instrument along six axes — every row below is shipped and observable in the running system.'
        )}
      </p>

      <table class="rp-dict-table rp-v2-table">
        <thead><tr>
          <th style="width:22%">${tr('ด้าน', 'Axis')}</th>
          <th>${tr('รุ่น 1.0', 'v1.0')}</th>
          <th>${tr('รุ่น 2.0', 'v2.0')}</th>
        </tr></thead>
        <tbody>
          ${row(
            tr('วิทยาศาสตร์สุขภาพ + เศรษฐศาสตร์', 'Health + economics science layer'),
            tr('ค่า µg/m³ ดิบ + ดัชนี heuristic — ผู้ใช้ต้องแปลความหมายเอง', 'Raw µg/m³ + heuristic scores — the reader translates meaning themselves'),
            tr('เอนจิน /api/science: บุหรี่เทียบเท่า · นาทีชีวิต · อัตราเสียชีวิตส่วนเกิน (Liu 2019, NEJM) · AQLI · บิลหมอกควันรายวันผ่าน VSL · ทัศนวิสัย Koschmieder · AOT40 — ทุกสูตรมี "ใบเสร็จ" อ้างอิงงานวิจัยเปิดดูได้ในหน้านี้', 'The /api/science engine: cigarette-equivalents · life-minutes · excess mortality (Liu 2019, NEJM) · AQLI · a daily haze bill via VSL · Koschmieder visibility · AOT40 crop stress — every formula ships with a citation "receipt" readable in this paper'),
          )}
          ${row(
            tr('สถาปัตยกรรมสองผู้อ่าน', 'Two-audience architecture'),
            tr('แดชบอร์ดผู้ปฏิบัติการหน้าเดียวสำหรับทุกคน', 'One operator dashboard for every audience'),
            tr('หน้าแรกเป็น Air Story — เรื่องเล่าอากาศวันนี้แบบเลือกตัวตน (เด็ก/นักกีฬา/หญิงตั้งครรภ์/ผู้ป่วยหอบหืด ฯลฯ) — ส่วนห้องควบคุมเต็มรูปแบบย้ายมาที่ /ops.html ใช้ API สดชุดเดียวกัน', 'The front door is Air Story — a persona-driven narrative of today\'s air (kid / athlete / pregnant / asthma …) — while the full Mission Control lives at /ops.html, both reading the same live APIs'),
          )}
          ${row(
            tr('ระบบแจ้งเตือนระดับความปลอดภัยชีวิต', 'Life-safety alert pipeline'),
            tr('แจ้งเตือนข้ามเส้นเกณฑ์บนหน้าจอเท่านั้น cooldown 6 ชม. ร่วมกันทุกระดับ — สถานีที่พุ่งจาก 40 เป็น 160 ภายในช่วง cooldown จะถูกกลืนหาย', 'Screen-only threshold crossings with one shared 6 h cooldown — a station escalating 40 → 160 inside the window was silenced'),
            tr('cooldown รับรู้ระดับความรุนแรง (การยกระดับทะลุผ่านได้เสมอ) · แจ้งเตือนระดับ 3 ต้องมีการยืนยันจากสถานีเพื่อนบ้าน/ดาวเทียม กันเซ็นเซอร์เพี้ยน (เหตุการณ์ชลบุรี 426 µg/m³ ถูกระงับและบันทึกให้ตรวจสอบ) · ข้อความ "อากาศกลับมาดีแล้ว" เมื่อค่าลดต่อเนื่อง · ส่งจริงถึงมือถือรายจังหวัดผ่าน Telegram + LINE OA · มีชุดทดสอบถดถอย 12 ข้อ', 'Severity-aware cooldown (escalations always break through) · sev-3 alerts require neighbour/satellite corroboration against sensor glitches (the Chonburi 426 µg/m³ spike is suppressed and audit-logged) · sustained all-clear pushes · real per-province delivery via Telegram + LINE OA · guarded by a 12-case regression suite'),
          )}
          ${row(
            tr('ชั้นความซื่อสัตย์ของข้อมูล', 'Data-honesty layer'),
            tr('ตัวเลขแสดงโดยไม่มีสัญญาณบอกความสดหรือคุณภาพเซ็นเซอร์', 'Numbers shown with no freshness or sensor-quality signal'),
            tr('ป้ายความสดข้อมูลในส่วนหัว (เขียว/เหลือง/แดง) · ความสดรายไปป์ไลน์ในแคตตาล็อกแหล่งข้อมูล · เกณฑ์ sanity รายตัวชี้วัดปฏิเสธค่าขยะ · ธงคุณภาพเซ็นเซอร์ (ค้าง/แบน/หลุดโผล่/ไม่ตรงกัน) พร้อม CSV สำหรับทีมภาคสนาม · ข้อความ error ภาษาคนพร้อมปุ่มลองใหม่', 'A header data-freshness pill (green/amber/red) · per-pipeline freshness in the sources catalog · per-metric sanity bounds rejecting garbage readings · sensor-quality flags (stale / flatline / outlier / mismatch) with a CSV export for field crews · plain-language error states with retry'),
          )}
          ${row(
            tr('ความทนทานเชิงปฏิบัติการ', 'Operational resilience'),
            tr('โปรเซสเดียว ไม่มี backup — และ watchdog เฝ้าดิสก์ผิดโวลุ่ม (รายงาน "ปกติ" ขณะดิสก์จริงเต็ม 100%)', 'A single process with no backups — and a watchdog checking the wrong disk volume (reporting "ok" while the real volume hit 100%)'),
            tr('backup SQLite รายคืนพร้อม integrity check เก็บ 7 วัน · watchdog แบบยกระดับ (แจ้งเตือน → restart พร้อมช่วงผ่อนผัน boot) · ตรวจดิสก์โวลุ่มที่ถูกต้อง · หมุนเวียน log อัตโนมัติ', 'Nightly integrity-checked SQLite backups with 7-day retention · an escalating watchdog (notify → kickstart with boot grace) · the correct data-volume disk check · automatic log rotation'),
          )}
          ${row(
            tr('สรีรศาสตร์การตัดสินใจ', 'Decision ergonomics'),
            tr('พอร์ตจากจอเดสก์ท็อป มีร่องรอยยุคน้ำท่วมหลงเหลือ', 'A desktop-first port with flood-era leftovers'),
            tr('ดัชนีอันตราย "ตอนนี้" (PM×ความร้อน×ความชื้น×เสียง−ฝน) ตรึงบนแถบบนสุด · แถบ SEVERE NOW เรียงจากร้ายแรงก่อน · คำอธิบายแผนที่บนมือถือปิดได้เสมอ · สองภาษาเต็มระบบ · สถานะว่างที่ซื่อสัตย์เมื่ออากาศดี', 'The "right now" Danger Score (PM×heat×humidity×noise−rain) pinned to the top bar · severity-first SEVERE NOW strips · a mobile map legend that can always be dismissed · full bilingualism · honest empty states when the air is genuinely clear'),
          )}
        </tbody>
      </table>

      <p data-th="ผลรวมของหกแกนนี้คือสิ่งที่ทำให้ 2.0 'ล้ำกว่า' อย่างวัดได้: ตัวเลขทุกตัวมาพร้อมที่มา (ความสด) การยืนยัน (เกณฑ์กันเซ็นเซอร์เพี้ยน) และคำแปล (หน่วยสุขภาพ/เศรษฐศาสตร์ที่คนทั่วไปเข้าใจ) — สามอย่างที่เปลี่ยนจอแสดงผลให้กลายเป็นเครื่องมือที่ผู้ว่าราชการ ผู้อำนวยการโรงเรียน หรือผู้ปกครองคนหนึ่ง ใช้ตัดสินใจจริงได้" data-en="The sum of these six axes is what makes 2.0 measurably more advanced: every number now arrives with provenance (freshness), corroboration (glitch-gating), and translation (health and economic units a person can act on) — the three properties that turn a display into an instrument a governor, a school director, or a single parent can base a real decision on.">
        ${tr(
          'ผลรวมของหกแกนนี้คือสิ่งที่ทำให้ 2.0 "ล้ำกว่า" อย่างวัดได้: ตัวเลขทุกตัวมาพร้อมที่มา (ความสด) การยืนยัน (เกณฑ์กันเซ็นเซอร์เพี้ยน) และคำแปล (หน่วยสุขภาพ/เศรษฐศาสตร์ที่คนทั่วไปเข้าใจ) — สามอย่างที่เปลี่ยนจอแสดงผลให้กลายเป็นเครื่องมือที่ใช้ตัดสินใจจริงได้',
          'The sum of these six axes is what makes 2.0 measurably more advanced: every number now arrives with provenance (freshness), corroboration (glitch-gating), and translation (health and economic units a person can act on) — the three properties that turn a display into a decision instrument.'
        )}
      </p>

      <p data-th="รุ่น 3.0 (รุ่นปัจจุบัน) เป็นการยกระดับ 'การสื่อสาร' บนเครื่องมือ 2.0 เดิม: การันตีว่าคำตัดสินระดับประเทศบนแถบหัวจะอ่านออกเสมอทุกขนาดจอ (บันไดถอยอุปกรณ์ตกแต่งก่อนฟังก์ชัน) เลย์เอาต์มือถือที่ไม่มีกล่องทับกัน และภาษาพื้นผิวโค้งมนสมัยใหม่ทั้งระบบ — วิทยาศาสตร์และชั้นข้อมูลไม่เปลี่ยนแปลง" data-en="Version 3.0 (the current release) is a communication lift on the same 2.0 instrument: a guarantee that the header's national verdict stays readable at every viewport (a shed ladder drops decorations before functions), an overlap-free mobile layout, and a modern rounded surface language across the system — the science and data layers are unchanged.">
        ${tr(
          'รุ่น 3.0 (รุ่นปัจจุบัน) เป็นการยกระดับ "การสื่อสาร" บนเครื่องมือ 2.0 เดิม: การันตีว่าคำตัดสินระดับประเทศบนแถบหัวจะอ่านออกเสมอทุกขนาดจอ เลย์เอาต์มือถือที่ไม่มีกล่องทับกัน และภาษาพื้นผิวโค้งมนสมัยใหม่ทั้งระบบ — วิทยาศาสตร์และชั้นข้อมูลไม่เปลี่ยนแปลง',
          'Version 3.0 (the current release) is a communication lift on the same 2.0 instrument: the header verdict stays readable at every viewport, the mobile layout is overlap-free, and the whole system wears a modern rounded surface language — the science and data layers are unchanged.'
        )}
      </p>
    </section>`
}

function sectionWhy() {
  // Section 1 — Why AirDash exists. A short academic motivation only.
  // The full personal story — with photographs — lives in the About
  // pane's "Why this is personal" section; this paper points to it
  // instead of reproducing it, so the two panes stay complementary
  // rather than duplicating the same essay twice.
  return `
    <section class="rp-section rp-section-why">
      <h2 data-th="1. ทำไมจึงเกิด AirDash — บทนำ" data-en="1. Why AirDash Exists — Introduction">
        ${tr('1. ทำไมจึงเกิด AirDash — บทนำ', '1. Why AirDash Exists — Introduction')}
      </h2>

      <blockquote class="rp-blockquote">
        <p data-th="ถ้าหายใจไม่ออก แล้วจะทำอะไรได้" data-en="If you can't breathe, what else can you do?">
          ${tr('ถ้าหายใจไม่ออก แล้วจะทำอะไรได้', 'If you can\'t breathe, what else can you do?')}
        </p>
      </blockquote>

      <p data-th="AirDash เกิดจากประสบการณ์ตรงของผู้เขียนกับผลกระทบของมลพิษทางอากาศ — ทั้งการสูญเสียบุคคลในครอบครัวจากปัญหาสุขภาพที่เชื่อมโยงกับอากาศไม่ดีในกรุงเทพฯ ต่อเนื่องหลายปี และการใช้ชีวิตผ่านวิกฤตฝุ่นครั้งรุนแรงที่สุดครั้งหนึ่งของเซี่ยงไฮ้ (2013–2016) เรื่องราวฉบับเต็มพร้อมภาพประกอบอยู่ในแท็บ 'เกี่ยวกับ' — หัวข้อนี้เก็บไว้เฉพาะแรงจูงใจที่นำไปสู่สถาปัตยกรรมและวิธีวิทยาที่อธิบายในหัวข้อถัดไป" data-en="AirDash grew out of the author's direct experience with air pollution's health impact — a family loss linked to years of poor air quality in Bangkok, and living through one of Shanghai's worst dust crises (2013–2016). The full personal account, with photographs, lives in the About tab; this section keeps only the motivation that shaped the architecture and methodology described below.">
        ${tr(
          'AirDash เกิดจากประสบการณ์ตรงของผู้เขียนกับผลกระทบของมลพิษทางอากาศ เรื่องราวฉบับเต็มพร้อมภาพประกอบอยู่ในแท็บ "เกี่ยวกับ" — หัวข้อนี้เก็บไว้เฉพาะแรงจูงใจที่นำไปสู่สถาปัตยกรรมและวิธีวิทยาที่อธิบายด้านล่าง',
          'AirDash grew out of the author\'s direct experience with air pollution\'s health impact. The full personal account, with photographs, lives in the About tab — this section keeps only the motivation that shaped the architecture and methodology below.'
        )}
      </p>

      <p data-th="สามข้อสัญญาการออกแบบที่ตามมาจากประสบการณ์นี้ — ลงมือทำเองแทนที่จะรอภาครัฐ ยึดว่าอากาศบริสุทธิ์เป็นสิทธิขั้นพื้นฐาน และมองว่าเรื่องนี้เร่งด่วนกว่าโลกร้อนเพราะฝุ่นฆ่าคนได้ในระยะสั้น — อธิบายไว้ละเอียดในแท็บ 'เกี่ยวกับ' เช่นกัน" data-en="The three design commitments that followed — build it yourself rather than wait for government, treat clean air as a basic right, and treat this as more urgent than climate change because dust kills on a short timescale — are likewise detailed in the About tab.">
        ${tr(
          'สามข้อสัญญาการออกแบบที่ตามมาจากประสบการณ์นี้อธิบายไว้ละเอียดในแท็บ "เกี่ยวกับ" เช่นกัน',
          'The three design commitments that followed are likewise detailed in the About tab.'
        )}
      </p>
    </section>`
}

function sectionDanger() {
  // Section 2 — The Danger Score. The peer-reviewed science behind
  // the "is it safe to be outside RIGHT NOW" composite that lives in
  // the top-bar hero chip. Four modifiers — PM2.5, heat, relative
  // humidity, rain — each anchored in a published coefficient range.
  return `
    <section class="rp-section rp-section-danger">
      <h2 data-th="2. ดัชนีอันตราย — The Danger Score: เหตุผลทางวิทยาศาสตร์" data-en="2. The Danger Score — Why PM2.5 Alone Misleads">
        ${tr('2. ดัชนีอันตราย — The Danger Score: เหตุผลทางวิทยาศาสตร์', '2. The Danger Score — Why PM2.5 Alone Misleads')}
      </h2>

      <p data-th="ดัชนีเฝ้าระวังในข้อ 5 ตอบคำถามว่า 'อากาศมีแนวโน้มเป็นอย่างไร' แต่คำถามที่ผู้ปกครอง ผู้สูงอายุ และโค้ชถามจริงๆ คือ 'ตอนนี้ออกไปข้างนอกปลอดภัยไหม' คำตอบขึ้นกับปัจจัยสี่ตัว — ไม่ใช่แค่ฝุ่น — และเมื่อรวมเข้าด้วยกัน ผลที่ได้ต่างจากการอ่านค่า PM2.5 ตรงๆ อย่างมาก" data-en="The watch score in §5 answers the question 'where is the air headed?'. The question a parent, an elderly neighbour, or a coach actually has is 'is it safe to be outside right now?'. The answer depends on four factors — not just dust — and the combined number is materially different from reading the PM2.5 reading alone.">
        ${tr(
          'ดัชนีเฝ้าระวังในข้อ 5 ตอบคำถามว่า "อากาศมีแนวโน้มเป็นอย่างไร" แต่คำถามที่ผู้ปกครอง ผู้สูงอายุ และโค้ชถามจริงๆ คือ "ตอนนี้ออกไปข้างนอกปลอดภัยไหม"',
          'The watch score in §5 answers the question "where is the air headed?". The question a parent, an elderly neighbour, or a coach actually has is "is it safe to be outside right now?".'
        )}
      </p>

      <h3 data-th="2.1 สูตร" data-en="2.1 The formula">
        ${tr('2.1 สูตร', '2.1 The formula')}
      </h3>
      ${svgDangerFormula()}

      <p>${tr("pm_base คือฐานคะแนนจาก PM2.5 ส่วนตัวคูณความร้อน ความชื้น และเสียงเป็นสมมติฐานของดัชนีวิจัย ไม่ใช่ค่าความเสี่ยงทางคลินิก rain_relief ลดเฉพาะคะแนนที่ถูกขยายด้วยตัวคูณ และคะแนนสุดท้ายไม่ต่ำกว่าฐาน PM ที่วัดได้ เมื่อไม่มี PM ที่ใช้ได้ ผลเป็น unknown ไม่ใช่ศูนย์ปลอดภัย ตัวลดนี้ไม่ใช่เปอร์เซ็นต์ฝุ่นที่ตรวจวัดว่าถูกชะล้างแล้ว", "pm_base is the PM2.5 score baseline. Heat, humidity and noise multipliers are research-index assumptions, not calibrated clinical risks. Rain relief discounts the amplified score; the result never falls below the measured-PM baseline. Without usable PM, the result is unknown, not a safe zero. The discount is not a measured percentage of particles removed.")}</p>

      <h3 data-th="2.2 PM2.5 + ความร้อน = synergy ทางระบาดวิทยา" data-en="2.2 PM2.5 + heat = synergistic mortality">
        ${tr('2.2 PM2.5 + ความร้อน = synergy ทางระบาดวิทยา', '2.2 PM2.5 + heat = synergistic mortality')}
      </h3>

      <p data-th="การศึกษา 620 เมืองใน 36 ประเทศ (Scortichini et al., Lancet Planetary Health, 2022) พบว่า 'ความร้อน' กับ 'ฝุ่น' ไม่ได้มีผลแยกกัน เมื่ออุณหภูมิเพิ่มจากเปอร์เซ็นไทล์ที่ 75 เป็น 99 อัตราการเสียชีวิตเพิ่มขึ้นเฉลี่ย 8.9% — แต่ถ้าวันนั้น PM10 สูงด้วย (≥90 µg/m³) อัตราการเสียชีวิตจะเพิ่มขึ้น 12.8% เทียบกับวันที่ PM10 ต่ำ (≤10 µg/m³) ที่เพิ่มเพียง 5.3% — เป็น synergy 2.4 เท่า" data-en="The 620-city, 36-country study by Scortichini et al. (Lancet Planetary Health, 2022) found that heat and PM do not act independently. When mean temperature rose from the 75th to the 99th percentile, mortality rose 8.9% on average — but on days with high PM10 (≥90 µg/m³) the increase was 12.8%, versus only 5.3% on low-PM10 days. That is a 2.4× synergy.">
        ${tr(
          'การศึกษา 620 เมืองใน 36 ประเทศ (Scortichini et al., Lancet Planetary Health, 2022) พบว่าเมื่อ PM10 สูง ผลของความร้อนต่อการเสียชีวิตเพิ่มขึ้น 2.4 เท่า',
          'The 620-city, 36-country study by Scortichini et al. (Lancet Planetary Health, 2022) found that on high-PM10 days the mortality effect of heat was 2.4× larger than on low-PM10 days.'
        )}
      </p>

      ${svgHeatAmp()}

      <p data-th="ในทางกลับกัน การศึกษาที่อุณหภูมิต่ำกว่า 28°C ไม่พบ amplification ที่มีนัยสำคัญ ดังนั้น AirDash จึงตั้ง heat_amp = 0 ที่ T ≤ 28°C และเพิ่มเป็น 0.30 เมื่อ T ≥ 35°C (linear ramp) — เป็นค่าสูงสุดที่ conservative เพราะเป็น 2.4 เท่าของ synergy ที่วัดได้ แต่เราคูณ ไม่ใช่บวก เพื่อไม่ให้ค่าเกินจริง" data-en="Below 28°C no significant amplification is found in the literature. AirDash therefore sets heat_amp = 0 at T ≤ 28°C, ramping to 0.30 at T ≥ 35°C. The 0.30 cap is deliberately conservative — it represents the upper end of the 2.4× observed amplification, and we apply it as a multiplier (so a cool morning at 22°C carries zero penalty even with bad air).">
        ${tr(
          'AirDash ตั้ง heat_amp = 0 ที่ T ≤ 28°C และเพิ่มเป็น 0.30 ที่ T ≥ 35°C — เป็นค่าที่ conservative และใช้การคูณ ไม่ใช่บวก',
          'AirDash sets heat_amp = 0 at T ≤ 28°C, ramping to 0.30 at T ≥ 35°C — conservative and multiplicative.'
        )}
      </p>

      <h3 data-th="2.3 ความชื้นสัมพัทธ์: hygroscopic growth" data-en="2.3 Relative humidity: hygroscopic growth of PM2.5">
        ${tr('2.3 ความชื้นสัมพัทธ์: hygroscopic growth', '2.3 Relative humidity: hygroscopic growth of PM2.5')}
      </h3>

      <p data-th="ฝุ่น PM2.5 ที่มีองค์ประกอบของเกลืออนินทรีย์ (เช่น ammonium sulfate, ammonium nitrate) และสารอินทรีย์ที่ละลายน้ำได้ จะดูดซับไอน้ำเมื่อความชื้นสัมพัทธ์สูงขึ้น (Seinfeld & Pandis, 2016) Liu et al. (2023) วัด growth factor ของ PM0.5–20 ที่จีน พบว่าที่ RH 20% → 90% ขนาดอนุภาคเพิ่มขึ้น 1.76 เท่า และการเพิ่มจะเร่งตัวขึ้นอย่างมากเมื่อ RH > 80% — นั่นคือ มวลฝุ่นเท่าเดิมจะกระเจิงแสงได้มากขึ้น และทางสรีรวิทยา อนุภาคที่ใหญ่ขึ้นจะเคลื่อนที่ลึกลงไปในปอดมากขึ้น" data-en="PM2.5 that contains water-soluble inorganic salts (ammonium sulfate, ammonium nitrate) and soluble organic matter absorbs water as relative humidity rises (Seinfeld & Pandis, 2016). Liu et al. (2023) measured the hygroscopic growth factor of PM0.5–20 in China and found a 1.76× mass increase from 20% to 90% RH, with the growth accelerating sharply above 80% RH. The same dry mass scatters more light and, physiologically, the swollen particles penetrate deeper into the lungs.">
        ${tr(
          'Liu et al. (2023) วัด hygroscopic growth factor ที่จีน พบว่าฝุ่นเพิ่มขนาด 1.76 เท่าเมื่อ RH 20% → 90% และเร่งตัวเมื่อ RH > 80%',
          'Liu et al. (2023) measured the hygroscopic growth factor in China and found PM mass increases 1.76× from RH 20% to 90%, with growth accelerating above 80% RH.'
        )}
      </p>

      ${svgHumAmp()}

      <p data-th="AirDash ตั้ง hum_amp = 0 ที่ RH ≤ 60% (เกณฑ์ deliquescence ของเกลือทั่วไป) และเพิ่มเป็น 0.25 ที่ RH ≥ 90% เราเลือกใช้ hygroscopic amp เป็นตัวคูณแยกจาก rain_relief เพื่อรักษาความโปร่งใส — RH สูงทำให้ฝุ่นหนักขึ้นจริงๆ แต่ก็มักหมายถึงฝนใกล้จะมา ซึ่ง rain_relief จะหักออกให้ในส่วนถัดไป" data-en="AirDash sets hum_amp = 0 at RH ≤ 60% (below the deliquescence threshold of common salts) and ramps to 0.25 at RH ≥ 90%. We deliberately apply the hygroscopic amplifier and the rain relief as separate, auditable terms: high RH genuinely makes the same particles more harmful, but it also usually means rain is imminent — and the rain relief then nets it out in the next term.">
        ${tr(
          'AirDash ตั้ง hum_amp = 0 ที่ RH ≤ 60% และเพิ่มเป็น 0.25 ที่ RH ≥ 90% แยกจาก rain_relief เพื่อความโปร่งใส',
          'AirDash sets hum_amp = 0 at RH ≤ 60% and ramps to 0.25 at RH ≥ 90%, kept separate from rain_relief for auditability.'
        )}
      </p>

      <h3 data-th="2.4 ฝน: wet scavenging" data-en="2.4 Rain: wet deposition and below-cloud scavenging">
        ${tr('2.4 ฝน: wet scavenging', '2.4 Rain: wet deposition and below-cloud scavenging')}
      </h3>

      <p>${tr("ฝนสามารถดักจับอนุภาคได้ แต่ประสิทธิภาพขึ้นกับขนาดอนุภาค สภาพอากาศ และกระบวนการในเมฆ สูตร wet scavenging เป็นพื้นฐานอธิบายกลไก ไม่ใช่สมการที่ระบบใช้แก้ความเข้มข้นฝุ่น ณ พื้นที่จริง AirDash ใช้เส้นขั้นบันไดเชิง heuristic สำหรับ rain washout จึงไม่ควรอ่านเป็นผลตรวจวัดหรือคำรับรองว่าฝุ่นจะลดลงตามตัวเลข", "Rain can capture particles, with efficiency depending on particle size and atmospheric conditions. Wet-scavenging equations describe the mechanism; AirDash does not solve them for local particle concentrations. Its rain-washout calculation uses a stepped heuristic curve, so the output is neither an observation nor a guarantee of the stated reduction.")}</p>

      ${svgRainRelief()}

      <p>${tr("เส้น fine-mode ของระบบใช้ค่าขั้น 8%, 20%, 30% และ 40% สำหรับฝน 24 ชั่วโมง 1–<5, 5–<15, 15–<35 และ ≥35 มม. ตามลำดับ โมดูล washout สามารถเลือกเส้น coarse-mode ที่มีเพดาน 60% ตามหลักฐานขนาดอนุภาค ตัวปรับ coarse ยังไม่ได้สอบเทียบกับฝนที่ตกจริงในพื้นที่ เพราะประวัติฝนที่บันทึกไว้ยังสั้นเกินกว่าจะมีฝนหนักพอให้สอบเทียบ (วัดเมื่อ 22 ต.ค. 2026: มีเหตุฝนที่วัดได้ 26 ครั้ง และไม่มีเหตุเลยในช่วงฝน 5 มม. ขึ้นไป) ส่วน Danger Score ใช้เส้น fine-mode เป็นค่าเริ่มต้น ต้องอ่าน curve_basis และข้อมูลกำกับของผลลัพธ์ แทนการถือว่าฝนปริมาณเดียวให้ผลเหมือนกันทุกแห่ง", "The fine-mode curve uses steps of 8%, 20%, 30% and 40% for 24-hour rain totals of 1–<5, 5–<15, 15–<35 and ≥35 mm. The washout module can select a coarse-mode curve with a 60% ceiling from aerosol-size evidence. That coarse adjustment is not yet calibrated against real local rain: the recorded rain history is still too short to hold enough heavy-rain events to fit it against (measured 22 Oct 2026 — 26 clean rain events, and none above 5 mm). Danger Score uses the default fine-mode curve. Read curve_basis and result metadata rather than assuming the same rain amount removes the same fraction everywhere.")}</p>

      <h3 data-th="2.5 เสียง: traffic + environmental noise amplifier" data-en="2.5 Noise: traffic & environmental noise amplifier">
        ${tr('2.5 เสียง: traffic + environmental noise amplifier', '2.5 Noise: traffic & environmental noise amplifier')}
      </h3>

      <p data-th="เสียงจากการจราจรและอุตสาหกรรมเป็นปัจจัยเสี่ยงโรคหัวใจและหลอดเลือดที่ WHO ยอมรับอย่างเป็นทางการใน Environmental Noise Guidelines for the European Region (2018) แนะนำให้เสียงจราจรทางถนนอยู่ต่ำกว่า 53 dB Lden (24-hour day-evening-night average) เพื่อปกป้องระบบหัวใจและหลอดเลือด Kempen et al. (2018) รวมผลการศึกษา 7 cohorts และพบว่าทุก ๆ 10 dB ที่เพิ่มขึ้นมี relative risk (RR) ของการเกิดโรคหัวใจขาดเลือด (IHD) เพิ่มขึ้น 1.08 (95% CI: 1.01–1.15)" data-en="Traffic and environmental noise is now formally recognised as a cardiovascular risk factor by the WHO Environmental Noise Guidelines for the European Region (2018), which recommends road traffic noise below 53 dB Lden (24h day-evening-night average) to protect cardiovascular health. Kempen et al. (2018) meta-analysed 7 longitudinal cohorts and found a relative risk (RR) of 1.08 (95% CI: 1.01–1.15) for ischaemic heart disease per 10 dB increase in road traffic noise.">
        ${tr(
          'เสียงจราจรทางถนน RR = 1.08 ต่อ 10 dB สำหรับ IHD — WHO Environmental Noise Guidelines (2018), Kempen et al.',
          'Road traffic noise RR = 1.08 per 10 dB for IHD — WHO Environmental Noise Guidelines (2018), Kempen et al.'
        )}
      </p>

      ${svgNoiseAmp()}

      <p data-th="ที่สำคัญ AIRCARD cohort (2025) พบว่าเสียงจราจรยังคงมีผลกระทบต่อ MACE อย่างมีนัยสำคัญหลังปรับค่ามลพิษทางอากาศแล้ว (HR = 1.075 ต่อ 14.9 dB) — นั่นคือ เสียงเป็นตัวคูณต่อสุขภาพหัวใจและหลอดเลือดที่เป็นอิสระจากฝุ่น PM ไม่ใช่ confounding variable และยังมีกลไกเฉพาะ: การกระตุ้น sympathetic nervous system, การรบกวนการนอนหลับ, และการหลั่ง stress hormones (cortisol, adrenaline) ที่ทำให้ความดันโลหิตสูงและหลอดเลือดแข็ง AirDash ตั้ง noise_amp = 0 ที่เสียงต่ำกว่า 55 dB (ฐานที่ระบบเลือก ไม่ใช่เส้นปลอดภัยทางคลินิก) และเพิ่มเป็น 0.30 ที่ 85 dB ขึ้นไป (cap เดียวกับ heat_amp เพื่อไม่ให้ตัวคูณใดครอบงำสูตร)" data-en="Importantly, the AIRCARD cohort (2025) found that traffic noise retains a significant effect on MACE even after adjustment for air pollution (HR = 1.075 per 14.9 dB) — meaning noise is an INDEPENDENT cardiovascular amplifier of the same air, not a confounding proxy for PM. It works through distinct mechanisms: chronic sympathetic nervous system activation, sleep fragmentation, and stress-hormone release (cortisol, adrenaline) that drive hypertension and atherosclerosis. AirDash sets noise_amp = 0 below 55 dB (the chosen index baseline, not a clinical safe zone) and ramps to 0.30 at 85 dB and above (the cap matches heat_amp, deliberately — every amplifier has the same ceiling so no single dimension dominates the composite).">
        ${tr(
          'AIRCARD 2025: เสียงจราจร HR = 1.075 ต่อ 14.9 dB หลังปรับค่ามลพิษ — เสียงเป็น amplifier อิสระต่อหัวใจและหลอดเลือด',
          'AIRCARD 2025: traffic noise HR = 1.075 per 14.9 dB after adjusting for air pollution — noise is an independent cardiovascular amplifier.'
        )}
      </p>

      <h3 data-th="2.6 แหล่งข้อมูลอินพุต" data-en="2.6 Inputs and provenance">
        ${tr('2.6 แหล่งข้อมูลอินพุต', '2.6 Inputs and provenance')}
      </h3>

      <p>${tr("ฐาน PM ใช้ข้อมูล Air4Thai และ GISTDA fusion ตามกฎความสดของข้อมูลในโมดูล Danger ส่วนความร้อนและความชื้นมาจาก Open-Meteo ชั่วโมงปัจจุบัน เสียงใช้ค่า Leq จากเครือข่ายที่รายงานอยู่ ฝน HII เป็นข้อมูลจากสถานีวัด ไม่ใช่เรดาร์ เมื่อฝนที่วัดได้ใน 24 ชั่วโมง ≥5 มม. ระบบใช้ค่านั้นก่อน มิฉะนั้นจึงใช้ฝนพยากรณ์ที่ผ่านเกณฑ์ ≥1 มม. และโอกาส ≥25% โดยถ่วงปริมาณฝนด้วยความน่าจะเป็น ไม่ได้เลือกตัวลดที่มากที่สุดระหว่างสองแหล่ง", "The PM baseline uses Air4Thai and GISTDA fusion under the Danger module’s freshness rules. Heat and humidity come from current-hour Open-Meteo fields; noise uses reporting-network Leq. HII rainfall is gauge data, not radar. Observed 24-hour rain ≥5 mm takes precedence. Otherwise, forecast rain must meet ≥1 mm and ≥25% probability gates; the amount is probability-weighted before applying the curve. The code does not choose whichever source gives the greatest relief.")}</p>

      <h3 data-th="2.7 ขอบเขตของข้อสรุป" data-en="2.7 What this number is, and what it isn't">
        ${tr('2.7 ขอบเขตของข้อสรุป', '2.7 What this number is, and what it isn\'t')}
      </h3>

      <p data-th="ดัชนีอันตรายเป็น heuristic ที่รวมหลายปัจจัย ไม่ใช่แบบจำลองระบาดวิทยา ไม่ใช่การพยากรณ์ และไม่ได้ทดแทนคำแนะนำจากกรมควบคุมมลพิษหรือกรมอนามัย เราเปิดเผยสูตร เปิดเผยค่าตัวคูณ และเปิดเผยแหล่งข้อมูล เพื่อให้ผู้ใช้ตรวจสอบและปรับเปลี่ยนได้" data-en="The Danger Score is a transparent heuristic, not an epidemiological model, not a forecast, and not a substitute for guidance from the Pollution Control Department (PCD) or the Department of Disease Control (DDC). We publish the formula, the multipliers, and the inputs so a curious user can audit and a downstream system can re-use them.">
        ${tr(
          'ดัชนีอันตรายเป็น heuristic ที่โปร่งใส ไม่ใช่แบบจำลอง ไม่ใช่การพยากรณ์ ไม่ได้ทดแทนคำแนะนำจาก คพ. หรือ กรมอนามัย',
          'The Danger Score is a transparent heuristic, not a model, not a forecast, and not a substitute for guidance from PCD or the DDC.'
        )}
      </p>
    </section>
  `
}

function svgDangerFormula() {
  return `<div class="rp-formula" aria-label="Danger Score calculation">
    <p><code>amplified = pm_base × (1 + heat_amp) × (1 + hum_amp) × (1 + noise_amp)</code></p>
    <p><code>raw = amplified × (1 − rain_relief)</code></p>
    <p><code>danger = max(pm_base, min(100, round(raw)))</code></p>
    <p data-th="ไม่มีค่า PM ที่ใช้ได้ → ไม่ทราบค่า ดัชนีจะไม่ต่ำกว่าฐาน PM ที่วัดได้" data-en="No usable PM → unknown. The index cannot fall below the measured PM baseline.">No usable PM → unknown. The index cannot fall below the measured PM baseline.</p>
  </div>`
}

function svgNoiseAmp() {
  const w = 600, h = 200
  let svg = `<svg viewBox="0 0 ${w} ${h}" class="research-svg" xmlns="http://www.w3.org/2000/svg">`
  // X axis: noise dB
  svg += `<line x1="50" y1="160" x2="560" y2="160" stroke="var(--ink-low)" stroke-width="1"/>`
  const dbs = [40, 50, 55, 60, 70, 80, 85, 95]
  for (const db of dbs) {
    const x = 50 + ((db - 40) / 55) * 510
    svg += `<line x1="${x}" y1="160" x2="${x}" y2="165" stroke="var(--ink-low)" stroke-width="0.8"/>`
    svg += `<text x="${x}" y="178" text-anchor="middle" font-family="var(--font-num)" font-size="9" fill="var(--ink-mid)">${db}</text>`
  }
  svg += `<text x="565" y="178" font-family="var(--font-num)" font-size="9" fill="var(--ink-mid)">dB</text>`
  // Y axis
  svg += `<line x1="50" y1="20" x2="50" y2="160" stroke="var(--ink-low)" stroke-width="1"/>`
  svg += `<text x="42" y="30" text-anchor="end" font-family="var(--font-num)" font-size="9" fill="var(--ink-mid)">+30%</text>`
  svg += `<text x="42" y="92" text-anchor="end" font-family="var(--font-num)" font-size="9" fill="var(--ink-mid)">+15%</text>`
  svg += `<text x="42" y="156" text-anchor="end" font-family="var(--font-num)" font-size="9" fill="var(--ink-mid)">0%</text>`
  // Flat 40-55
  svg += `<line x1="50" y1="160" x2="${50 + (15 / 55) * 510}" y2="160" stroke="var(--aqi-good)" stroke-width="3"/>`
  // Ramp 55-85
  svg += `<line x1="${50 + (15 / 55) * 510}" y1="160" x2="${50 + (45 / 55) * 510}" y2="20" stroke="var(--aqi-unhealthy)" stroke-width="3"/>`
  // Cap 85-95
  svg += `<line x1="${50 + (45 / 55) * 510}" y1="20" x2="${50 + (55 / 55) * 510}" y2="20" stroke="var(--aqi-hazardous)" stroke-width="3"/>`
  // Title
  svg += `<text x="300" y="10" text-anchor="middle" font-family="var(--font-num)" font-size="10" font-weight="700" fill="var(--th-navy)">noise_amp(Leq) — 0 below 55 dB · 0.30 cap above 85 dB (index heuristic)</text>`
  svg += `<text x="${50 + (7.5 / 55) * 510}" y="148" text-anchor="middle" font-family="var(--font-num)" font-size="9" font-weight="700" fill="var(--aqi-good)">index baseline</text>`
  svg += `<text x="${50 + (30 / 55) * 510}" y="80" text-anchor="middle" font-family="var(--font-num)" font-size="9" font-weight="700" fill="var(--aqi-unhealthy)">roadside traffic</text>`
  svg += `<text x="${50 + (50 / 55) * 510}" y="14" text-anchor="middle" font-family="var(--font-num)" font-size="9" font-weight="700" fill="var(--aqi-hazardous)">cap +30%</text>`
  svg += `<text x="300" y="194" text-anchor="middle" font-family="var(--font-num)" font-size="8" fill="var(--ink-low)">RR = 1.08 per 10 dB for IHD · independent of PM2.5 (AIRCARD 2025)</text>`
  svg += `</svg>`
  return svg
}

function svgHeatAmp() {
  const w = 600, h = 200
  let svg = `<svg viewBox="0 0 ${w} ${h}" class="research-svg" xmlns="http://www.w3.org/2000/svg">`
  // X axis: temperature
  svg += `<line x1="50" y1="160" x2="560" y2="160" stroke="var(--ink-low)" stroke-width="1"/>`
  // Ticks at 0, 10, 20, 28, 32, 35, 40
  const temps = [0, 10, 20, 28, 32, 35, 40]
  for (const t of temps) {
    const x = 50 + (t / 40) * 510
    svg += `<line x1="${x}" y1="160" x2="${x}" y2="165" stroke="var(--ink-low)" stroke-width="0.8"/>`
    svg += `<text x="${x}" y="178" text-anchor="middle" font-family="var(--font-num)" font-size="9" fill="var(--ink-mid)">${t}°C</text>`
  }
  // Y axis
  svg += `<line x1="50" y1="20" x2="50" y2="160" stroke="var(--ink-low)" stroke-width="1"/>`
  svg += `<text x="42" y="30" text-anchor="end" font-family="var(--font-num)" font-size="9" fill="var(--ink-mid)">+30%</text>`
  svg += `<text x="42" y="92" text-anchor="end" font-family="var(--font-num)" font-size="9" fill="var(--ink-mid)">+15%</text>`
  svg += `<text x="42" y="156" text-anchor="end" font-family="var(--font-num)" font-size="9" fill="var(--ink-mid)">0%</text>`
  // Flat region 0-28
  svg += `<line x1="50" y1="160" x2="${50 + (28 / 40) * 510}" y2="160" stroke="var(--aqi-good)" stroke-width="3"/>`
  // Ramp 28-35
  svg += `<line x1="${50 + (28 / 40) * 510}" y1="160" x2="${50 + (35 / 40) * 510}" y2="20" stroke="var(--aqi-unhealthy)" stroke-width="3"/>`
  // Cap 35-40
  svg += `<line x1="${50 + (35 / 40) * 510}" y1="20" x2="${50 + (40 / 40) * 510}" y2="20" stroke="var(--aqi-hazardous)" stroke-width="3"/>`
  // Annotation
  svg += `<text x="${50 + (14 / 40) * 510}" y="148" text-anchor="middle" font-family="var(--font-num)" font-size="9" font-weight="700" fill="var(--aqi-good)">amp = 0 (cool)</text>`
  svg += `<text x="${50 + (31.5 / 40) * 510}" y="80" text-anchor="middle" font-family="var(--font-num)" font-size="9" font-weight="700" fill="var(--aqi-unhealthy)">linear ramp</text>`
  svg += `<text x="${50 + (37.5 / 40) * 510}" y="14" text-anchor="middle" font-family="var(--font-num)" font-size="9" font-weight="700" fill="var(--aqi-hazardous)">cap +30%</text>`
  // Title
  svg += `<text x="300" y="10" text-anchor="middle" font-family="var(--font-num)" font-size="10" font-weight="700" fill="var(--th-navy)">heat_amp(T) — 0 below 28°C · 0.30 cap above 35°C</text>`
  svg += `</svg>`
  return svg
}

function svgHumAmp() {
  const w = 600, h = 200
  let svg = `<svg viewBox="0 0 ${w} ${h}" class="research-svg" xmlns="http://www.w3.org/2000/svg">`
  // X axis: relative humidity
  svg += `<line x1="50" y1="160" x2="560" y2="160" stroke="var(--ink-low)" stroke-width="1"/>`
  const rhs = [0, 30, 60, 75, 85, 90, 100]
  for (const r of rhs) {
    const x = 50 + (r / 100) * 510
    svg += `<line x1="${x}" y1="160" x2="${x}" y2="165" stroke="var(--ink-low)" stroke-width="0.8"/>`
    svg += `<text x="${x}" y="178" text-anchor="middle" font-family="var(--font-num)" font-size="9" fill="var(--ink-mid)">${r}%</text>`
  }
  // Y axis
  svg += `<line x1="50" y1="20" x2="50" y2="160" stroke="var(--ink-low)" stroke-width="1"/>`
  svg += `<text x="42" y="30" text-anchor="end" font-family="var(--font-num)" font-size="9" fill="var(--ink-mid)">+25%</text>`
  svg += `<text x="42" y="92" text-anchor="end" font-family="var(--font-num)" font-size="9" fill="var(--ink-mid)">+12%</text>`
  svg += `<text x="42" y="156" text-anchor="end" font-family="var(--font-num)" font-size="9" fill="var(--ink-mid)">0%</text>`
  // Flat 0-60
  svg += `<line x1="50" y1="160" x2="${50 + (60 / 100) * 510}" y2="160" stroke="var(--aqi-good)" stroke-width="3"/>`
  // Ramp 60-90
  svg += `<line x1="${50 + (60 / 100) * 510}" y1="160" x2="${50 + (90 / 100) * 510}" y2="20" stroke="var(--aqi-unhealthy)" stroke-width="3"/>`
  // Cap 90-100
  svg += `<line x1="${50 + (90 / 100) * 510}" y1="20" x2="${50 + (100 / 100) * 510}" y2="20" stroke="var(--aqi-hazardous)" stroke-width="3"/>`
  // Title
  svg += `<text x="300" y="10" text-anchor="middle" font-family="var(--font-num)" font-size="10" font-weight="700" fill="var(--th-navy)">hum_amp(RH) — 0 below 60% · 0.25 cap above 90%</text>`
  svg += `<text x="${50 + (30 / 100) * 510}" y="148" text-anchor="middle" font-family="var(--font-num)" font-size="9" font-weight="700" fill="var(--aqi-good)">below DRH (deliquescence)</text>`
  svg += `<text x="${50 + (75 / 100) * 510}" y="80" text-anchor="middle" font-family="var(--font-num)" font-size="9" font-weight="700" fill="var(--aqi-unhealthy)">hygroscopic growth</text>`
  svg += `</svg>`
  return svg
}

function svgRainRelief() {
  const w = 600, h = 200
  let svg = `<svg viewBox="0 0 ${w} ${h}" class="research-svg" xmlns="http://www.w3.org/2000/svg">`
  // X axis: mm of rain in 24h
  svg += `<line x1="50" y1="160" x2="560" y2="160" stroke="var(--ink-low)" stroke-width="1"/>`
  const mms = [0, 1, 5, 15, 35, 50]
  for (const m of mms) {
    const x = 50 + (m / 50) * 510
    svg += `<line x1="${x}" y1="160" x2="${x}" y2="165" stroke="var(--ink-low)" stroke-width="0.8"/>`
    svg += `<text x="${x}" y="178" text-anchor="middle" font-family="var(--font-num)" font-size="9" fill="var(--ink-mid)">${m}</text>`
  }
  svg += `<text x="565" y="178" font-family="var(--font-num)" font-size="9" fill="var(--ink-mid)">mm</text>`
  // Y axis
  svg += `<line x1="50" y1="20" x2="50" y2="160" stroke="var(--ink-low)" stroke-width="1"/>`
  svg += `<text x="42" y="30" text-anchor="end" font-family="var(--font-num)" font-size="9" fill="var(--ink-mid)">40%</text>`
  svg += `<text x="42" y="92" text-anchor="end" font-family="var(--font-num)" font-size="9" fill="var(--ink-mid)">20%</text>`
  svg += `<text x="42" y="156" text-anchor="end" font-family="var(--font-num)" font-size="9" fill="var(--ink-mid)">0%</text>`
  // Stepwise curve
  const anchors = [[0, 0], [1, 8], [5, 20], [15, 30], [35, 40], [50, 40]]
  const points = []
  anchors.forEach(([mm, pct], i) => {
    const x = 50 + mm / 50 * 510
    if (i) points.push({ x, y: 160 - anchors[i - 1][1] / 40 * 140 })
    points.push({ x, y: 160 - pct / 40 * 140 })
    svg += `<circle cx="${x}" cy="${160 - pct / 40 * 140}" r="2" fill="var(--rain)" data-mm="${mm}" data-relief="${pct}"><title>${mm} mm · ${pct}% fine-mode heuristic</title></circle>`
  })
  for (let i = 0; i < points.length - 1; i++) {
    svg += `<line x1="${points[i].x}" y1="${points[i].y}" x2="${points[i+1].x}" y2="${points[i+1].y}" stroke="var(--rain)" stroke-width="2.5"/>`
  }
  // Title
  svg += `<text x="300" y="10" text-anchor="middle" font-family="var(--font-num)" font-size="10" font-weight="700" fill="var(--th-navy)">Fine-mode rain relief · heuristic steps, not measured removal</text>`
  svg += `<text x="300" y="194" text-anchor="middle" font-family="var(--font-num)" font-size="8" fill="var(--ink-low)">24h rain: 1–&lt;5 / 5–&lt;15 / 15–&lt;35 / ≥35 mm → 8 / 20 / 30 / 40%</text>`
  svg += `</svg>`
  return svg
}

function sectionArchitecture() {
  return `
    <section class="rp-section">
      <h2 data-th="3. สถาปัตยกรรมระบบ" data-en="3. System Architecture">${tr('3. สถาปัตยกรรมระบบ', '3. System Architecture')}</h2>
      <div class="rp-figure">${svgArchitecture()}</div>
      <p data-th="ดีไซน์รวมทุกอย่างในโปรเซสเดียว — รันบน Raspberry Pi หรือแล็ปท็อปเก่าได้ ฐานข้อมูลเป็นไฟล์เดียวส่งต่อด้วย USB ได้ เหตุการณ์ทุกอย่างผ่านบัสเดียวและถูกเขียนลงตาราง events ทำให้ท่อข้อมูลสดเป็นล็อกที่ query ได้ RAG ที่ใช้ LLM local เป็นทางเลือก ถ้าไม่มีโมเดล แชทบอทจะถอยไปแสดงสรุปข้อมูลจริงแบบมีโครงสร้าง" data-en="The single-process design means the system runs on a Raspberry Pi or a retired office laptop, the database is a single file, and the entire surface is auditable. All events go through one bus and are written to an events table so the running tap is also a queryable log. The local-LLM RAG is optional: with no model, the chatbot gracefully degrades to a structured live-data summary.">
        ${tr(
          'ดีไซน์รวมทุกอย่างในโปรเซสเดียว — รันบน Raspberry Pi หรือแล็ปท็อปเก่าได้ ฐานข้อมูลเป็นไฟล์เดียวส่งต่อด้วย USB ได้ เหตุการณ์ทุกอย่างผ่านบัสเดียวและถูกเขียนลงตาราง events ทำให้ท่อข้อมูลสดเป็นล็อกที่ query ได้ RAG ที่ใช้ LLM local เป็นทางเลือก ถ้าไม่มีโมเดล แชทบอทจะถอยไปแสดงสรุปข้อมูลจริงแบบมีโครงสร้าง',
          'The single-process design means the system runs on a Raspberry Pi or a retired office laptop, the database is a single file, and the entire surface is auditable. All events go through one bus and are written to an events table so the running tap is also a queryable log. The local-LLM RAG is optional: with no model, the chatbot gracefully degrades to a structured live-data summary.'
        )}
      </p>
    </section>`
}

function sectionSources(catalog) {
  const pipelines = catalog?.pipelines ?? []
  const cards = pipelines.map((s, i) => {
    const name = tr(s.name_th, s.name_en)
    const agency = tr(s.agency_th, s.agency_en)
    const cadence = tr(s.cadence_th, s.cadence_en)
    const note = tr(s.note_th, s.note_en)
    const metrics = (s.metrics ?? []).join(' · ')
    return `
      <div class="rp-pipeline-card">
        <div class="rp-pipeline-num">${i + 1}</div>
        <div class="rp-pipeline-body">
          <div class="rp-pipeline-name">${escapeHtml(name)}</div>
          <div class="rp-pipeline-agency">${escapeHtml(agency)}</div>
          <div class="rp-pipeline-meta">
            <span class="rp-tag">${escapeHtml(cadence)}</span>
            ${metrics ? `<span class="rp-tag rp-tag-mono">${escapeHtml(metrics)}</span>` : ''}
          </div>
          <div class="rp-pipeline-note">${escapeHtml(note)}</div>
          ${s.url ? `<a href="${escapeHtml(s.url)}" target="_blank" rel="noopener" class="rp-pipeline-link">${escapeHtml(s.url)}</a>` : ''}
        </div>
      </div>`
  }).join('')
  return `
    <section class="rp-section">
      <h2 data-th="4. แหล่งข้อมูล — ท่อสาธารณะ" data-en="4. Data Sources — Public Pipelines">${tr('4. แหล่งข้อมูล — ท่อสาธารณะ', '4. Data Sources — Public Pipelines')}</h2>
      <p>${tr("ระบบใช้ข้อมูลสาธารณะและแสดงสถานะการเชื่อมต่อแยกแต่ละแหล่ง บางแหล่งต้องตั้งค่าการเข้าถึง เช่น IMERG ผ่าน Earthdata และ DustBoy ผ่านโทเคน ดูรายการแหล่งข้อมูลและความพร้อมล่าสุดด้านล่าง แหล่งที่ยังไม่ตั้งค่าหรือหยุดรายงานไม่ใช่ข้อมูลสด", "The system uses public data and reports availability per source. Some feeds need configured access, including Earthdata for IMERG and a DustBoy token. The catalogue below records source status; an unconfigured or silent feed is not live coverage.")}</p>
      <div class="rp-pipeline-grid">${cards || `<p role="status">${tr('รายการแหล่งข้อมูลยังไม่พร้อม กรุณาลองเปิดเอกสารอีกครั้ง', 'The source catalogue is not available yet. Reopen the paper to retry.')}</p>`}</div>
      ${catalog?.jaxa ? `<div class="rp-jaxa-note">
        <strong>JAXA / NASA GIBS:</strong> ${tr(catalog.jaxa.note_th, catalog.jaxa.note_en)}
      </div>` : ''}
    </section>`
}

function sectionScore() {
  return `
    <section class="rp-section">
      <h2 data-th="5. คะแนนเฝ้าระวังรายจังหวัด" data-en="5. The Province Watch Score">${tr('5. คะแนนเฝ้าระวังรายจังหวัด', '5. The Province Watch Score')}</h2>
      <div class="rp-figure">${svgScoreFormula()}</div>
      <div class="rp-figure">${svgRiskBands()}</div>
      <p data-th="น้ำหนักเป็นการเลือกเชิงปฏิบัติการ ไม่ใช่แบบจำลองคุณภาพอากาศที่ปรับเทียบแล้ว PM2.5 จากสถานีภาคพื้นเป็นสัญญาณหลัก (40%) เพราะเป็นค่าที่กระทบสุขภาพโดยตรง พยากรณ์ CAMS ได้ 20% เพราะบอกว่าพรุ่งนี้จะแย่ลงหรือดีขึ้น แนวโน้ม 6 ชม. (15%) จับการสะสมฝุ่นที่กำลังเกิด การระบายอากาศ (15%) เป็นตัวแทนสภาพอากาศปิด — ลมอ่อน + ไม่มีฝน = ฝุ่นสะสม และมลพิษอื่น (PM10 · O₃ · NO₂ · SO₂ · CO, 10%) กันกรณีที่ฝุ่นละเอียดต่ำแต่มลพิษตัวอื่นสูง คะแนนนี้เป็นดัชนีเฝ้าระวังจากข้อมูลจริง ไม่ใช่การพยากรณ์คุณภาพอากาศ" data-en="The weights are a deliberate operational choice, not a calibrated air-quality model. Ground PM2.5 dominates (40%) because it is the direct health signal. The CAMS forecast gets 20% because it says whether tomorrow improves or worsens. The 6-hour trend (15%) catches accumulation as it happens. Ventilation (15%) proxies stagnant conditions — weak wind plus no rain means dust loads up. Other pollutants (PM10 · O₃ · NO₂ · SO₂ · CO, 10%) catch episodes where fine dust is low but another pollutant spikes. The score is a live watch indicator, not an air-quality forecast.">
        ${tr(
          'น้ำหนักเป็นการเลือกเชิงปฏิบัติการ ไม่ใช่แบบจำลองคุณภาพอากาศที่ปรับเทียบแล้ว PM2.5 จากสถานีภาคพื้นเป็นสัญญาณหลัก (40%) เพราะเป็นค่าที่กระทบสุขภาพโดยตรง พยากรณ์ CAMS ได้ 20% แนวโน้ม 6 ชม. (15%) จับการสะสมฝุ่นที่กำลังเกิด การระบายอากาศ (15%) เป็นตัวแทนสภาพอากาศปิด และมลพิษอื่น (10%) กันกรณีมลพิษตัวอื่นสูง คะแนนนี้เป็นดัชนีเฝ้าระวังจากข้อมูลจริง ไม่ใช่การพยากรณ์คุณภาพอากาศ',
          'The weights are a deliberate operational choice, not a calibrated air-quality model. Ground PM2.5 dominates (40%) because it is the direct health signal. The CAMS forecast gets 20%, the 6-hour trend (15%) catches accumulation as it happens, ventilation (15%) proxies stagnant conditions, and other pollutants (10%) catch non-PM2.5 spikes. The score is a live watch indicator, not an air-quality forecast.'
        )}
      </p>
      <div class="rp-figure">${svgAqiBreakpoints()}</div>
      <p class="rp-lead" data-th="จุดตัด PM2.5 ตามเกณฑ์ AQI ไทย พ.ศ. 2566: 15 / 25 / 37.5 / 75 µg/m³ (เฉลี่ย 24 ชม.)" data-en="PM2.5 anchors follow the Thai AQI 2023 breakpoints: 15 / 25 / 37.5 / 75 µg/m³ (24-h mean).">
        ${tr('จุดตัด PM2.5 ตามเกณฑ์ AQI ไทย พ.ศ. 2566: 15 / 25 / 37.5 / 75 µg/m³', 'PM2.5 anchors follow the Thai AQI 2023 breakpoints: 15 / 25 / 37.5 / 75 µg/m³.')}
      </p>
    </section>`
}

function sectionWashout() {
  return `
    <section class="rp-section">
      <h2 data-th="6. ฝนช่วยล้างฝุ่น (Rain Washout)" data-en="6. Rain Washout — the Signature Analysis">${tr('6. ฝนช่วยล้างฝุ่น (Rain Washout)', '6. Rain Washout — the Signature Analysis')}</h2>
      <div class="rp-figure">${svgWashout()}</div>
      <p data-th="ฝนชะล้างอนุภาคในอากาศ (wet deposition / scavenging): เม็ดฝนจับฝุ่นละเอียดแล้วพาลงพื้น ระบบแปลงฝนพยากรณ์ 24 ชม. เป็น % ฝุ่นที่คาดว่าจะถูกชะล้าง แล้วถ่วงด้วยโอกาสเกิดฝน ได้ทั้ง 'ถ้าฝนตกจริงช่วยได้เท่าไร' และ 'คาดหวังได้เท่าไรเมื่อคิดความน่าจะเป็น' ต่อจังหวัด — นี่คือคำตอบของคำถามประจำฤดูฝุ่น: ฝนที่กำลังมาจะช่วยพื้นที่ไหนบ้าง" data-en="Rain scavenges airborne particles (wet deposition): droplets capture fine dust and carry it to the ground. The system converts the 24-h rain forecast into an expected PM2.5 relief percentage, then weights it by the probability of rain — giving both 'how much it helps if it lands' and the probability-weighted expectation per province. This answers the dust-season question: which areas will the incoming rain actually help?">
        ${tr(
          'ฝนชะล้างอนุภาคในอากาศ (wet deposition / scavenging): เม็ดฝนจับฝุ่นละเอียดแล้วพาลงพื้น ระบบแปลงฝนพยากรณ์ 24 ชม. เป็น % ฝุ่นที่คาดว่าจะถูกชะล้าง แล้วถ่วงด้วยโอกาสเกิดฝน — นี่คือคำตอบของคำถามประจำฤดูฝุ่น: ฝนที่กำลังมาจะช่วยพื้นที่ไหนบ้าง',
          'Rain scavenges airborne particles (wet deposition): droplets capture fine dust and carry it to the ground. The system converts the 24-h rain forecast into an expected PM2.5 relief percentage, weighted by rain probability — answering the dust-season question: which areas will the incoming rain actually help?'
        )}
      </p>
    </section>`
}

function sectionEnso() {
  return `
    <section class="rp-section">
      <h2 data-th="7. ENSO เป็นตัวปรับความเสี่ยง (ไม่ใช่ตัวพยากรณ์)" data-en="7. ENSO as a Risk Modulator">${tr('7. ENSO เป็นตัวปรับความเสี่ยง', '7. ENSO as a Risk Modulator')}</h2>
      <div class="rp-figure">${svgEnso()}</div>
      <p data-th="Oceanic Niño Index ดึงทุก 12 ชม. เอลนีโญทำให้แล้งและร้อนกว่าปกติ — ฤดูเผา/ฝุ่นมักรุนแรงขึ้นเพราะฝนที่ช่วยล้างฝุ่นมาน้อย ส่วนลานีญาเพิ่มโอกาสฝนล้างฝุ่น แต่นี่คือปัจจัยก่อนเหตุ ไม่ใช่ตัวพยากรณ์" data-en="The Oceanic Niño Index is fetched every 12 hours. El Niño brings drier, hotter conditions — burning/dust seasons tend to be worse because washout rain is scarce; La Niña raises washout-rain odds. This is a prior, not a predictor.">
        ${tr(
          'Oceanic Niño Index ดึงทุก 12 ชม. เอลนีโญทำให้แล้งและร้อนกว่าปกติ — ฤดูเผา/ฝุ่นมักรุนแรงขึ้นเพราะฝนที่ช่วยล้างฝุ่นมาน้อย ส่วนลานีญาเพิ่มโอกาสฝนล้างฝุ่น',
          'The Oceanic Niño Index is fetched every 12 hours. El Niño brings drier, hotter conditions — burning/dust seasons tend to be worse because washout rain is scarce; La Niña raises washout-rain odds.'
        )}
      </p>
    </section>`
}

function sectionRetention() {
  return `
    <section class="rp-section">
      <h2 data-th="8. การเก็บข้อมูลระยะยาว" data-en="8. Data Retention & Storage">${tr('8. การเก็บข้อมูลระยะยาว', '8. Data Retention & Storage')}</h2>
      <div class="rp-figure">${svgRetention()}</div>
      <p data-th="ฐานข้อมูลที่ให้บริการหน้าจอเก็บข้อมูลดิบ 90 วัน แล้วสรุปเป็นค่ารายชั่วโมง (ต่ำสุด/สูงสุด/เฉลี่ย) ถาวร ตาราง readings ใช้ INSERT OR IGNORE ป้องกันข้อมูลซ้ำ นี่คือนโยบายที่ถูกต้องสำหรับระบบเรียลไทม์ — ฐานข้อมูลที่เล็กคือฐานข้อมูลที่เร็ว และความเร็วบนเส้นทางแจ้งเตือนคือคุณสมบัติด้านความปลอดภัยของชีวิต" data-en="The live database keeps raw readings for 90 days, then collapses them into permanent hourly aggregates (min/max/average). The readings table uses INSERT OR IGNORE to prevent duplicates. This is the correct policy for a real-time system — a small database is a fast database, and speed on the alert path is a life-safety property.">
        ${tr(
          'ฐานข้อมูลที่ให้บริการหน้าจอเก็บข้อมูลดิบ 90 วัน แล้วสรุปเป็นค่ารายชั่วโมงถาวร',
          'The live database keeps raw readings 90 days, then collapses them into permanent hourly aggregates.'
        )}
      </p>

      <h3 data-th="8.1 คลังข้อมูลระยะยาว — บันทึกงานวิจัยถาวร" data-en="8.1 The long-term archive — a permanent research record">
        ${tr('8.1 คลังข้อมูลระยะยาว — บันทึกงานวิจัยถาวร', '8.1 The long-term archive — a permanent research record')}
      </h3>
      <p data-th="การลบข้อมูลดิบหลัง 90 วันทำให้รายละเอียดระดับต่ำกว่าชั่วโมงและประวัติการทำงานทั้งหมดหายไปเป็นหน้าต่างเลื่อน คำถามที่มีค่าจริงหลังผ่านไปหนึ่งหรือสองปีต้องใช้รายละเอียดนั้น จึงมีกระบวนการแยกต่างหาก (archive-longterm.mjs) คัดลอกสตรีมข้อมูลแบบเพิ่มต่อท้ายทั้งหมด — readings, alerts, events, ingest_runs, ข่าว, คุณภาพน้ำ, การยกระดับ — ออกไปยังฐานข้อมูลแยกบนไดรฟ์ 8 TB ก่อนที่นโยบายลบจะทำลาย ไม่มีการลบใด ๆ ในคลังนี้ ทั้ง AirDash และ FloodDash เขียนลงฐานเดียวกัน ทำให้เชื่อมโยงข้อมูลข้ามระบบได้ (เช่น ฝนกับ PM2.5)" data-en="Deleting raw rows after 90 days means sub-hourly detail and the entire operational history evaporate on a rolling window. The questions that are actually worth asking after a year or two need exactly that detail. A separate process (archive-longterm.mjs) therefore copies every append-only stream — readings, alerts, events, ingest_runs, news, water quality, escalations — out to a standalone database on an 8 TB drive before retention destroys it. Nothing is ever deleted from the archive. Both AirDash and FloodDash write to the same database, which is what makes cross-system joins (rain vs PM2.5) possible at all.">
        ${tr(
          'กระบวนการแยกคัดลอกสตรีมข้อมูลทั้งหมดไปยังฐานข้อมูลถาวรบนไดรฟ์ 8 TB ก่อนที่นโยบายลบ 90 วันจะทำลาย — ทั้งสองระบบใช้ฐานเดียวกันเพื่อให้วิเคราะห์ข้ามระบบได้',
          'A separate process copies every stream to a permanent database on an 8 TB drive before the 90-day retention destroys it — both systems share one database so cross-system analysis is possible.'
        )}
      </p>
      <p class="rp-note" data-th="ความปลอดภัย: ฐานข้อมูลที่ให้บริการเปิดแบบอ่านอย่างเดียว (read-only) คลังจึงไม่สามารถทำให้ข้อมูลการผลิตเสียหายหรือล็อกได้ กระบวนการทำงานแยกจาก event loop ของเซิร์ฟเวอร์ และล้มเหลวแบบนุ่มนวล (ถ้าไดรฟ์ไม่ได้เชื่อมต่อก็เพียงบันทึกและออก)" data-en="Safety: the live databases are opened read-only, so the archiver cannot corrupt or lock production data; it runs off the server event loop and fails soft (if the drive is unmounted it simply logs and exits).">
        ${tr(
          'ความปลอดภัย: เปิดฐานข้อมูลผลิตแบบอ่านอย่างเดียว แยกจาก event loop และล้มเหลวแบบนุ่มนวล',
          'Safety: live DBs opened read-only, off the event loop, fails soft.'
        )}
      </p>
    </section>`
}

function sectionLimitations() {
  const items = [
    { th: 'คะแนนเฝ้าระวังเป็นตัวบ่งชี้เชิงประเมิน ไม่ใช่การพยากรณ์คุณภาพอากาศ', en: 'The watch score is a heuristic indicator, not an air-quality forecast.' },
    { th: 'สัดส่วนฝนล้างฝุ่นเป็นค่าประมาณอันดับหนึ่งจากงานวิจัย wet deposition ไม่ได้ปรับเทียบรายพื้นที่', en: 'The washout relief ratios are first-order estimates from wet-deposition literature, not locally calibrated.' },
    { th: 'พยากรณ์ CAMS เป็น grid ระดับภูมิภาค อาจพลาดหุบเขาปิดหรือแหล่งกำเนิดเฉพาะจุด (โรงโม่ ไฟป่าใหม่)', en: 'The CAMS forecast is a regional grid — it can miss enclosed valleys or point sources (quarries, fresh fires).' },
    { th: 'สถานีวัดกระจุกตัวในเมือง อำเภอรอบนอกอาจไม่มีสถานีในรัศมีหลายสิบกิโลเมตร', en: 'Ground stations cluster in cities; outlying districts can be tens of kilometres from the nearest monitor.' },
    { th: 'ENSO เป็นบริบทตามฤดูกาล ไม่ใช่ตัวพยากรณ์ระยะสั้น', en: 'The ENSO chip is seasonal context, not a short-term predictor.' },
    { th: 'ข่าว RSS กรองด้วยคำค้น (ฝุ่น PM2.5 หมอกควัน ไฟป่า การเผา) ไม่ใช่ข่าวท้องถิ่นครบถ้วน', en: 'The news RSS is keyword-filtered (dust, PM2.5, haze, wildfire, burning) and not a substitute for local news.' },
    { th: 'แชทบอทตอบจากข้อมูลใน SQLite และไฟล์ความรู้เท่านั้น ไม่เห็นสิ่งที่หน่วยงานไม่เผยแพร่', en: 'The chatbot is grounded in SQLite numbers and knowledge files; it cannot see what agencies do not publish.' },
  ]
  const list = items.map((it) => `<li>${tr(it.th, it.en)}</li>`).join('')
  return `
    <section class="rp-section">
      <h2 data-th="9. ข้อจำกัดที่ต้องพูดตรง ๆ" data-en="9. Honest Limitations">${tr('9. ข้อจำกัดที่ต้องพูดตรง ๆ', '9. Honest Limitations')}</h2>
      <ul class="rp-limitations">${list}</ul>
      <div class="rp-warning" data-th="ฟังประกาศทางการของ คพ. / กรมอุตุฯ / กรมควบคุมโรค เสมอ ระบบนี้จัดทำเพื่อจัดลำดับความสนใจ ไม่ใช่เพื่อออกประกาศเตือนภัย" data-en="Always follow official PCD / TMD / DDC guidance. This system is for prioritisation, not for issuing alerts.">
        ⚠ ${tr('ฟังประกาศทางการของ คพ. / กรมอุตุฯ / กรมควบคุมโรค เสมอ — ระบบนี้จัดทำเพื่อจัดลำดับความสนใจ ไม่ใช่เพื่อออกประกาศเตือนภัย', 'Always follow official PCD / TMD / DDC guidance — this system is for prioritisation, not for issuing alerts.')}
      </div>
    </section>`
}

// ── §10 What the Record Shows ───────────────────────────────────────────────
// Everything above describes the system. This section describes the data the
// system has already collected — drawn from live aggregates, not from prose.
// Each figure states the population it summarises, because "we have been
// collecting for a while" is only an argument once the reader can see how
// much and over what window.

function sectionRecord() {
  return `
    <section class="rp-section rp-section-record">
      <h2 data-th="10. สิ่งที่ข้อมูลที่เก็บมาบอกแล้ว" data-en="10. What the Record Shows">
        ${tr('10. สิ่งที่ข้อมูลที่เก็บมาบอกแล้ว', '10. What the Record Shows')}
      </h2>
      <p>${tr('แผนภูมิต่อไปนี้ดึงจากตารางสรุปสดของฐานข้อมูล ทุกภาพระบุหน่วย ช่วงเวลา และขนาดตัวอย่างของตัวเอง ไม่ใช้จำนวนสถานีหรือจำนวนการแจ้งเตือนที่เขียนไว้ล่วงหน้าแทนหลักฐาน', 'The following figures use live database aggregates. Each states its units, period and sample size; hard-coded station or alert totals are not substitutes for evidence.')}</p>

      <div class="rp-note"><h3>${tr('จากข้อมูลดิบสู่การเตรียมตัว','From raw evidence to preparation')}</h3>
      <p>${tr('เริ่มจากค่าฝุ่นที่พื้นและเวลาตรวจวัด → ดูจุดความร้อนย้อนหลัง (ไม่ใช่พื้นที่เผา) → ตรวจทิศลมและแบบจำลอง PM2.5 → ดูฝนจริงกับฝนคาดการณ์แยกกัน → เตรียมห้องอากาศสะอาดและตรวจปลายทางก่อนเดินทาง แผง Haze preparation ในภาพรวมเชื่อมหลักฐานเหล่านี้ให้รายจังหวัด', 'Start with surface PM and observation time → inspect recent heat detections (not burned area) → check wind and the PM model → distinguish observed rain from forecast rain → prepare cleaner indoor air and check destination conditions before travel. The Haze preparation panel in Overview joins these signals by province.')}</p>
      <p>${tr('ลมรายวันเป็นเพียงเบาะแสว่าควันอาจพัดมาจากไหน ไม่ใช่เวลาถึงหรือความเข้มข้น ฝุ่น AOD จากดาวเทียมอยู่ทั้งเสาบรรยากาศ ไม่ใช่เรดาร์ค่าฝุ่นที่พื้น ฝนไม่ได้รับประกันว่าฝุ่นลด ต้องตรวจวัดซ้ำ', 'Daily wind indicates where smoke may come from, not arrival time or concentration. Satellite AOD is a column measurement, not surface pollution radar. Rain does not guarantee a drop in PM; recheck the monitors.')}</p></div>
      <h3>${tr('เฝ้าระวังอากาศและน้ำในภูมิภาค','Regional air and flood watch')}</h3>
      <p>${tr('มุมมองเอเชียตะวันออกเฉียงใต้เพิ่มรายงานน้ำท่วม GDACS ย้อนหลัง 14 วัน ควบคู่จุดไฟและค่าฝุ่น กรองประเทศและเวลา ตรวจความสดของการดึงข้อมูลทุก 30 นาที ข้อมูลเกิน 6 ชั่วโมงไม่ใช้บนแผนที่ จุด FL เป็นจุดอ้างอิงเหตุการณ์ ไม่ใช่ขอบเขตน้ำท่วมหรือเวลาที่น้ำจะถึง', 'The Southeast Asia view joins 14-day GDACS flood reports with fire and air evidence. Country and time checks precede mapping; collection runs every 30 minutes and reports are withheld after six hours without a successful retrieval. FL locations are event centroids, not inundation boundaries or flood-arrival estimates.')}</p>
      <p>${tr('สีเตือน GDACS บอกผลกระทบด้านมนุษยธรรม ไม่ใช่ความลึกหรือความปลอดภัยบนถนน ไม่มีรายงานไม่เท่ากับไม่มีน้ำท่วม FloodDash ให้การประเมินเฉพาะไทย โดยตรวจทั้งเวลาต้นทางและเวลารับข้อมูล ฝนที่อาจล้างฝุ่นอาจเพิ่มความเสี่ยงน้ำท่วม จึงแยกหลักฐานอากาศและน้ำ ไม่ผสมเป็นคะแนนเดียว', 'GDACS alert colours describe humanitarian impact, not water depth or road safety; no report is not an all-clear. Thailand assessments reuse FloodDash with both source and retrieval freshness checks. Rain that may reduce dust may also raise flood risk: air and water evidence remain separate, without a blended score.')}</p>
      <p><a href="/region">${tr('เปิดเฝ้าระวังภูมิภาค','Open regional watch')}</a> · <a href="https://www.gdacs.org/Documents/2025/GDACS_API_quickstart_v2.pdf" target="_blank" rel="noopener">GDACS API / methodology</a> · <a href="https://flood.nonarkara.org/" target="_blank" rel="noopener">FloodDash Thailand</a></p>
      <h3 data-th="10.1 รูปแบบรายวัน — PM2.5 ทั้งประเทศตามชั่วโมง" data-en="10.1 The diurnal cycle — national PM2.5 by hour">
        ${tr('10.1 รูปแบบรายวัน — PM2.5 ทั้งประเทศตามชั่วโมง', '10.1 The diurnal cycle — national PM2.5 by hour')}
      </h3>
      <figure class="rp-figure" id="rp-rec-diurnal">
        <p class="rp-cv-loading">${tr('กำลังโหลด…', 'Loading…')}</p>
      </figure>

      <h3 data-th="10.2 รายเดือนแยกตามภาค — ฤดูเผา vs ฤดูฝน" data-en="10.2 Monthly by region — burning season against monsoon">
        ${tr('10.2 รายเดือนแยกตามภาค — ฤดูเผา vs ฤดูฝน', '10.2 Monthly by region — burning season against monsoon')}
      </h3>
      <figure class="rp-figure" id="rp-rec-regions">
        <p class="rp-cv-loading">${tr('กำลังโหลด…', 'Loading…')}</p>
      </figure>

      <h3 data-th="10.3 บันทึกการแจ้งเตือน — ระบบแจ้งเตือนอะไรไปบ้าง" data-en="10.3 The alert ledger — what the system has actually flagged">
        ${tr('10.3 บันทึกการแจ้งเตือน — ระบบแจ้งเตือนอะไรไปบ้าง', '10.3 The alert ledger — what the system has actually flagged')}
      </h3>
      <figure class="rp-figure" id="rp-rec-alerts">
        <p class="rp-cv-loading">${tr('กำลังโหลด…', 'Loading…')}</p>
      </figure>

      <h3 data-th="10.4 เครือข่ายเซ็นเซอร์ — สถานีไหนยังทำงาน" data-en="10.4 The sensor network — which stations are still talking">
        ${tr('10.4 เครือข่ายเซ็นเซอร์ — สถานีไหนยังทำงาน', '10.4 The sensor network — which stations are still talking')}
      </h3>
      <figure class="rp-figure" id="rp-rec-network">
        <p class="rp-cv-loading">${tr('กำลังโหลด…', 'Loading…')}</p>
      </figure>

      <p class="rp-note">${tr(
        'ข้อจำกัด: ค่าเฉลี่ยรวมข้อมูลสถานี Air4Thai กับแบบจำลอง CAMS ในอดีต ทั้งข้อมูลดิบและข้อมูลรวมรายชั่วโมง จำนวนแถวไม่ใช่จำนวนตัวอย่างอิสระ และไม่ใช่ค่าเฉลี่ยถ่วงน้ำหนักประชากร รายเดือนรวมตามเดือนปฏิทิน ไม่ใช่การพิสูจน์สาเหตุของฤดูเผา เครือข่ายรวมทุกแหล่งข้อมูล ไม่ใช่เฉพาะ PM2.5',
        'Limits: profiles combine Air4Thai station readings and historical CAMS model values, using raw and hourly aggregate rows. Row counts are not independent samples or population weights. Monthly values group calendar months and do not establish burning as a cause. The network includes all sources, not only PM2.5 monitors.'
      )}</p>
      <p class="rp-api-inline">
        <code>GET /api/patterns</code> ·
        <code>GET /api/alerts/summary</code> ·
        <code>GET /api/sensors/health?summary=1</code>
      </p>
    </section>`
}

// ── §11 Computer Vision ─────────────────────────────────────────────────────
// The camera-haze pipeline, shown as a research artefact rather than a
// product feature. Everything here is deliberately framed as evidence and
// never as a reading: the API itself returns `calibrated: false` and the
// count of withheld samples, and the UI is required to lead with both.

const CV_FEATURES = [
  { key: 'contrast_loss', th: 'ความคมชัดลดลง', en: 'Contrast loss %', why_th: 'ภาพขุ่นลงเท่าไรเมื่อเทียบกับภาพวันอากาศใสของกล้องเดียวกัน — สัญญาณหลัก', why_en: 'How much hazier the frame is than this camera\'s own clear-day reference — the primary signal.' },
  { key: 'dark_channel', th: 'Dark channel', en: 'Dark channel', why_th: 'ค่าความสว่างต่ำสุดในบล็อกเล็ก ๆ ทั่วภาพ หมอกควันทำให้ค่านี้สูงขึ้น', why_en: 'Minimum brightness in small patches across the frame; aerosol haze raises it.' },
  { key: 'edge_decay', th: 'ขอบจางลง', en: 'Edge decay', why_th: 'ขอบอาคาร/ต้นไม้ระยะไกลจางลงแค่ไหน — ระยะทางที่มองเห็นได้จริง', why_en: 'How quickly distant edges fade — an optical proxy for visibility range.' },
  { key: 'saturation', th: 'ความอิ่มตัวของสี', en: 'Saturation', why_th: 'หมอกควันทำให้สีซีดลง ฝนและหมอกก็เช่นกัน จึงต้องใช้ร่วมกับตัวอื่น', why_en: 'Haze desaturates colour — but so do rain and fog, so it never stands alone.' },
  { key: 'warm_bias', th: 'โน้มอุ่น', en: 'Warm bias', why_th: 'ควันไฟมักอมแดง/เหลืองกว่าหมอกที่อมฟ้า ใช้แยก tint ได้ระดับหนึ่ง', why_en: 'Smoke tends to bias warmer than blue-white fog; used only to hint at tint.' },
  { key: 'mean_luma', th: 'ความสว่างเฉลี่ย', en: 'Mean luma', why_th: 'ใช้คัดภาพมืดออก — ตอนกลางคืนทุกอย่างดูเหมือนหมอกควัน', why_en: 'Used to withhold low-light frames: at night everything looks like haze.' },
]

function sectionVision() {
  const feats = CV_FEATURES.map((f) => `
    <div class="rp-cv-feat">
      <code>${f.key}</code>
      <span class="rp-cv-feat-name" data-th="${f.th}" data-en="${f.en}">${tr(f.th, f.en)}</span>
      <span class="rp-cv-feat-why" data-th="${f.why_th}" data-en="${f.why_en}">${tr(f.why_th, f.why_en)}</span>
    </div>`).join('')
  return `
    <section class="rp-section rp-section-vision">
      <h2 data-th="11. คอมพิวเตอร์วิชั่น — กล้องที่มองเห็นหมอกควัน" data-en="11. Computer Vision — Cameras That See Haze">
        ${tr('11. คอมพิวเตอร์วิชั่น — กล้องที่มองเห็นหมอกควัน', '11. Computer Vision — Cameras That See Haze')}
      </h2>
      <p data-th="สถานีวัดมีไม่ถึงร้อยละหนึ่งของพื้นที่ที่คนอยู่ แต่กล้อง CCTV มีอยู่ทั่วประเทศ ระบบนี้หยิบภาพจากกล้องที่เข้าถึงได้ แล้วเทียบกับภาพวันอากาศใสของกล้องเดียวกันในช่วงเวลาใกล้กัน ถ้าความคมชัดลดลงและ dark channel สูงขึ้นพร้อมกัน กล้องนั้นถูกจัดว่า possible-haze ผลรวมระดับจังหวัดคือหลักฐานประกอบคำตัดสิน ไม่ใช่ค่า PM2.5" data-en="Ground stations do not cover a fraction of where people live; cameras do. This pipeline takes frames from every camera it can reach and compares each one against that same camera's own clear-day reference at a similar hour. When contrast falls and the dark channel rises together, the camera is flagged possible-haze; the per-province roll-up corroborates the verdict. It never produces a µg/m³ number.">
        ${tr(
          'สถานีวัดมีไม่ถึงร้อยละหนึ่งของพื้นที่ที่คนอยู่ แต่กล้อง CCTV มีทั่วประเทศ — ระบบนี้เทียบภาพแต่ละกล้องกับภาพวันอากาศใสของกล้องเดียวกัน แล้วสรุปเป็นหลักฐานประกอบ ไม่ใช่ค่า PM2.5',
          'Ground stations do not cover a fraction of where people live; cameras do. Each frame is compared against that camera\'s own clear-day reference and rolled up as corroborating evidence — never a µg/m³ number.'
        )}
      </p>

      <h3 data-th="11.1 ตัวชี้วัดที่วัดจากภาพ" data-en="11.1 What is measured from a frame">
        ${tr('11.1 ตัวชี้วัดที่วัดจากภาพ', '11.1 What is measured from a frame')}
      </h3>
      <div class="rp-cv-feats">${feats}</div>

      <div class="rp-cv-live" id="rp-cv-live" aria-live="polite">
        <p class="rp-cv-loading" data-th="กำลังโหลดหลักฐานจากกล้อง…" data-en="Loading camera evidence…">${tr('กำลังโหลดหลักฐานจากกล้อง…', 'Loading camera evidence…')}</p>
      </div>

      <p class="rp-note" data-th="ข้อจำกัดของวิธีนี้: หมอก ฝน และเลนส์สกปรก ให้ผลคล้ายหมอกควันได้ ภาพมืด ภาพว่าง ภาพค้าง และมุมกล้องที่เปลี่ยน ถูกตัดออกทั้งหมด และต้องมีภาพอ้างอิงอย่างน้อย 3 ภาพก่อนที่กล้องจะถูกตัดสิน กล้องที่ยังไม่มี baseline จะขึ้นเป็น baseline-needed ไม่ใช่ค่าศูนย์" data-en="Method limits: fog, rain and a dirty lens all look like haze. Low-light, blank, frozen and changed views are withheld outright, and a camera needs at least three comparable daylight samples before it can be judged. A camera without a baseline is reported as baseline-needed — never as a zero.">
        ${tr(
          'ข้อจำกัด: หมอก ฝน และเลนส์สกปรก ให้ผลคล้ายหมอกควันได้ ภาพมืด/ว่าง/ค้างถูกตัดออก และต้องมีภาพอ้างอิงอย่างน้อย 3 ภาพ — กล้องที่ยังไม่มี baseline ขึ้นเป็น baseline-needed ไม่ใช่ค่าศูนย์',
          'Method limits: fog, rain and a dirty lens all look like haze. Low-light, blank, frozen and changed views are withheld, and a camera needs at least three comparable daylight samples — without a baseline it is baseline-needed, never a zero.'
        )}
      </p>
      <p class="rp-api-inline">
        <code>GET /api/haze-vision</code> ·
        <code>GET /api/haze-evidence</code> ·
        <code>GET /api/cctv/frame?camera=&lt;key&gt;</code>
      </p>
    </section>`
}

function sectionResearchDirections() {
  // Concrete, answerable research questions the long-term archive + the
  // satellite AOD layer make possible. Each pairs a question with the
  // exact data now on hand to answer it — this is the "so what can we
  // actually DO with a year of data" section, aimed at researchers,
  // journalists and provincial health officers, not just the curious.
  const q = (th_q, en_q, th_how, en_how) => `
    <li class="rp-rq">
      <div class="rp-rq-q" data-th="${th_q}" data-en="${en_q}">${tr(th_q, en_q)}</div>
      <div class="rp-rq-how" data-th="${th_how}" data-en="${en_how}">${tr(th_how, en_how)}</div>
    </li>`
  return `
    <section class="rp-section rp-section-rq">
      <h2 data-th="12. ทิศทางการวิจัย — สิ่งที่ข้อมูลชุดนี้ตอบได้" data-en="12. Research Directions — What This Data Can Answer">
        ${tr('12. ทิศทางการวิจัย — สิ่งที่ข้อมูลชุดนี้ตอบได้', '12. Research Directions — What This Data Can Answer')}
      </h2>
      <p data-th="เมื่อคลังข้อมูลระยะยาวสะสมไปหลายฤดูกาล คำถามเชิงนโยบายที่ตอบไม่ได้ด้วยข้อมูลชั่วขณะจะเริ่มตอบได้ ต่อไปนี้คือคำถามที่มีข้อมูลพร้อมตอบอยู่แล้ว — แต่ละข้อระบุว่าใช้ตารางหรือชั้นข้อมูลใด" data-en="As the long-term archive accumulates across seasons, policy questions that a snapshot cannot answer become answerable. These are questions the data on hand can already address — each names the table or layer that answers it. This is an open invitation: the full dataset is downloadable (§14), and third-party historical sets are catalogued in the research notes.">
        ${tr(
          'เมื่อคลังข้อมูลระยะยาวสะสมไปหลายฤดูกาล คำถามเชิงนโยบายที่ตอบไม่ได้ด้วยข้อมูลชั่วขณะจะเริ่มตอบได้ ต่อไปนี้คือคำถามที่มีข้อมูลพร้อมตอบอยู่แล้ว — แต่ละข้อระบุว่าใช้ตารางหรือชั้นข้อมูลใด เป็นคำเชิญเปิด: ชุดข้อมูลเต็มดาวน์โหลดได้ที่ §14 และชุดข้อมูลประวัติภายนอกมีบันทึกไว้ในเอกสารวิจัย',
          'As the archive accumulates across seasons, policy questions become answerable — the full dataset is downloadable (§14), and third-party historical sets are catalogued in the research notes.'
        )}
      </p>
      <ul class="rp-rq-list">
        ${q(
          'ฝนล้างฝุ่นได้จริงเท่าที่โมเดลบอกไหม?',
          'Does rain actually clear the air by as much as the model predicts?',
          'เชื่อมค่า PM2.5 รายชั่วโมงกับปริมาณฝนรายชั่วโมงในคลังข้อมูลเดียวกัน (ทั้งสองระบบอยู่ฐานเดียว) แล้วเทียบการลดลงที่วัดได้จริงกับสัมประสิทธิ์ wet-deposition ในข้อ 6',
          'Join hourly PM2.5 to hourly rainfall in the shared archive (both systems, one database) and compare the measured drop against the wet-deposition coefficients in §6.',
        )}
        ${q(
          'ฤดูเผาปีนี้แย่กว่าหรือดีกว่าปีที่แล้ว?',
          'Is this burning season worse or better than last year?',
          'เทียบค่าเฉลี่ยรายชั่วโมงรายจังหวัดในคลังข้อมูลข้ามปี พร้อมบริบท ENSO (ข้อ 7) เพื่อแยกผลของสภาพอากาศออกจากผลของการเผา',
          'Compare per-province hourly means across years in the archive, with ENSO context (§7) to separate the weather signal from the burning signal.',
        )}
        ${q(
          'หมอกควันข้ามแดนมาถึงก่อนสถานีภาคพื้นดินจับได้กี่ชั่วโมง?',
          'How many hours ahead of the ground stations does transboundary smoke arrive?',
          'ชั้นละอองลอยดาวเทียม (AOD) แสดงแนวควันที่ลอยเข้ามาเหนือลม เทียบเวลาที่ AOD สูงขึ้นกับเวลาที่ PM2.5 ปลายลมพุ่ง — วัด lead time จริงของแต่ละจังหวัดชายแดน',
          'The satellite AOD layer shows a plume advecting in from upwind; compare when AOD rises against when downwind PM2.5 spikes to measure each border province\'s real lead time.',
        )}
        ${q(
          'เซ็นเซอร์ตัวไหนเสียก่อนเมื่อเหตุการณ์ฝุ่นเริ่มก่อตัว?',
          'Which sensors fail first as an episode builds?',
          'ตาราง ingest_runs และ events ในคลังข้อมูลบันทึกความน่าเชื่อถือของทุกท่อและทุกสถานีย้อนหลัง — หาสถานีที่ค่าหายหรือค้างซ้ำ ๆ ก่อนช่วงฝุ่นหนัก เพื่อจัดลำดับการซ่อมบำรุงเชิงรุก',
          'The archive\'s ingest_runs and events tables hold every pipeline\'s and station\'s reliability history — find monitors that repeatedly go silent or flatline just before heavy episodes, to prioritise preventive maintenance.',
        )}
        ${q(
          'การยกระดับความเสี่ยงกระจุกตัวช่วงกลางคืน (ที่ไม่มีใครเฝ้า) หรือไม่?',
          'Do risk escalations cluster at night, when nobody is watching?',
          'ตาราง escalations (FloodDash) และ alerts ติดธงเหตุการณ์ช่วง 22:00–06:00 — วิเคราะห์ว่าช่วงเวลาใดต้องการการแจ้งเตือนอัตโนมัติมากที่สุด',
          'The escalations (FloodDash) and alerts tables flag events in the 22:00–06:00 window — analyse which hours most need automated push, precisely because a human operator is least likely to catch them.',
        )}
        ${q(
          'การเผาแบบไหนผลัก PM2.5 ขึ้น — ป่าสงวน ริมถนน หรือเกษตร?',
          'Which kind of fire actually pushes PM2.5 — forest reserve, roadside, or agriculture?',
          'ชุดข้อมูลภายนอกที่สำรองไว้ (บันทึกงานวิจัย tableau-datasets) มีจุดร้อนรายวันแยกตามการใช้ที่ดิน — ป่าสงวน / ริมทางหลวง / เกษตร — ของ 5 จังหวัดชายแดนแม่น้ำโขง ปี 2020–2024 ควบคู่กับค่า PM2.5 รายวัน',
          'The backed-up external sets (research note tableau-datasets) carry daily hotspots split by land use — forest reserve / roadside / agriculture — for five Mekong-border provinces 2020–2024, alongside daily PM2.5.',
        )}
      </ul>
    </section>`
}

function sectionCitations() {
  const cites = [
    // Danger Score (Section 2) citations — peer-reviewed coefficients.
    'Scortichini, M. et al. (2022). Joint effect of heat and air pollution on mortality in 620 cities of 36 countries. Environment International 181, 108250. (PM + heat synergy, 22.6M deaths, 2.4× amplification)',
    'Liu, X. et al. (2023). Hygroscopic properties of particulate matter and effects of their interaction with weather. Atmosphere 14(8), PMC8361198. (f(RH) growth factor, 1.76× from 20→90% RH, accelerates >80%)',
    'Seinfeld, J. H. & Pandis, S. N. (2016). Atmospheric Chemistry and Physics: From Air Pollution to Climate Change. 3rd ed., Wiley. (wet deposition, below-cloud scavenging, deliquescence RH)',
    'Henzing, J. S. et al. (2006). Parameterization of below-cloud scavenging for polydisperse fine mode aerosols. Atmos. Chem. Phys. 6, 4703–4722. (Λ = a·R^b, a ≈ 8×10⁻⁵, b ≈ 0.65 for accumulation-mode PM2.5)',
    'Wang, X. et al. (2010). Below-cloud scavenging by rain of atmospheric gases and particulates. Atmos. Environ. 45. (continuous-collection-equation framework)',
    'AirDash implementation: server/washout-curve.js — stepped rain-relief heuristic; not a direct solution of scavenging-rate equations.',
    // Noise (Section 2.5) — peer-reviewed coefficients.
    'WHO (2018). Environmental Noise Guidelines for the European Region. (recommended 53 dB Lden for road traffic, cardiovascular protection)',
    'Kempen, E. van et al. (2018). WHO Environmental Noise Guidelines for the European Region: A Systematic Review on Environmental Noise and Cardiovascular and Metabolic Effects. PMC5858448. (meta-analysis of 7 cohorts, RR = 1.08 per 10 dB for IHD)',
    'Gan, W. Q. et al. (2012). Association of Long-term Exposure to Community Noise and Traffic-related Air Pollution with Coronary Heart Disease Mortality. American Journal of Epidemiology 175(9), 898. (HR = 1.09 per 10 dB for CHD mortality after PM adjustment)',
    'Münzel, T. et al. (2022). Transportation noise pollution as a cardiovascular risk factor. PMC12810149. (5% rise in CV mortality per 10 dB(A), independent of air pollution)',
    'AIRCARD Study (2025). Traffic noise, air pollution, and cardiovascular outcomes. European Heart Journal 46(Suppl 1) ehaf784.4606. (HR = 1.075 per 14.9 dB for MACE after air-pollution adjustment — confirms noise is an INDEPENDENT amplifier)',
    'EEA (2024). Health risks caused by environmental noise in Europe. (48,000 new heart disease cases and 12,000 premature deaths annually in Europe attributable to long-term noise exposure)',
    // Air Watch Score (Section 3) and air-quality context.
    'Pollution Control Department (2023). Thai AQI revision — PM2.5 breakpoints 15/25/37.5/75 µg/m³.',
    'WHO (2021). Global Air Quality Guidelines: PM2.5 and PM10.',
    'Copernicus CAMS air-quality forecast via Open-Meteo: open-meteo.com/en/docs/air-quality-api',
    'NOAA CPC — Oceanic Niño Index: cpc.ncep.noaa.gov/data/indices/oni.ascii.txt',
    // Source data citations.
    'Pollution Control Department (PCD) Air4Thai: air4thai.pcd.go.th',
    'Pollution Control Department (PCD) Noise4Thai / Sound24Thai: noisemonitor.net (30 stations, 24h Leq)',
    'GISTDA PM2.5 real-time API: pm25.gistda.or.th/rest/getPm25byProvince (satellite + ground fusion, hourly)',
    'Hydro-Informatics Institute (HII) ThaiWater rain telemetry: thaiwater.net',
    'NASA GPM IMERG precipitation: gpm.nasa.gov/data/imerg',
    'Open-Meteo weather forecast: open-meteo.com/en/docs',
    'Smart City Thailand Office: smartcitythailand.or.th',
    'JAXA GSMaP / Himawari: earth.jaxa.jp · eorc.jaxa.jp/ptree',
    'NASA GIBS: gibs.earthdata.nasa.gov',
    'data.go.th — Open Government Data of Thailand (146 air-quality + 19 noise-pollution datasets indexed)',
    // Computer-vision evidence (Section 10) and the third-party historical
    // sets catalogued in knowledge/tableau-datasets.md (2026-10-14).
    'AirDash camera haze pipeline — per-camera clear-day baseline, contrast loss + dark channel (server/vision/hazeVision.js, hazeEvidence.js); GET /api/haze-vision, GET /api/haze-evidence',
    'Third-party Thai PM2.5 workbooks from Tableau Public, 2018–2026 — district-level 2024–26, station-level 2018–21, land-use-classified hotspots 2020–24; provenance and column dictionary in knowledge/tableau-datasets.md',
  ]
  const list = cites.map((c) => `<li>${c}</li>`).join('')
  return `
    <section class="rp-section">
      <h2 data-th="13. อ้างอิงและเอกสารที่เกี่ยวข้อง" data-en="13. Citations & References">${tr('13. อ้างอิงและเอกสารที่เกี่ยวข้อง', '13. Citations & References')}</h2>
      <ul class="rp-citations">${list}</ul>
    </section>`
}

function sectionDownload() {
  return `
    <section class="rp-section rp-download-section">
      <h2 data-th="14. ดาวน์โหลดชุดข้อมูล" data-en="14. Download the Dataset">${tr('14. ดาวน์โหลดชุดข้อมูล', '14. Download the Dataset')}</h2>
      <p class="rp-lead" data-th="ข้อมูลทุกค่าที่ AirDash เก็บถาวร (hourly aggregates) พร้อมข้อมูล metadata ของสถานี สามารถดาวน์โหลดเป็น CSV เพื่อวิเคราะห์ต่อได้ทันที สำหรับข้อมูลย้อนหลังก่อนที่ AirDash จะเริ่มเก็บ ดูบันทึกงานวิจัย knowledge/tableau-datasets.md" data-en="Every permanent hourly aggregate AirDash has stored, with full station metadata, downloadable as CSV for offline analysis. For pre-AirDash history, see the research note knowledge/tableau-datasets.md.">
        ${tr(
          'ข้อมูลทุกค่าที่ AirDash เก็บถาวร พร้อม metadata ของสถานี ดาวน์โหลดเป็น CSV ได้ทันที — ประวัติก่อนหน้าดูได้ในบันทึกงานวิจัย knowledge/tableau-datasets.md',
          'Every permanent hourly aggregate AirDash has stored, with full station metadata, downloadable as CSV — for earlier history see the research note knowledge/tableau-datasets.md.'
        )}
      </p>
      <div class="rp-download-actions">
        <button class="rp-download-btn" id="rp-download-full">
          <span class="rp-download-icon">⬇</span>
          <span class="rp-download-label" data-th="ดาวน์โหลดข้อมูลทั้งหมด (CSV)" data-en="Download Full Dataset (CSV)">${tr('ดาวน์โหลดข้อมูลทั้งหมด (CSV)', 'Download Full Dataset (CSV)')}</span>
        </button>
        <button class="rp-download-btn rp-download-btn--weekly" id="rp-download-weekly">
          <span class="rp-download-icon">📦</span>
          <span class="rp-download-label" data-th="ดาวน์โหลดชุดข้อมูลรายสัปดาห์ (.tar.gz)" data-en="Download Weekly Archive (.tar.gz)">${tr('ดาวน์โหลดชุดข้อมูลรายสัปดาห์ (.tar.gz)', 'Download Weekly Archive (.tar.gz)')}</span>
        </button>
        <div class="rp-download-meta" id="rp-download-meta"></div>
        <div class="rp-download-meta" id="rp-download-weekly-meta"></div>
      </div>
      <div class="rp-dict">
        <h3 data-th="พจนานุกรมข้อมูล (Data Dictionary)" data-en="Data Dictionary">${tr('พจนานุกรมข้อมูล', 'Data Dictionary')}</h3>
        <table class="rp-dict-table">
          <thead><tr><th>Column</th><th>Type</th><th data-th="คำอธิบาย" data-en="Description">${tr('คำอธิบาย', 'Description')}</th></tr></thead>
          <tbody>
            <tr><td><code>date</code></td><td>text</td><td data-th="วันที่ YYYY-MM-DD" data-en="Date YYYY-MM-DD">${tr('วันที่ YYYY-MM-DD', 'Date YYYY-MM-DD')}</td></tr>
            <tr><td><code>hour</code></td><td>text</td><td data-th="ชั่วโมง YYYY-MM-DDTHH:00" data-en="Hour YYYY-MM-DDTHH:00">${tr('ชั่วโมง YYYY-MM-DDTHH:00', 'Hour YYYY-MM-DDTHH:00')}</td></tr>
            <tr><td><code>source</code></td><td>text</td><td data-th="รหัสแหล่งข้อมูล (air4thai, thaiwater_rain, ฯลฯ)" data-en="Source ID (air4thai, thaiwater_rain, etc.)">${tr('รหัสแหล่งข้อมูล', 'Source ID')}</td></tr>
            <tr><td><code>station_key</code></td><td>text</td><td data-th="รหัสสถานี" data-en="Station identifier">${tr('รหัสสถานี', 'Station identifier')}</td></tr>
            <tr><td><code>metric</code></td><td>text</td><td data-th="ตัวชี้วัด (pm25, pm10, o3, aqi, rain_24h, ฯลฯ)" data-en="Metric name (pm25, pm10, o3, aqi, rain_24h, etc.)">${tr('ตัวชี้วัด', 'Metric name')}</td></tr>
            <tr><td><code>v_min / v_max / v_avg</code></td><td>real</td><td data-th="ค่าต่ำสุด/สูงสุด/เฉลี่ยในชั่วโมงนั้น" data-en="Min/max/average for that hour">${tr('ค่าต่ำสุด/สูงสุด/เฉลี่ยในชั่วโมงนั้น', 'Min/max/average for that hour')}</td></tr>
            <tr><td><code>samples</code></td><td>int</td><td data-th="จำนวนการอ่านค่าดิบที่นำมาสรุป" data-en="Number of raw readings rolled up">${tr('จำนวนการอ่านค่าดิบที่นำมาสรุป', 'Number of raw readings rolled up')}</td></tr>
            <tr><td><code>name_th / name_en</code></td><td>text</td><td data-th="ชื่อสถานี" data-en="Station name">${tr('ชื่อสถานี', 'Station name')}</td></tr>
            <tr><td><code>province_th / province_en</code></td><td>text</td><td data-th="จังหวัด" data-en="Province">${tr('จังหวัด', 'Province')}</td></tr>
            <tr><td><code>lat / lng</code></td><td>real</td><td data-th="พิกัด" data-en="Coordinates">${tr('พิกัด', 'Coordinates')}</td></tr>
          </tbody>
        </table>
      </div>
      <div class="rp-api-ref">
        <h3 data-th="API สำหรับนักพัฒนา" data-en="API for Developers">${tr('API สำหรับนักพัฒนา', 'API for Developers')}</h3>
        <pre><code>GET /api/export/full              → Full dataset CSV (permanent hourly)
GET /api/export/full?format=json  → Same as JSON
GET /api/export/daily?date=YYYY-MM-DD&format=csv → One day
GET /api/exports                  → List weekly archives
GET /api/exports/latest           → Newest weekly archive
GET /api/exports/&lt;filename&gt;     → Stream the .tar.gz
GET /api/series?source=X&station=Y&metric=Z&hours=72 → Time series
GET /api/washout                   → Rain-washout outlook per province
GET /api/stations?q=...           → Station search
GET /api/snapshot                  → Current live data
GET /api/sources                   → Source catalog</code></pre>
      </div>
    </section>`
}

function sectionFooter() {
  return `
    <div class="rp-footer">
      <p data-th="© 2026 ดร.นน อัครประเสริฐกุล — สงวนลิขสิทธิ์ จัดทำภายใต้สำนักงานส่งเสริมเศรษฐกิจดิจิทัล (depa) และสำนักงานเมืองอัจฉริยะประเทศไทย" data-en="© 2026 Dr Non Arkaraprasertkul — All rights reserved. Produced under depa and the Smart City Thailand Office.">
        ${tr(
          '© 2026 ดร.นน อัครประเสริฐกุล — สงวนลิขสิทธิ์ จัดทำภายใต้ depa และสำนักงานเมืองอัจฉริยะประเทศไทย',
          '© 2026 Dr Non Arkaraprasertkul — All rights reserved. Produced under depa and the Smart City Thailand Office.'
        )}
      </p>
    </div>`
}

// ── Render ──────────────────────────────────────────────────────────────────

// ── Live camera evidence (§11) ─────────────────────────────────────────────
// Renders /api/haze-vision + /api/haze-evidence into the section's live box.
// The rule this block exists to enforce: a withheld sample must be visible as
// a withheld sample. `calibrated` is false and stays false until the pipeline
// earns it, so the badge, the withheld count and the per-reason quality chips
// are rendered from the API's own numbers, never from an inference.

const cvNum = (n, d = 0) => (Number.isFinite(n) ? Number(n).toFixed(d) : '—')
const cvPct = (n) => (Number.isFinite(n) ? `${Math.round(n)}%` : '—')

// /api/haze-evidence identifies provinces by numeric code only, so names come
// from the shared gazetteer rather than being guessed from the code.
let cvProvinceNames = null
async function cvProvinceName(code) {
  if (!cvProvinceNames) {
    try {
      const list = await getJson('/geo/provinces.json', 3600_000)
      cvProvinceNames = new Map(list.map((p) => [String(p.provinceCode), p]))
    } catch { cvProvinceNames = new Map() }
  }
  const p = cvProvinceNames.get(String(code))
  return p ? tr(p.provinceNameTh, p.provinceNameEn) : String(code ?? '—')
}

function cvScatter(rows) {
  // haze_index (x, 0–100) against the nearest ground station's PM2.5 (y).
  // A comparison plot, not a calibration: the pipeline never fits a curve
  // here, and the axis is labelled with what it actually is.
  const pts = rows.filter((r) => Number.isFinite(r.haze_index) && Number.isFinite(r.pm25))
  if (pts.length < 3) return ''
  const w = 720, h = 280, ml = 48, mr = 14, mt = 14, mb = 38
  const yMax = Math.max(25, Math.ceil(Math.max(...pts.map((p) => p.pm25)) / 10) * 10)
  const X = (v) => ml + (Math.min(v, 100) / 100) * (w - ml - mr)
  const Y = (v) => h - mb - (Math.min(v, yMax) / yMax) * (h - mt - mb)
  let s = `<svg viewBox="0 0 ${w} ${h}" class="research-svg cv-scatter" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${tr(
    'แผนภูมิกระเจิง: ดัชนีความหมอกจากกล้องเทียบกับ PM2.5 จากสถานีภาคพื้นดิน',
    'Scatter plot: camera haze index against ground-station PM2.5'
  )}">`
  for (let v = 0; v <= 100; v += 25) {
    s += `<line x1="${X(v)}" y1="${mt}" x2="${X(v)}" y2="${h - mb}" stroke="var(--rule)" stroke-width="1"/>`
    s += `<text x="${X(v)}" y="${h - mb + 16}" text-anchor="middle" font-family="var(--font-num)" font-size="10" fill="var(--ink-mid)">${v}</text>`
  }
  for (let v = 0; v <= yMax; v += Math.max(5, Math.round(yMax / 5 / 5) * 5)) {
    s += `<line x1="${ml}" y1="${Y(v)}" x2="${w - mr}" y2="${Y(v)}" stroke="var(--rule)" stroke-width="1"/>`
    s += `<text x="${ml - 8}" y="${Y(v) + 3}" text-anchor="end" font-family="var(--font-num)" font-size="10" fill="var(--ink-mid)">${v}</text>`
  }
  for (const p of pts) {
    s += `<circle cx="${X(p.haze_index)}" cy="${Y(p.pm25)}" r="3.2" fill="var(--th-navy)" opacity="0.45"/>`
  }
  s += `<text x="${(ml + w - mr) / 2}" y="${h - 6}" text-anchor="middle" font-family="var(--font-num)" font-size="10" fill="var(--ink-mid)">${tr('haze index (กล้อง 0–100)', 'haze index (camera, 0–100)')}</text>`
  s += `<text x="14" y="${(mt + h - mb) / 2}" text-anchor="middle" font-family="var(--font-num)" font-size="10" fill="var(--ink-mid)" transform="rotate(-90 14 ${(mt + h - mb) / 2})">PM2.5 µg/m³</text>`
  s += `</svg>`
  return s
}

// ── Live record figures (§10) ───────────────────────────────────────────────
// Pulls three independent aggregates — diurnal + regional means, the alert
// ledger, the network health roll-up — and draws them into the four figures
// of §10. Each is fetched on its own so one failing endpoint leaves the other
// charts intact rather than blanking the section.

const recFailed = (id, label) => {
  const el = document.getElementById(id)
  if (el) el.innerHTML = `<p class="rp-cv-empty">${tr(
    `ดึงข้อมูล ${label} ไม่ได้ในขณะนี้`,
    `Could not fetch ${label} right now`
  )}</p>`
}

let recordGeneration = 0
async function paintRecordLive() {
  const generation = ++recordGeneration
  // 10.1 + 10.2 — /api/patterns (diurnal + regional monthly)
  const patBox = document.getElementById('rp-rec-diurnal')
  const regBox = document.getElementById('rp-rec-regions')
  if (patBox && regBox) {
    try {
      const p = await getJson('/api/patterns', 300_000)
      if (generation !== recordGeneration || document.getElementById('rp-rec-diurnal') !== patBox) return // tab re-painted
      const diurnal = svgDiurnal(p?.hourly, p?.peak_hours)
      const nObs = Number(p?.n_observations)
      patBox.innerHTML = diurnal ? `
        ${diurnal}
        <figcaption class="rp-fig-cap">${tr(
          `ค่าเฉลี่ยตามชั่วโมงจาก ${Number.isFinite(nObs) ? nObs.toLocaleString('en-US') : '—'} แถวข้อมูล รวมสถานี Air4Thai และแบบจำลอง CAMS ในอดีต ไม่ใช่การตรวจวัดทั้งหมด เส้นประ 37.5 µg/m³ เป็นค่าอ้างอิง 24 ชั่วโมงของไทย ไม่ใช่เกณฑ์รายชั่วโมง แกนเริ่มที่ศูนย์`,
          `Hourly profile from ${Number.isFinite(nObs) ? nObs.toLocaleString('en-US') : '—'} input rows combining Air4Thai monitors and historical CAMS model values. These are not all measured observations. Dashed line: Thailand’s 37.5 µg/m³ 24-hour reference, not an hourly compliance test. Zero-based axis.`
        )}</figcaption>`
        : `<p class="rp-cv-empty">${tr('ยังไม่มีข้อมูลเพียงพอสำหรับวงจรรายวัน', 'Not enough data for the diurnal cycle yet')}</p>`
      regBox.innerHTML = svgRegionMonths(p?.regions) || `<p class="rp-cv-empty">${tr('ยังไม่มีข้อมูลรายเดือนรายภาค', 'No regional monthly data yet')}</p>`
    } catch {
      if (generation !== recordGeneration) return
      recFailed('rp-rec-diurnal', 'patterns')
      if (generation !== recordGeneration) return
      recFailed('rp-rec-regions', 'patterns')
    }
  }

  // 10.3 — /api/alerts/summary
  const alertBox = document.getElementById('rp-rec-alerts')
  if (alertBox) {
    try {
      const a = await getJson('/api/alerts/summary', 300_000)
      if (generation !== recordGeneration || document.getElementById('rp-rec-alerts') !== alertBox) return
      const rain = (a?.by_rule ?? []).find((r) => r.rule === 'washout_rain')
      const total = a?.total
      const rainN = Number.isFinite(rain?.n) ? rain.n : 0
      const rainPct = Number.isFinite(total) && total > 0 ? (100 * rainN / total).toFixed(1) + '%' : '—'
      alertBox.innerHTML = `
        ${svgAlertLedger(a?.by_rule)}
        <figcaption class="rp-fig-cap" data-th="จำนวนการแจ้งเตือนทั้งหมด ${Number.isFinite(total) ? total.toLocaleString('en-US') : '—'} รายการในฐานข้อมูลปัจจุบัน กฎ washout_rain ซึ่งคิดเป็น ${rainN.toLocaleString('en-US')} รายการ (${rainPct}) ถูกตัดออกจากแท่ง เพราะถ้ารวมแท่งเดียวจะแบนแท่งอื่นจนอ่านไม่ออก — แสดงเป็นตัวเลขแทน แกนเป็นจำนวนจริง ไม่ได้ใช้ลอการิทึม" data-en="Alerts retained in the current database: ${Number.isFinite(total) ? total.toLocaleString('en-US') : '—'}. The washout_rain rule accounts for ${rainN.toLocaleString('en-US')} of them (${rainPct}) and is deliberately left off the bars — including it would flatten every other rule to invisibility — so it is reported as a number instead. The axis is a true count, not logarithmic.">
          ${tr(
            `การแจ้งเตือนทั้งหมด ${Number.isFinite(total) ? total.toLocaleString('en-US') : '—'} รายการ — washout_rain (${rainN.toLocaleString('en-US')} รายการ, ${rainPct}) ถูกตัดออกจากแท่งเพื่อให้แท่งอื่นอ่านออก แกนเป็นจำนวนจริง ไม่ใช่ลอการิทึม`,
            `${Number.isFinite(total) ? total.toLocaleString('en-US') : '—'} alerts in total — washout_rain (${rainN.toLocaleString('en-US')}, ${rainPct}) is excluded so the rest stay legible; the axis is a true count`
          )}
        </figcaption>`
    } catch {
      if (generation !== recordGeneration) return
      recFailed('rp-rec-alerts', 'the alert ledger')
    }
  }

  // 10.4 — /api/sensors/health?summary=1
  const netBox = document.getElementById('rp-rec-network')
  if (netBox) {
    try {
      const s = await getJson('/api/sensors/health?summary=1', 300_000)
      if (generation !== recordGeneration || document.getElementById('rp-rec-network') !== netBox) return
      const qs = s?.quality_score
      const stale = s?.summary?.stale
      const total = s?.summary?.total_stations
      netBox.innerHTML = `
        ${svgNetwork(s?.summary)}
        <figcaption class="rp-fig-cap" data-th="เครือข่ายที่รายงาน ${Number.isFinite(total) ? total.toLocaleString('en-US') : '—'} สถานี จากทุก source ที่ระบบดึงเข้ามา ไม่ใช่เฉพาะสถานี PM2.5 ของ คพ. สถานี ${Number.isFinite(stale) ? stale.toLocaleString('en-US') : '—'} แห่งเงียบเกินกว่าช่วงเฝ้าระวัง คุณภาพเซ็นเซอร์โดยรวม ${Number.isFinite(qs) ? qs : '—'}/100 การนับนี้เป็นภาพ ณ ขณะหนึ่ง ไม่ใช่ค่าเฉลี่ยรายเดือน" data-en="Network reporting: ${Number.isFinite(total) ? total.toLocaleString('en-US') : '—'} stations across every source the system ingests, not only PCD PM2.5 monitors. ${Number.isFinite(stale) ? stale.toLocaleString('en-US') : '—'} are silent beyond the staleness window; overall sensor health ${Number.isFinite(qs) ? qs : '—'}/100. This is a point-in-time count, not a monthly mean.">
          ${tr(
            `เครือข่าย ${Number.isFinite(total) ? total.toLocaleString('en-US') : '—'} สถานีจากทุก source — ${Number.isFinite(stale) ? stale.toLocaleString('en-US') : '—'} แห่งเงียบ คุณภาพโดยรวม ${Number.isFinite(qs) ? qs : '—'}/100 นับ ณ ขณะนี้ ไม่ใช่ค่าเฉลี่ย`,
            `${Number.isFinite(total) ? total.toLocaleString('en-US') : '—'} stations across every source — ${Number.isFinite(stale) ? stale.toLocaleString('en-US') : '—'} silent, overall health ${Number.isFinite(qs) ? qs : '—'}/100; a point-in-time count`
          )}
        </figcaption>`
    } catch {
      if (generation !== recordGeneration) return
      recFailed('rp-rec-network', 'network health')
    }
  }
}

async function paintVisionLive() {
  const box = document.getElementById('rp-cv-live')
  if (!box) return
  let vis = null, ev = null
  try { vis = await getJson('/api/haze-vision?hours=48&limit=500', 60_000) } catch { /* optional */ }
  try { ev = await getJson('/api/haze-evidence', 60_000) } catch { /* optional */ }
  if (!document.getElementById('rp-cv-live')) return // tab was re-painted
  if (!vis && !ev) {
    box.innerHTML = `<p class="rp-cv-empty">${tr(
      'ดึงข้อมูลกล้องไม่ได้ในขณะนี้ — ลองใหม่ภายหลัง หรืออ่าน /api/haze-vision โดยตรง',
      'Camera evidence could not be fetched right now — try again later, or read /api/haze-vision directly.'
    )}</p>`
    return
  }

  const rows = Array.isArray(vis?.samples_rows) ? vis.samples_rows : []
  const scored = rows.filter((r) => Number.isFinite(r.haze_index))
  const cycle = vis?.latest_cycle ?? null
  const quality = cycle?.quality ?? {}
  const withheldWhy = Object.entries(quality)
    .map(([k, n]) => `<span class="rp-chip rp-chip--warn">${k} · ${n}</span>`)
    .join('')

  const status = `
    <div class="rp-cv-status">
      <span class="rp-chip ${vis?.calibrated ? 'rp-chip--ok' : 'rp-chip--muted'}">${vis?.calibrated ? tr('calibrated', 'calibrated') : tr('ยังไม่ calibrated', 'not calibrated')}</span>
      <span class="rp-chip">${vis?.method ?? '—'} · ${vis?.score_basis ?? '—'}</span>
      <span class="rp-chip">${tr('ตัดสินแล้ว', 'scored')} ${vis?.scored ?? 0} / ${vis?.samples ?? 0}</span>
      <span class="rp-chip">${tr('ครอบคลุมกล้อง', 'camera coverage')} ${cvPct(cycle?.coverage_pct)}</span>
      ${withheldWhy}
    </div>`

  const headline = `
    <p class="rp-cv-headline">${
      vis?.calibrated
        ? tr('ระบบนี้ผ่านการปรับเทียบแล้ว', 'This pipeline is calibrated.')
        : tr(
            'ยังไม่ calibrated — ตัวเลขด้านล่างเป็นสัญญาณเชิงเปรียบเทียบ ไม่ใช่การวัด ห้ามนำไปคำนวณค่าฝุ่น',
            'Not calibrated — the numbers below are comparative signals, not measurements. Do not compute PM2.5 from them.'
          )
    }</p>
    <p class="rp-cv-note" data-th="${vis?.note_th ?? ''}" data-en="${vis?.note_en ?? ''}">${tr(vis?.note_th ?? '', vis?.note_en ?? '')}</p>`

  const scatter = cvScatter(scored)
  const scatterBlock = scatter ? `
    <figure class="rp-figure">
      ${scatter}
      <figcaption data-th="จุด = 1 เฟรมกล้องที่ถูกตัดสินในช่วง 48 ชม. ที่ผ่านมา เทียบกับสถานีภาคพื้นดินที่ใกล้ที่สุด ไม่มีเส้นแนวโน้ม เพราะยังไม่มีเหตุผลทางสถิติที่จะฟิต — ความสัมพันธ์ที่เห็นได้ คือสิ่งที่ต้องทดสอบ ไม่ใช่ข้อสรุป" data-en="One point = one judged camera frame in the last 48 h, plotted against its nearest ground station. No trend line is fitted, because there is no statistical basis for one yet — any relationship here is a hypothesis to test, not a result.">
        ${tr(
          'จุด = 1 เฟรมกล้องที่ถูกตัดสินใน 48 ชม. ล่าสุด เทียบกับสถานีภาคพื้นดินที่ใกล้ที่สุด — ไม่มีเส้นแนวโน้ม เพราะยังไม่มีเหตุผลทางสถิติที่จะฟิต',
          'One point = one judged camera frame in the last 48 h, against its nearest ground station — no trend line is fitted, because there is no basis for one yet.'
        )}
      </figcaption>
    </figure>` : `
    <p class="rp-cv-empty">${tr(
      'ยังไม่มีเฟรมที่ถูกตัดสินในช่วง 48 ชม. ที่ผ่านมา (ส่วนใหญ่เป็นภาพมืด/ว่าง/ค้าง) — กล้องจะถูกตัดสินเฉพาะช่วงกลางวันเท่านั้น',
      'No judged frames in the last 48 h (most were low-light, blank or frozen) — cameras are only scored in daylight.'
    )}</p>`

  const provs = (ev?.provinces ?? []).slice(0, 8).filter((p) => (p.cams_judged ?? 0) > 0)
  const provCells = await Promise.all(provs.map(async (p) => `
    <tr>
      <td>${escapeHtml(await cvProvinceName(p.code))}</td>
      <td>${cvNum(p.cams_judged)}</td>
      <td>${cvNum(p.cams_hazy)}</td>
      <td>${escapeHtml(p.level ?? '—')}</td>
      <td>${cvPct(p.humidity_pct)}</td>
      <td>${p.fog_likely ? tr('น่าจะเป็นหมอก', 'fog likelier') : '—'}</td>
      <td>${p.metar ? `${cvNum(p.metar.vis_km, 1)} km${p.metar.cause ? ` · ${escapeHtml(p.metar.cause)}` : ''}` : '—'}</td>
    </tr>`))
  const provRows = provCells.join('')
  const provBlock = provRows ? `
    <h4 class="rp-cv-sub">${tr('หลักฐานระดับจังหวัด (จาก /api/haze-evidence)', 'Province-level evidence (from /api/haze-evidence)')}</h4>
    <table class="rp-dict-table rp-cv-table">
      <thead><tr>
        <th data-th="จังหวัด" data-en="Province">${tr('จังหวัด', 'Province')}</th>
        <th>${tr('กล้องที่ตัดสิน', 'Judged')}</th>
        <th>${tr('ดูเหมือนหมอก', 'Hazy')}</th>
        <th>${tr('ระดับ', 'Level')}</th>
        <th>${tr('ความชื้น', 'RH')}</th>
        <th>${tr('หมอก?', 'Fog?')}</th>
        <th>${tr('METAR', 'METAR')}</th>
      </tr></thead>
      <tbody>${provRows}</tbody>
    </table>` : `
    <p class="rp-cv-empty">${tr(
      'ยังไม่มีหลักฐานระดับจังหวัดในช่วง 2 ชม. ที่ผ่านมา — ต้องมีกล้องที่ถูกตัดสินอย่างน้อย 2 ตัวต่อจังหวัด',
      'No province-level evidence in the last 2 h — at least two judged cameras per province are required.'
    )}</p>`

  const frames = scored.filter((r) => r.has_preview).slice(0, 3)
  const frameBlock = frames.map((r) => `
    <figure class="rp-cv-frame">
      <img src="/api/cctv/frame?camera=${encodeURIComponent(r.camera_key)}" alt="${tr('ภาพตัวอย่างจากกล้อง', 'Sample camera frame')}"
           loading="lazy" width="320" height="180"
           data-sampled="${escapeHtml(r.obs_time ?? '')}">
      <figcaption>
        <code>${escapeHtml(r.camera_key)}</code>
        <span>haze ${cvNum(r.haze_index)} · Δ${cvNum(r.contrast_loss)}% · PM2.5 ${cvNum(r.pm25, 1)}</span>
      </figcaption>
    </figure>`).join('')

  box.innerHTML = `
    ${status}
    ${headline}
    ${scatterBlock}
    ${provBlock}
    ${frameBlock ? `<h4 class="rp-cv-sub">${tr('เฟรมตัวอย่างที่ใช้ตัดสิน', 'Sample frames that were judged')}</h4><div class="rp-cv-frames">${frameBlock}</div>` : ''}
  `
}

// ── Paper contents (sticky section index) ───────────────────────────────────
// The paper is ~1,100 lines of flat sections; without an index nobody finds
// §9 again. Built from the rendered h2s so it can never drift from the body.

let tocMediaCleanup = null

function buildToc(container, savedTop = null) {
  tocMediaCleanup?.()
  const reading = container.querySelector('.rp-reading')
  const index = container.querySelector('.rp-index')
  const heads = [...reading.querySelectorAll('.rp-section > h2, .rp-section > details > summary > h2')]
  const nav = document.createElement('nav')
  nav.className = 'rp-toc'
  nav.setAttribute('aria-label', tr('สารบัญเอกสารวิจัย', 'Research contents'))
  const menu = document.createElement('details')
  const summary = document.createElement('summary')
  summary.textContent = tr('เลือกบท', 'Choose a chapter')
  menu.append(summary)
  const list = document.createElement('ol')
  list.className = 'rp-toc-list'
  const hero = reading.querySelector('.rp-hero')
  hero.id = 'rp-overview'
  const entries = [{ sec: hero, title: tr('ภาพรวม', 'Overview') }, ...heads.map((h, i) => {
    const sec = h.closest('.rp-section')
    sec.id = `rp-sec-${i + 1}`
    return { sec, title: i === 0 ? tr('ประวัติรุ่น', 'Version history') : h.textContent.trim().split('—')[0].trim() }
  })]
  const links = entries.map(({ sec, title }) => {
    const item = document.createElement('li')
    const link = document.createElement('a')
    link.href = `#${sec.id}`
    link.textContent = title
    link.addEventListener('click', event => {
      event.preventDefault()
      if (!wide.matches) menu.open = false
      const historyNote = sec.querySelector('.rp-history')
      if (historyNote) historyNote.open = true
      const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
      reading.scrollTo({ top: reading.scrollTop + sec.getBoundingClientRect().top - reading.getBoundingClientRect().top - 24, behavior: reduced ? 'auto' : 'smooth' })
      const heading = sec.querySelector('h1, h2')
      heading.tabIndex = -1
      heading.focus({ preventScroll: true })
      history.replaceState(null, '', `#${sec.id}`)
    })
    item.append(link); list.append(item)
    return { link, sec }
  })
  menu.append(list); nav.append(menu); index.append(nav)
  const wide = matchMedia('(min-width: 1000px)')
  const sync = () => { menu.open = wide.matches }
  sync(); wide.addEventListener('change', sync)
  tocMediaCleanup = () => wide.removeEventListener('change', sync)
  const highlight = () => {
    const edge = reading.getBoundingClientRect().top + 48
    let active = links[0]
    for (const candidate of links) if (candidate.sec.getBoundingClientRect().top <= edge) active = candidate
    for (const item of links) {
      item.link.classList.toggle('active', item === active)
      if (item === active) item.link.setAttribute('aria-current', 'location')
      else item.link.removeAttribute('aria-current')
    }
  }
  reading.addEventListener('scroll', highlight, { passive: true })
  highlight()
  const initial = links.find(item => `#${item.sec.id}` === location.hash)
  if (savedTop !== null) { reading.scrollTop = savedTop; highlight() }
  else if (initial) requestAnimationFrame(() => {
    reading.scrollTo({ top: reading.scrollTop + initial.sec.getBoundingClientRect().top - reading.getBoundingClientRect().top - 24 })
    highlight()
  })
}

let catalogCache = null

async function loadCatalog() {
  if (catalogCache) return catalogCache
  try {
    catalogCache = await getJson('/api/sources', 300_000)
  } catch {
    catalogCache = null
  }
  return catalogCache
}

function paint() {
  const container = document.getElementById('research-content')
  if (!container) return
  const catalog = catalogCache
  const savedTop = container.querySelector('.rp-reading')?.scrollTop ?? null
  const sections = [
    sectionHero(),
    sectionWhatsNew(),
    sectionWhy(),
    sectionDanger(),
    sectionArchitecture(),
    sectionSources(catalog),
    sectionRegionalCoverage(),
    sectionScore(),
    sectionWashout(),
    sectionEnso(),
    sectionRetention(),
    sectionLimitations(),
    sectionRecord(),
    sectionVision(),
    sectionResearchDirections(),
    sectionCitations(),
    sectionDownload(),
    sectionFooter(),
  ]
  container.innerHTML = `<aside class="rp-index">
    <div class="rp-index-head"><h2>${tr('งานวิจัยและวิธีคำนวณ', 'Research & methods')}</h2>
    <p>${tr('เลือกประเด็น แล้วอ่านหลักฐาน วิธีคำนวณ และข้อจำกัดคู่กัน', 'Choose a question. Read the evidence, calculation and limits together.')}</p>
    </div>
  </aside><article class="rp-reading" tabindex="0" aria-label="${tr('เนื้อหาเอกสารวิจัย', 'Research paper')}"><div class="rp-paper">${sections.join('')}</div></article>`
  container.querySelector('[data-check-regional]')?.addEventListener('click',event=>{
    void regionalResearchStatus(event.currentTarget.closest('section'))
  })

  // Re-paint bilingual nodes
  for (const node of container.querySelectorAll('[data-th][data-en]')) {
    node.textContent = tr(node.dataset.th, node.dataset.en)
  }

  const releaseNote = container.querySelector('.rp-section-v2')
  const historyNote = document.createElement('details')
  historyNote.className = 'rp-history'
  const historySummary = document.createElement('summary')
  historySummary.append(releaseNote.querySelector('h2'))
  historyNote.append(historySummary, ...releaseNote.childNodes)
  releaseNote.replaceChildren(historyNote)
  for (const svg of container.querySelectorAll('svg.research-svg')) {
    let viewport = svg.closest('.rp-figure')
    if (!viewport) {
      viewport = document.createElement('div')
      viewport.className = 'rp-figure'
      svg.replaceWith(viewport)
      viewport.append(svg)
    }
    viewport.tabIndex = 0
    viewport.setAttribute('role', 'region')
    viewport.setAttribute('aria-label', tr('แผนภาพ เลื่อนด้านข้างเพื่ออ่านได้', 'Diagram; scroll horizontally to read'))
  }
  buildToc(container, savedTop)
  paintRecordLive()
  paintVisionLive()

  // Wire download button
  const dlBtn = document.getElementById('rp-download-full')
  if (dlBtn) {
    dlBtn.addEventListener('click', async () => {
      const meta = document.getElementById('rp-download-meta')
      if (meta) meta.textContent = tr('กำลังเตรียมข้อมูล…', 'Preparing dataset…')
      try {
        window.location.href = '/api/export/full'
        if (meta) meta.textContent = ''
      } catch {
        if (meta) meta.textContent = tr('ดาวน์โหลดล้มเหลว', 'Download failed')
      }
    })
  }

  // Wire weekly archive download. Fetches the list, shows what's
  // available with the size of each, and downloads the latest. The
  // /api/exports endpoint is public; the build endpoint (admin-only)
  // is intentionally not surfaced in the UI.
  const wkBtn = document.getElementById('rp-download-weekly')
  if (wkBtn) {
    wkBtn.addEventListener('click', async () => {
      const meta = document.getElementById('rp-download-weekly-meta')
      try {
        if (meta) meta.textContent = tr('กำลังตรวจสอบไฟล์…', 'Checking for the latest archive…')
        const r = await getJson('/api/exports', 5_000)
        if (!r.count) {
          if (meta) meta.textContent = tr('ยังไม่มีไฟล์ — รอการสร้างครั้งแรก (ทุกวันอาทิตย์ 02:00)',
                                          'No archive yet — wait for the first weekly build (Sundays 02:00).')
          return
        }
        const latest = r.exports[0]
        const sizeMb = (latest.size / 1024 / 1024).toFixed(1)
        if (meta) meta.textContent = `${tr('กำลังดาวน์โหลด', 'Downloading')} · ${latest.date} · ${sizeMb} MB`
        window.location.href = `/api/exports/${latest.filename}`
        setTimeout(() => { if (meta) meta.textContent = '' }, 5000)
      } catch (e) {
        if (meta) meta.textContent = tr('ดาวน์โหลดล้มเหลว', 'Download failed')
      }
    })
  }

}

export function initResearch() {
  const overlay = document.getElementById('about-overlay')
  if (!overlay) return

  const tabs = overlay.querySelectorAll('.about-tab')
  const modes = overlay.querySelectorAll('[data-research-mode]')
  const languages = overlay.querySelectorAll('[data-report-lang]')
  const report = document.getElementById('operations-report')
  const methods = document.getElementById('research-content')
  let mode = location.hash.startsWith('#rp-') ? 'methods' : 'report'
  function showResearch() {
    const isReport = mode === 'report'
    const reportLabel = tr('รายงานการตรวจวัดของ AirDash', 'AirDash monitoring report')
    report.setAttribute('aria-label', reportLabel)
    report.hidden = !isReport
    methods.hidden = isReport
    for (const button of modes) button.setAttribute('aria-pressed', button.dataset.researchMode === mode)
    for (const button of languages) button.setAttribute('aria-pressed', button.dataset.reportLang === store.lang)
    if (isReport) showOperationsReport(report)
    else {
      paint()
      if (!catalogCache) loadCatalog().then(() => {
        if (mode === 'methods' && !methods.hidden && catalogCache) paint()
      })
    }
  }

  for (const tab of tabs) {
    tab.addEventListener('click', () => {
      const target = tab.dataset.aboutPane
      tabs.forEach(t => {
        t.classList.toggle('active', t === tab)
        if (t === tab) t.setAttribute('aria-current', 'page')
        else t.removeAttribute('aria-current')
      })
      overlay.querySelectorAll('.about-pane').forEach(pane => {
        pane.classList.toggle('active', pane.dataset.aboutPane === target)
      })
      if (target === 'research') showResearch()
    })
  }

  for (const button of modes) button.addEventListener('click', () => {
    if (mode === button.dataset.researchMode) return
    mode = button.dataset.researchMode
    showResearch()
  })
  for (const button of languages) button.addEventListener('click', () => setLang(button.dataset.reportLang))
  for (const button of overlay.querySelectorAll('[data-research-open]')) {
    button.addEventListener('click', event => {
      event.preventDefault()
      mode = button.dataset.researchOpen
      overlay.querySelector('.about-tab[data-about-pane="research"]')?.click()
      overlay.querySelector(`[data-research-mode="${mode}"]`)?.focus()
    })
  }
  on('lang', () => {
    if (overlay.querySelector('.about-tab[data-about-pane="research"].active')) showResearch()
  })
}
