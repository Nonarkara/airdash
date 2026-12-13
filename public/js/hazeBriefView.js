import { escapeHtml as esc } from './fmt.js?v=2.4.148'
import { concentrationColor } from './layers/pollution-field.js?v=2.4.148'
import { windArrowSvg } from './wind.js?v=2.4.148'
import { HAZE_SCREENING_PM } from './hazeBrief.js?v=2.4.148'
import { zoneLabel } from './regional-places.js?v=2.4.148'

const ICT = 'Asia/Bangkok'
const formatters = new Map()
const local = lang => (th,en) => lang==='th' ? th : en
const number = (value,maximumFractionDigits=1) => Number.isFinite(value) ? value.toLocaleString('en-GB',{ maximumFractionDigits }) : '—'
const pmNumber = value => number(value,Math.abs(value-HAZE_SCREENING_PM)<.1 ? 2 : 1)
const iso = time => Number.isFinite(time) ? new Date(time).toISOString() : '—'

export function clock(time,lang,zone=ICT,format='complete') {
  if (!Number.isFinite(time)) return '—'
  const key = [lang,zone,format].join('|')
  if (!formatters.has(key)) {
    const options = { timeZone: zone }
    if (format !== 'time') Object.assign(options,{ day:'numeric',month:'short' })
    if (format !== 'date') Object.assign(options,{ hour:'2-digit',minute:'2-digit',hourCycle:'h23' })
    formatters.set(key,new Intl.DateTimeFormat(lang==='th' ? 'th-TH-u-ca-gregory' : 'en-GB',options))
  }
  return formatters.get(key).format(time)
}

function interval(start,end,lang,zone=ICT) {
  const day = clock(start,lang,zone,'date'), endDay = clock(end,lang,zone,'date')
  return `${day} ${clock(start,lang,zone,'time')}–${endDay===day ? '' : endDay+' '}${clock(end,lang,zone,'time')}`
}

function placeLabel(place,lang) {
  const label = place?.label
  return (typeof label==='string' ? label : label?.[lang] ?? label?.en ?? label?.th) ||
    (Number.isFinite(place?.lat) && Number.isFinite(place?.lng) ? `${place.lat.toFixed(3)}°, ${place.lng.toFixed(3)}°` : local(lang)('พื้นที่ที่เลือก','Selected place'))
}

function reportName(report,lang) {
  return report?.name?.[lang] ?? report?.name?.en ?? report?.name?.th ?? local(lang)('พื้นที่รายงาน','Reporting area')
}

function reportSource(source,lang) {
  if (source==='air4thai') return 'Air4Thai'
  if (source==='aggregate') return local(lang)('ค่าเฉลี่ยพื้นที่ที่มีรายงาน','Mean of reporting areas')
  return source ?? local(lang)('ไม่ระบุแหล่งรายงาน','Unknown reporting source')
}

function ageText(ageMs,lang) {
  const tr = local(lang)
  if (!Number.isFinite(ageMs)) return tr('ไม่ทราบเวลาวัด','Time unknown')
  const minutes = Math.floor(ageMs/60000)
  if (minutes<1) return tr('ไม่ถึง 1 นาทีที่แล้ว','Less than 1 min ago')
  return minutes<60 ? tr(`${minutes} นาทีที่แล้ว`,`${minutes} min ago`)
    : tr(`${Math.floor(minutes/60)} ชม.ที่แล้ว`,`${Math.floor(minutes/60)} h ago`)
}

function windowLabel(hours,lang) {
  return Number.isFinite(hours) ? local(lang)(`เฉลี่ย ${hours} ชม.`,`${hours}-hour mean`)
    : local(lang)('ไม่ทราบช่วงเวลาเฉลี่ยที่แหล่งรายงานใช้','Source-reported averaging period unavailable')
}

function reportMeta(report,lang,{ detail=false }={}) {
  const tr = local(lang)
  const name = reportName(report,lang)
  const distance = Number.isFinite(report.distanceKm)
    ? tr(`ห่าง ${number(report.distanceKm)} กม.`,`${number(report.distanceKm)} km away`) : null
  const scope = report.sourceType==='reporting_area' ? tr('ค่ารายภูมิภาคสิงคโปร์','Singapore regional reading')
    : report.sourceType==='province_context' ? tr('บริบทระดับจังหวัด','Province-wide context') : null
  return [name,reportSource(report.source,lang),scope,distance,
    report.status==='current' ? ageText(report.ageMs,lang) : tr('ค่าที่รายงานล่าสุด','Last report'),
    detail || Number.isFinite(report.averagingHours) ? windowLabel(report.averagingHours,lang) : null,
    detail ? iso(report.observedMs) : null,
  ].filter(Boolean).join(' · ')
}

const pmLabels = {
  report_interpolation: ['ค่าประมาณจากรายงานสถานี','Estimate interpolated from station reports'],
  thailand_interpolation: ['ค่าประมาณจากแบบจำลองประเทศไทย','Thailand model estimate'],
  thailand_centroid: ['แบบจำลองที่จุดตัวแทนจังหวัด','Model at the province sample'],
  border_raw: ['ค่าประมาณจากแบบจำลองชายแดนแบบดิบ','Raw border model estimate'],
}
function pmBasis(pm,lang) { return local(lang)(...(pmLabels[pm?.basis] ?? ['ค่าประมาณจากแบบจำลอง','Model estimate'])) }

const missingLabels = {
  disabled: ['ปิดข้อมูลชุดทดลอง','Pilot feed disabled'],
  stale: ['ข้อมูลหมดอายุ','Evidence expired'],
  unavailable: ['ยังไม่มีข้อมูล','Unavailable'],
  layer_off: ['ปิดชั้นข้อมูล PM2.5','PM2.5 layer off'],
  reports_only: ['ชั้นรายงานแสดงเฉพาะปัจจุบัน เลือกแบบจำลองเพื่อดูแนวโน้ม','Reports show Now. Choose a model to view forecast periods.'],
  outside_thailand: ['อยู่นอกขอบเขตแบบจำลองประเทศไทย','Outside the Thailand model boundary'],
  province_boundaries_missing: ['ยังตรวจสอบขอบเขตจังหวัดไม่ได้','Province boundaries unavailable'],
  outside_pilot: ['อยู่นอกขอบเขตแบบจำลองชายแดน','Outside the border pilot bounds'],
  insufficient_pm_support: ['ข้อมูลฝุ่นไม่ครบสำหรับจุดหรือช่วงเวลานี้','There isn’t enough PM2.5 data for this place or time'],
  insufficient_wind_support: ['ตัวอย่างลมไม่พอหรือระดับลมอยู่ใต้ภูมิประเทศ','Missing wind samples or selected wind level intersects terrain'],
  insufficient_rain_support: ['ฝนคาดการณ์รายชั่วโมงไม่ครบ','Incomplete hourly precipitation forecast'],
  now_is_reports: ['ปัจจุบันแสดงค่าที่รายงาน','Now shows reports'],
}
function missing(reason,lang) { return local(lang)(...(missingLabels[reason] ?? missingLabels.unavailable)) }

function episodeLine(brief,lang) {
  const tr = local(lang), zone = brief.selection.zone
  const peak = brief.peak
  if (!peak) return missing(brief.reasons.pm,lang)
  const peakInterval = interval(peak.startMs,peak.endMs,lang,zone)
  const highest = tr(`แบบจำลองสูงสุด ${pmNumber(peak.pm.value)} µg/m³ ช่วง ${peakInterval}`,
    `Model peak ${pmNumber(peak.pm.value)} µg/m³ during ${peakInterval}`)
  if (!brief.screening) return highest+'.'
  const run = brief.elevatedRuns[0]
  if (!run) return highest+'.'
  const runWindow = interval(run.startMs,run.endMs,lang,zone)
  const firstRun = tr(`ค่าสูงช่วง ${runWindow}`,`Elevated ${runWindow}`)
  if (run.endReason==='forecast_end') {
    return tr(`${highest} ${firstRun} ค่ายังสูงเมื่อสิ้นสุดข้อมูล`,`${highest}. ${firstRun}. Still elevated at forecast end.`)
  }
  if (run.endReason==='gap') return tr(`${highest} ${firstRun} หลังจากนั้นข้อมูลขาด`,
    `${highest}. ${firstRun}, then a gap leaves conditions unknown.`)
  return `${highest}. ${firstRun}.`
}

function changeLine(brief,lang) {
  const tr = local(lang), zone = brief.selection.zone
  if (brief.lower) {
    const lower = interval(brief.lower.startMs,brief.lower.endMs,lang,zone)
    const rebound = brief.rebound ? clock(brief.rebound.startMs,lang,zone) : null
    return tr(`แบบจำลองต่ำกว่า 37.5 ช่วง ${lower}${rebound ? ` แล้วกลับสูงขึ้น ${rebound}` : ''}`,
      `Model below 37.5 from ${lower}${rebound ? `, then elevated again from ${rebound}` : ''}.`)
  }
  if (brief.lull) return tr('อาจลดลงช่วงสั้น 3 ชม. ยังไม่มีช่วงลดลงต่อเนื่อง 6 ชม.',
    'Possible 3-hour lull. A sustained 6-hour lower window remains unconfirmed.')
  if (brief.elevatedRuns.length) return tr('ยังไม่พบช่วงลดลงต่อเนื่อง 6 ชม. ในข้อมูลที่มี',
    'The available blocks do not establish a sustained 6-hour lower window.')
  return ''
}

function recheckText(brief,lang) {
  const tr = local(lang), r = brief.recheck
  if (!r.timeMs) return tr('ตรวจรายงานปัจจุบันอีกครั้งก่อนออกเดินทาง','Check current reports again before leaving.')
  const time = clock(r.timeMs,lang,brief.selection.zone)
  if (r.reason==='evidence_expires') return tr(`ตรวจอีกครั้งภายใน ${time} ก่อนข้อมูลหมดอายุ`,`Recheck by ${time} when evidence expires.`)
  return tr(`ตรวจอีกครั้ง ${time} ก่อนปรับแผน`,`Recheck at ${time} before changing plans.`)
}

function weatherWindow(brief,lang) {
  const tr=local(lang), zone=brief.selection.zone
  const wind=brief.blocks.find(block=>block.wind)
  const rain=brief.blocks.find(block=>block.rain)
  const finalWind=brief.blocks.findLast(block=>block.wind)
  const finalRain=brief.blocks.findLast(block=>block.rain)
  const windLine=wind
    ? `${tr('ตัวอย่างลมถัดไป','Next wind sample')} · ${windText(wind.wind,lang,zone)} · ${tr('ตัวอย่างสุดท้าย','Last sample')} ${clock(finalWind.startMs,lang,zone)}`
    : tr('ยังไม่มีตัวอย่างลมสำหรับช่วงถัดไป','No supported wind sample for the next intervals.')
  const rainLine=rain
    ? `${tr('ช่วงฝนคาดการณ์ที่มีข้อมูลถัดไป','Next supported rain interval')} · ${interval(rain.startMs,rain.endMs,lang,zone)} · ${rainText(rain.rain,lang)} · ${tr('สิ้นสุดข้อมูล','Last supported through')} ${clock(finalRain.endMs,lang,zone)}`
    : tr('ฝนคาดการณ์ไม่พร้อมสำหรับจุดนี้','Forecast rainfall is unavailable for this place.')
  return `<div class="haze-weather-window"><p>${esc(windLine)}</p><p>${esc(rainLine)}</p></div>`
}

export function renderHazeSummary(brief,{ lang='en' }={}) {
  const tr = local(lang), { current,selection } = brief
  const report = current.reported, zone = selection.zone
  const recent = report?.status==='current'
  const trend = current.history?.trend === 'little_change'
    ? tr('เปลี่ยนแปลงเล็กน้อยจาก 4 รายงาน','Little change across four reports') : null
  const shortReport = recent ? [reportMeta(report,lang),trend].filter(Boolean).join(' · ') : null
  const lastReport = !recent && report ? tr(`ครั้งล่าสุดที่ ${reportName(report,lang)} ${pmNumber(report.value)} µg/m³ · ${clock(report.observedMs,lang,zone)}`,
    `Last report at ${reportName(report,lang)} ${pmNumber(report.value)} µg/m³ · ${clock(report.observedMs,lang,zone)}`) : null
  const currentModel = !recent && current.model ? `${pmBasis(current.model,lang)} ${pmNumber(current.model.value)} µg/m³ · ${clock(current.model.timeMs,lang,zone)}` : null
  return `<section class="haze-summary" aria-label="${tr('แนวโน้มฝุ่นของพื้นที่','Place haze outlook')}">
    <h2 class="haze-place">${esc(placeLabel(selection,lang))} <small>${esc(zoneLabel(zone,brief.asOfMs))}</small></h2>
    ${recent ? `<p class="haze-current"><strong>${pmNumber(report.value)}</strong> <span>µg/m³ PM2.5</span></p><p class="haze-current-meta" title="${esc(windowLabel(report.averagingHours,lang))}">${esc(shortReport)}</p>`
    : `<p class="haze-current haze-no-report">${tr('ไม่มีรายงานปัจจุบันในพื้นที่','No current local report')}</p>${lastReport ? `<p class="haze-current-meta">${esc(lastReport)}</p>` : ''}${currentModel ? `<p class="haze-current-meta">${esc(currentModel)}</p>` : ''}`}
    ${selection.regional && selection.dataset==='off'
      ? `<p class="haze-change">${selection.datasetManual ? tr('ปิดการแสดงแบบจำลอง PM2.5','PM2.5 model display is off.')
        : tr('ไม่มีพยากรณ์ PM2.5 สำหรับจุดนี้','No PM2.5 forecast is available for this place.')}</p>`
      : renderHazeOutlook(brief,{lang})}
    ${selection.regional ? weatherWindow(brief,lang) : ''}
  </section>`
}

export function renderHazeOutlook(brief,{lang='en',includeAction=true}={}) {
  const tr = local(lang), change = brief.screening ? changeLine(brief,lang) : ''
  const measuredAction = tr('ลดการรับฝุ่นตอนนี้','Reduce exposure now')
  const disagreement = tr('ค่ารายงานถึงหรือสูงกว่าเส้นคัดกรอง ขณะที่แบบจำลองต่ำกว่า ให้ตรวจรายงานอีกครั้ง',
    'The report meets or exceeds the screening line while the model is below it. Recheck reports.')
  return `<div class="haze-outlook">
    <p class="haze-change">${esc(episodeLine(brief,lang))}${change ? ` ${esc(change)}` : ''}</p>
    ${brief.selection.regional && !brief.current.reported && !brief.peak ? '' :
      `<p class="haze-recheck">${includeAction && brief.current.action ? `<strong>${measuredAction}</strong> · ` : ''}${esc(recheckText(brief,lang))}</p>`}
    ${brief.current.disagreement ? `<p class="haze-disagreement">${disagreement}</p>` : ''}
  </div>`
}

const compassEn = ['north','northeast','east','southeast','south','southwest','west','northwest']
const compassTh = ['เหนือ','ตะวันออกเฉียงเหนือ','ตะวันออก','ตะวันออกเฉียงใต้','ใต้','ตะวันตกเฉียงใต้','ตะวันตก','ตะวันตกเฉียงเหนือ']
function direction(degrees,lang) { return (lang==='th' ? compassTh : compassEn)[Math.round(degrees/45)%8] }
function windText(wind,lang,zone=ICT) {
  const tr = local(lang)
  if (!wind) return tr('ไม่มีข้อมูลลม','Wind unavailable')
  const level = wind.level==='aloft' ? '850 hPa' : '10 m'
  return `${wind.calm ? tr('ลมสงบ','Calm') :
    tr(`ลมจากทิศ${direction(wind.from,lang)} ไปทางทิศ${direction(wind.towards,lang)}`,
      `Wind from ${direction(wind.from,lang)} toward ${direction(wind.towards,lang)}`)} · ${number(wind.speed)} km/h · ${level} · ${clock(wind.timeMs,lang,zone)}`
}

function rainText(rain,lang) {
  const tr = local(lang)
  if (!rain) return tr('ไม่มีฝนคาดการณ์สำหรับช่วงนี้','Forecast rain unavailable for this interval')
  const scope = rain.scope==='regional' ? tr('ฝนคาดการณ์ระดับภูมิภาค','Regional forecast rain')
    : tr(`ฝนคาดการณ์ที่จุดตัวแทนจังหวัด ห่าง ${number(rain.distanceKm)} กม.`,
      `Forecast rain at province sample ${number(rain.distanceKm)} km away`)
  const probability = Number.isFinite(rain.probability)
    ? tr(` · โอกาสฝนรายชั่วโมงสูงสุด ${number(rain.probability)}%`,` · peak hourly chance of rain ${number(rain.probability)}%`) : ''
  return `${scope} ${number(rain.amountMm)} mm${probability}`
}

function rainNote(brief,lang) {
  const tr = local(lang), rain = brief.rainContext
  if (!rain) return ''
  const runs = []
  for (const block of rain.blocks) {
    if (runs.at(-1)?.endMs === block.startMs) runs.at(-1).endMs = block.endMs
    else runs.push({ startMs:block.startMs,endMs:block.endMs })
  }
  const times = runs.slice(0,2).map(row => interval(row.startMs,row.endMs,lang)).join(', ') +
    (runs.length>2 ? tr(` และอีก ${runs.length-2} ช่วง`,` plus ${runs.length-2} more`) : '')
  if (rain.reason==='rain_near_lower') {
    return tr(`คาดว่ามีฝนที่จุดตัวแทนจังหวัดช่วง ${times} ฝนอาจช่วยลดฝุ่น และแบบจำลองแสดงค่าฝุ่นต่ำลงในช่วงใกล้กัน`,
      `Rain is forecast at the province sample during ${times} ICT. Rain could help, and the PM model shows lower values around that period.`)
  }
  return tr(`คาดว่ามีฝนที่จุดตัวแทนจังหวัดช่วง ${times} แต่แบบจำลองยังแสดงค่าฝุ่นสูงในช่วงนั้น`,
    `Rain is forecast at the province sample during ${times} ICT. The PM model stays elevated in those periods.`)
}

function renderComparison(comparison,lang) {
  if (!comparison) return ''
  const tr = local(lang), { startMs,endMs,home,away,sharedSupport } = comparison
  const rows = [home,away].map((side,index) => {
    const id = index ? 'away' : 'home'
    const report=side.report?.status==='current' ? side.report : null
    const value=comparison.border ? (side.pm ? `<strong>${pmNumber(side.pm.value)} µg/m³</strong>`
      : esc(missing(comparison.missing[id],lang))) : report
      ? `<strong>${pmNumber(report.value)} µg/m³</strong><span>${esc(reportMeta(report,lang,{detail:true}))}</span>`
      : tr('ไม่มีรายงานปัจจุบันในพื้นที่','No current local report')
    return `<div><dt><span class="haze-pair-letter">${index ? 'B' : 'A'}</span> ${esc(placeLabel(side,lang))}</dt><dd>${value}
      <span>${esc(interval(startMs,endMs,lang,side.zone))} · ${esc(zoneLabel(side.zone,startMs))}</span></dd></div>`
  }).join('')
  return `<section class="haze-comparison">
    <h3>${comparison.border ? tr('เปรียบเทียบแบบจำลองชายแดน','Compare border model estimates') : tr('หลักฐานของสองสถานที่','Evidence for two places')}</h3>
    <p>${comparison.border ? tr('ช่วงเวลาเดียวกัน · ค่าดิบ ใช้มาตราเดียวกัน · จุดตัวอย่างห่าง 1°','Common interval · raw PM on the same scale · 1° sample spacing')
      : tr('เวลาเดียวกันแสดงตามนาฬิกาท้องถิ่น ค่ารายงานมีช่วงวัดของตนเอง','The selected interval uses both local clocks. Reports retain their own observation times and averaging periods.')}</p>
    <dl>${rows}</dl>
    ${sharedSupport ? `<p><strong>${tr('ใช้กลุ่มจุดตัวอย่างแบบจำลองชุดเดียวกัน','Both use the same model support')}</strong>. ${tr('รายละเอียดไม่พอจะจัดอันดับสองจุด','The grid cannot rank the two places.')}</p>` : ''}
  </section>`
}

function graphBar(value,max,className,style='') {
  if (!Number.isFinite(value)) return '<span class="haze-gap">—</span>'
  if (value===0) return `<span class="haze-zero ${className}">0</span>`
  const height = Math.min(100,Math.max(2,value/max*100))
  return `<span class="haze-bar ${className}" style="--haze-bar-size:${height}%;${style}"><span>${className==='haze-rain-bar' ? number(value) : pmNumber(value)}</span></span>`
}

function renderStrip(brief,lang,time) {
  const tr = local(lang), zone=brief.selection.zone
  const report = brief.current.reported?.status==='current' ? brief.current.reported : null
  const now = { ...brief.now,pm:report }
  const bars = [now,...brief.blocks]
  const maxPm = Math.max(HAZE_SCREENING_PM*1.25,...bars.map(b => b.pm?.value ?? 0))
  const maxRain = Math.max(1,...brief.blocks.map(b => b.rain?.amountMm ?? 0))
  const threshold = HAZE_SCREENING_PM/maxPm*100
  const columns = bars.map((block,index) => {
    const date = index===0 ? '' : clock(block.startMs,lang,zone,'date')
    const prev = bars[index-1]
    const newDay = index>0 && (prev.startMs==null || clock(prev.startMs,lang,zone,'date')!==date)
    const range = index===0 ? tr('ตอนนี้','Now') : interval(block.startMs,block.endMs,lang,zone)
    const pmValue = block.pm?.value
    const pmColor = concentrationColor(pmValue)
    const active = block.startMs===time
    const description = [range,index===0 ? tr('ค่ารายงาน','Reported') : tr('ค่าแบบจำลอง','Model'),
      `PM2.5 ${pmNumber(pmValue)} µg/m³`,windText(block.wind,lang,zone),index ? rainText(block.rain,lang) : ''].filter(Boolean).join(' · ')
    return `<button type="button" class="haze-column${newDay ? ' haze-day-start' : ''}" data-haze-time="${block.startMs ?? 'now'}" aria-pressed="${active}" aria-label="${esc(description)}">
      <span class="haze-tick"><span>${newDay ? esc(date) : '&nbsp;'}</span>${index ? esc(clock(block.startMs,lang,zone,'time')) : range}</span>
      <span class="haze-plot haze-plot-pm">${graphBar(pmValue,maxPm,index ? 'haze-pm-bar' : 'haze-report-bar',pmColor ? `--haze-pm-fill:rgb(${pmColor.join(' ')});` : '')}</span>
      <span class="haze-plot haze-plot-wind">${block.wind ? `${block.wind.calm ? '·' : windArrowSvg(block.wind.towards,{size:15})}<span>${number(block.wind.speed,0)}</span>` : '<span class="haze-gap">—</span>'}</span>
      <span class="haze-plot haze-plot-rain">${graphBar(block.rain?.amountMm,maxRain,'haze-rain-bar')}</span>
    </button>`
  }).join('')
  return `<div class="haze-chart${brief.screening?'':' haze-without-screening'}" style="--haze-screening-height:${threshold}%;" aria-label="${tr('แผนภูมิ 3 ชั่วโมง','Three-hour timeline')}">
    <div class="haze-axis" aria-hidden="true">
      <span>${esc(zoneLabel(zone,brief.asOfMs,false))}</span><span>PM2.5<br>µg/m³</span><span>${tr('ลม','Wind')}<br>km/h</span><span>${tr('ฝน','Rain')}<br>mm</span>
    </div>
    <div class="haze-columns">${columns}</div>
  </div>`
}

function renderTable(brief,lang,open) {
  const tr = local(lang), zone=brief.selection.zone
  const now = brief.current.reported?.status==='current' ? brief.current.reported : null
  const rows = brief.blocks.map(block => `<tr><th scope="row">${esc(interval(block.startMs,block.endMs,lang,zone))}</th>
    <td>${block.pm ? `${pmNumber(block.pm.value)} µg/m³${brief.screening && block.elevated ? ` · ${tr('สูง','Elevated')}` : ''}` : esc(missing(block.missing.pm,lang))}</td>
    <td>${esc(block.wind ? windText(block.wind,lang,zone) : missing(block.missing.wind,lang))}</td>
    <td>${esc(block.rain ? rainText(block.rain,lang) : missing(block.missing.rain,lang))}</td>
  </tr>`).join('')
  return `<details class="haze-detail" data-haze-detail="table"${open?' open':''}>
    <summary>${tr('ตารางเวลาแบบข้อความ','Timeline as a text table')}</summary>
    <div class="haze-table-scroll"><table>
      <caption>${esc(zoneLabel(zone,brief.asOfMs))} · ${tr('แบบจำลอง PM2.5 เฉลี่ย 3 ชั่วโมง','Three-hour mean model PM2.5')}</caption>
      <thead><tr><th scope="col">${tr('เวลา','Time')}</th><th scope="col">PM2.5</th><th scope="col">${tr('ลม ณ ต้นช่วง','Wind at start')}</th><th scope="col">${tr('ฝนคาดการณ์','Forecast rain')}</th></tr></thead>
      <tbody><tr><th scope="row">${tr('ตอนนี้','Now')}</th><td>${now ? `${pmNumber(now.value)} µg/m³ · ${esc(reportMeta(now,lang))}` : tr('ไม่มีรายงานปัจจุบันในพื้นที่','No current local report')}</td><td>${esc(windText(brief.now.wind,lang,zone))}</td><td>—</td></tr>${rows}</tbody>
    </table></div>
  </details>`
}

function biasText(point,lang) {
  const tr = local(lang)
  if (point.biasScope==='province') return tr('ปรับด้วยข้อมูลจังหวัด','Province adjustment')
  if (point.biasScope==='national') return tr('ปรับด้วยค่ารวมระดับประเทศ','National adjustment')
  if (point.biasScope==='none') return tr('ค่าดิบ','Raw model value')
  if (point.biasScope==='unknown') return tr('ไม่ทราบขอบเขตการปรับค่า','Adjustment scope unknown')
  return ''
}

function pointEvidence(point,lang) {
  const tr = local(lang)
  const place = [point.name ?? point.id, `${number(point.lat,3)}°, ${number(point.lng,3)}°`].filter(Boolean).join(' ')
  const provider = Number.isFinite(point.model_lat) ? ` · ${tr('ตำแหน่งแบบจำลอง','model coordinates')} ${number(point.model_lat,3)}°, ${number(point.model_lng,3)}°` : ''
  const raw = Number.isFinite(point.raw) ? ` · ${tr('ดิบ','raw')} ${number(point.raw)}` : ''
  const weight = Number.isFinite(point.weight) ? ` · ${tr('น้ำหนัก','weight')} ${number(point.weight*100,1)}%` : ''
  return `${place}${provider} · ${pmNumber(point.pm25)} µg/m³${raw}${weight}${biasText(point,lang) ? ' · '+biasText(point,lang) : ''}${point.observed_at ? ' · '+point.observed_at : ''}`
}

function modelEvidence(block,lang) {
  const tr = local(lang)
  const rows = block.pmHours?.map((sample,index) => {
    if (!sample) return `<li>${iso(block.startMs+index*3600000)} · ${tr('ไม่มีค่าที่รองรับ','No supported PM sample')}</li>`
    return `<li>${iso(sample.timeMs)} · ${number(sample.value,3)} µg/m³<ol>${(sample.support ?? []).map(point => `<li>${esc(pointEvidence(point,lang))}</li>`).join('')}</ol></li>`
  }).join('')
  return `<details class="haze-detail haze-receipt"><summary>${esc(interval(block.startMs,block.endMs,lang))} · ${block.pm ? `${pmNumber(block.pm.value)} µg/m³` : esc(missing(block.missing.pm,lang))}</summary><ol>${rows}</ol></details>`
}

function receiptLine(title,receipt,lang) {
  const tr = local(lang)
  return `<p><strong>${esc(title)}</strong> · ${esc(receipt.source)} · ${tr('ดึงข้อมูล UTC','Retrieved UTC')} ${iso(receipt.fetchedMs)} ·
    ${tr('รอบแบบจำลอง','Model run')} ${Number.isFinite(receipt.runMs) ? iso(receipt.runMs) : tr('ผู้ให้บริการไม่ได้ระบุ','unsupplied')} ·
    ${tr('หมดอายุ UTC','Expires UTC')} ${iso(receipt.expiresMs)}${receipt.status==='available' ? '' : ' · '+esc(missing(receipt.status,lang))}</p>`
}

function historyEvidence(history,lang) {
  if (!history) return ''
  const tr = local(lang)
  const items = history.slots.map(slot => `<li>${esc(clock(slot.sample?.timeMs ?? slot.hourMs,lang))} ICT · ${slot.sample ? `${number(slot.sample.value)} µg/m³` : tr('ข้อมูลขาด','Missing hour')}</li>`).join('')
  return `<h4>${tr('ประวัติสี่ชั่วโมงจากสถานีเดียวกัน','Four-hour history at the same monitor')}</h4>
    ${history.trend==='little_change' ? `<p>${tr('สี่ค่าล่าสุดเปลี่ยนแปลงเล็กน้อย','Little change across the four hourly reports.')}</p>` : ''}<ul>${items}</ul>`
}

function dailyFallback(brief,selected,lang) {
  if (selected.rain) return ''
  const asOf = selected.startMs ?? brief.asOfMs
  const daily = brief.dailyRain.find(row => asOf >= Date.parse(row.start_at) && asOf < Date.parse(row.end_at))
  if (!daily) return ''
  const tr = local(lang), parts = [tr('ฝนคาดการณ์รายวันระดับจังหวัด','Daily province rain forecast'),
    `${clock(Date.parse(daily.start_at),lang,ICT,'date')} ICT`]
  if (Number.isFinite(daily.precipitation_mm)) parts.push(`${number(daily.precipitation_mm)} mm`)
  if (Number.isFinite(daily.precipitation_probability)) {
    parts.push(tr(`โอกาสฝนรายชั่วโมงสูงสุด ${number(daily.precipitation_probability)}%`,
      `peak hourly chance ${number(daily.precipitation_probability)}%`))
  }
  parts.push(tr('ไม่มีข้อมูลระบุช่วงฝน','No hourly timing available'))
  return `<p class="haze-rain-note">${esc(parts.join(' · '))}</p>`
}

function dailyWeather(brief,lang) {
  if (!brief.dailyRain.length) return ''
  const tr = local(lang)
  return `<h4>${tr('ฝนคาดการณ์รายวันระดับจังหวัด','Daily province rain context')}</h4>
    <ul>${brief.dailyRain.map(row => {
      const probability = Number.isFinite(row.precipitation_probability)
        ? tr(`โอกาสฝนรายชั่วโมงสูงสุด ${number(row.precipitation_probability)}%`,`maximum hourly precipitation probability ${number(row.precipitation_probability)}%`)
        : tr('ไม่ทราบโอกาสฝน','precipitation probability unavailable')
      return `<li>${esc(clock(Date.parse(row.start_at),lang,ICT,'date'))} ICT · ${Number.isFinite(row.precipitation_mm) ?
        `${number(row.precipitation_mm)} mm` : tr('ไม่ทราบฝนสะสม','total unavailable')} · ${esc(probability)} · ${esc(row.source)} · ${esc(row.fetched_at)}</li>`
    }).join('')}</ul>`
}

function gaugeWeather(gauge,lang) {
  if (!gauge) return ''
  const tr = local(lang)
  const name = gauge[`name_${lang}`] ?? gauge.name
  const paired = gauge.pairing
  const title = gauge.localGauge ? tr('สถานีวัดฝนใกล้ที่สุดที่มีค่าปัจจุบัน','Nearest current rain gauge')
    : tr('สถานีวัดฝนในไทยที่มีค่าปัจจุบันและอยู่ใกล้ที่สุด','Nearest current rain gauge in Thailand')
  const pm = paired ? tr(`สถานี ${paired.station.th ?? paired.station.en} รายงาน ${number(paired.before.value)} ก่อนช่วงฝน และ ${number(paired.after.value)} µg/m³ หลังช่วงฝน`,
    `${paired.station.en ?? paired.station.th} reported ${number(paired.before.value)} before the gauge interval and ${number(paired.after.value)} µg/m³ afterward.`)
    : tr('ตรวจ PM2.5 ที่สถานีเดิมหลังฝน ยังไม่ทราบการเปลี่ยนแปลงเนื่องจากไม่มีค่าก่อนและหลังจากสถานีเดียวกัน',
      'Check PM2.5 at the same monitor after rain. The observed PM change is unknown without paired readings.')
  return `<h4>${title}</h4>
    <p>${esc(name)} · ${number(gauge.distanceKm)} km · ${number(gauge.precipitation_mm)} mm · ${interval(gauge.startMs,gauge.observedMs,lang)} ICT · ${esc(gauge.source)}</p>
    ${gauge.localGauge && gauge.precipitation_mm > 0 ? `<p>${esc(pm)}</p>` : ''}`
}

function weatherEvidence(block,lang) {
  const tr = local(lang), { wind,rain,provinceWeather } = block
  const windRows = wind?.support?.map(row => `<li>${number(row.lat,3)}°, ${number(row.lng,3)}° · ${number(row.speed)} km/h · ${tr('จาก','from')} ${number(row.from)}° · ${tr('น้ำหนัก','weight')} ${number(row.weight*100)}%</li>`).join('')
  const rainRows = rain?.samples?.map(row => {
    const probability = Number.isFinite(row.probability) ? ` · ${number(row.probability)}%` : ''
    const sources = row.support?.map(source => `${number(source.lat,3)}°,${number(source.lng,3)}° ${number(source.amountMm)} mm`).join(' · ')
    return `<li>${iso(row.endMs)} · ${number(row.amountMm)} mm${probability}${sources ? ' · '+esc(sources) : ''}</li>`
  }).join('')
  return `<p>${esc(wind ? windText(wind,lang) : missing(block.missing.wind,lang))}${wind ? ` · ${iso(wind.timeMs)}` : ''}</p>
    ${windRows ? `<ul>${windRows}</ul>` : ''}
    ${provinceWeather?.provincialWind ? `<p>${tr('ลมคาดการณ์ที่จุดตัวแทนจังหวัด','Wind forecast at the province sample')} · ${esc(windText(provinceWeather.provincialWind,lang))}</p>` : ''}
    <p>${esc(rain ? rainText(rain,lang) : missing(block.missing.rain,lang))}</p>${rainRows ? `<ul>${rainRows}</ul>` : ''}`
}

function currentEvidence(brief,lang) {
  const tr = local(lang), { current,selection } = brief
  const rows = [current.reported,...current.nearby,
    current.provinceContext!==current.reported ? current.provinceContext : null].filter(Boolean)
  const reports = rows.map(row => `<li>${number(row.value)} µg/m³ · ${esc(reportMeta(row,lang,{detail:true}))}</li>`).join('')
  const crossBorder = current.crossBorder.map(row => `<li>${tr('สถานีไทยสำหรับดูบริบทข้ามแดน','Thai station for cross-border context')} · ${number(row.value)} µg/m³ · ${esc(reportMeta(row,lang,{detail:true}))}</li>`).join('')
  const estimate = current.provinceEstimate
    ? `<p>${tr('ค่าประมาณ GISTDA ระดับจังหวัด','Province GISTDA estimate')} · ${pmNumber(current.provinceEstimate.value)} µg/m³ · ${iso(current.provinceEstimate.observedMs)}</p>` : ''
  const reportInterpolation = current.estimate
    ? `<p>${pmBasis(current.estimate,lang)} · ${pmNumber(current.estimate.value)} µg/m³ · ${windowLabel(current.estimate.averagingHours,lang)}</p>
      <ul>${(current.estimate.support ?? []).map(point => `<li>${esc(pointEvidence(point,lang))}</li>`).join('')}</ul>` : ''
  const model = current.model
    ? `<p>${pmBasis(current.model,lang)} · ${pmNumber(current.model.value)} µg/m³ · ${esc(clock(current.model.timeMs,lang,selection.zone))} · ${iso(current.model.timeMs)}</p>
      <ul>${(current.model.support ?? []).map(point => `<li>${esc(pointEvidence(point,lang))}</li>`).join('')}</ul>` : ''
  return `<h4>${tr('ข้อมูลปัจจุบัน','Current evidence')}</h4>${reports || crossBorder ? `<ul>${reports}${crossBorder}</ul>` : ''}
    ${estimate}${reportInterpolation}${model}${historyEvidence(current.history,lang)}`
}

function gaugeStatusNote(status, gauge, lang) {
  const tr = local(lang)
  if (status === 'error' || status === 'rotated') {
    return `<p role="status">${tr('ยังโหลดข้อมูลสถานีวัดฝนไม่ได้', 'Rain gauge details are unavailable.')}</p>
      <button type="button" data-gauge-retry>${tr('ลองโหลดข้อมูลสถานีวัดฝนอีกครั้ง', 'Retry rain gauges')}</button>`
  }
  if (status === 'loading' || status === 'deferred') {
    return `<p role="status">${tr('กำลังโหลดข้อมูลสถานีวัดฝน', 'Loading rain gauge details…')}</p>`
  }
  return status === 'ready' && !gauge
    ? `<p>${tr('ไม่มีรายงานฝนล่าสุดในระยะ 30 กม.', 'No current gauge report within 30 km.')}</p>` : ''
}

function renderWhy(brief,selected,lang,gaugeStatus,whyOpen) {
  const tr = local(lang), { evidence } = brief
  const heading = tr('ทำไมจึงคาดการณ์เช่นนี้','Why this outlook?')
  if (whyOpen === false) return `<details class="haze-detail" data-haze-detail="why"><summary>${heading}</summary></details>`
  const recent = evidence.retained ? tr(' · ข้อมูลภาพรวมที่เก็บไว้',' · Retained overview') : ''
  const pmExplanation = brief.selection.dataset==='border'
    ? tr('CAMS Global ความละเอียดพื้นฐาน 0.4° ทุก 3 ชม. ผู้ให้บริการแสดงรายชั่วโมง จุดทดลองห่าง 1° คำนวณจากสี่มุมของช่องเมื่อครบทุกมุม',
      'CAMS Global has a native 0.4° grid and a 3-hour step, published hourly by the provider. The pilot samples every 1° and interpolates only where all four cell corners are usable.')
    : tr('ประมาณจากจุดตัวแทนจังหวัดอย่างน้อยสามจุดใน 160 กม. และจุดใกล้สุดภายใน 80 กม. โหมดจังหวัดใช้ค่าที่จุดตัวแทนโดยตรง',
      'Point estimates require three province samples within 160 km and one within 80 km. Province mode shows its sample directly.')
  const pmModel = ['border','thailand'].includes(brief.selection.dataset)
  const bounds = evidence.pm.bounds
  const pilotBounds = bounds ? `${bounds.south}–${bounds.north}°N · ${bounds.west}–${bounds.east}°E` : null
  return `<details class="haze-detail" data-haze-detail="why"><summary>${heading}</summary>
    <div class="haze-evidence">
      <p>${tr('ประเมิน ณ (UTC)','As of UTC')} ${iso(brief.asOfMs)} · ${tr('สร้างภาพรวม UTC','Overview created UTC')} ${iso(evidence.generatedMs)}${recent}</p>
      ${currentEvidence(brief,lang)}
      ${pmModel ? receiptLine(tr('แบบจำลอง PM2.5','PM2.5 model'),evidence.pm,lang) : ''}
      ${pmModel ? `<p>${pmExplanation}${pilotBounds ? ` ${tr('ขอบเขตทดลอง','Pilot bounds')} ${pilotBounds}.` : ''}</p>` : ''}
      ${pmModel ? `<p><a href="https://ads.atmosphere.copernicus.eu/datasets/cams-global-atmospheric-composition-forecasts">Copernicus CAMS Global</a> ${tr('ผ่าน','via')} <a href="https://open-meteo.com/en/docs/air-quality-api">Open-Meteo</a> · <a href="https://open-meteo.com/en/license">CC BY 4.0</a></p>` : ''}
      <p>${brief.screening ? tr('แต่ละช่วงใช้ค่าเฉลี่ยรายชั่วโมงครบสามค่า เกณฑ์ 37.5 µg/m³ ใช้คัดกรองเพื่อเตรียมตัว ค่า AQI และมาตรฐานเฉลี่ย 24 ชั่วโมงต้องใช้ข้อมูลตามเกณฑ์ของตน',
        'Each block uses three hourly values. The 37.5 µg/m³ line is a Thai preparation reference. Official AQI and 24-hour standards use their own averaging rules.')
        : tr('ตรวจช่วงเวลาเฉลี่ย หน่วย และคำแนะนำจากหน่วยงานท้องถิ่น','Check the averaging period, units and guidance from the local authority.')}</p>
      ${pmModel ? brief.blocks.map(block => modelEvidence(block,lang)).join('') : ''}
      ${receiptLine(tr('ลมและฝนระดับภูมิภาค','Regional wind and rain'),evidence.wind,lang)}
      <p>${tr('ตัวอย่างอากาศห่าง 6° แสดงภาพรวม เส้นทางลมแสดงการเคลื่อนที่ของอากาศ จุดตรวจไฟเป็นข้อมูลในอดีต ระบุการมาถึงของควันหรือสัดส่วนมลพิษของแต่ละประเทศไม่ได้',
        'Weather samples every 6° give broad context. Wind paths show air movement and fire detections are historical. These inputs cannot establish smoke arrival or a country’s contribution.')}</p>
      ${selected.provinceWeather ? receiptLine(tr('ฝนรายชั่วโมงที่จุดตัวแทนจังหวัด','Hourly province-sample rain'),evidence.provinceWeather,lang) : ''}
      ${weatherEvidence(selected,lang)}${dailyWeather(brief,lang)}${gaugeWeather(brief.gauge,lang)}
      ${gaugeStatusNote(gaugeStatus,brief.gauge,lang)}
    </div>
  </details>`
}

export function renderHazePin(brief,{ lang='en' }={}) {
  const selected = brief.selected
  if (!selected.pm) return missing(selected.missing.pm,lang)
  const range = selected.startMs == null ? clock(selected.pm.timeMs,lang,brief.selection.zone)
    : interval(selected.startMs,selected.endMs,lang,brief.selection.zone)
  const time = range==='—' ? '' : ' · '+range
  return `${pmBasis(selected.pm,lang)} ${pmNumber(selected.pm.value)} µg/m³${time}`
}

export function renderHazeTimeline(brief,{ lang='en', selectedTime=brief.selected.startMs, gaugeStatus, whyOpen, textMode }={}) {
  const tr = local(lang), time = selectedTime ?? null, zone=brief.selection.zone
  const selected = brief.blocks.find(block => block.startMs===time) ?? brief.selected
  const index = brief.blocks.findIndex(block => block.startMs===selected.startMs)
  const currentTime = selected.startMs == null ? tr('ตอนนี้','Now') : interval(selected.startMs,selected.endMs,lang,zone)
  const status = brief.lastSupported
    ? tr(`มีข้อมูล PM ${brief.coverage.supported}/${brief.coverage.expected} ช่วง · สิ้นสุด ${clock(brief.lastSupported.endMs,lang,zone)}`,
      `${brief.coverage.supported}/${brief.coverage.expected} PM blocks · last supported through ${clock(brief.lastSupported.endMs,lang,zone)}`)
    : brief.selection.regional && brief.selection.dataset==='off' ? tr('ไม่มีพยากรณ์ PM2.5','PM2.5 forecast unavailable') : missing(brief.reasons.pm,lang)
  const note = rainNote(brief,lang)
  return `<section class="haze-timeline" aria-label="${tr('ช่วงเวลาแบบจำลอง 3 ชั่วโมง','Three-hour model timeline')}">
    ${renderComparison(brief.comparison,lang)}
    <div class="haze-time-nav">
      <button type="button" data-haze-step="prev" aria-label="${tr('ช่วงก่อนหน้า','Previous interval')}"${index<0 ? ' disabled' : ''}>‹</button>
      <output>${esc(currentTime)} <small>${esc(zoneLabel(zone,brief.asOfMs,false))}</small></output>
      <button type="button" data-haze-step="next" aria-label="${tr('ช่วงถัดไป','Next interval')}"${index===brief.blocks.length-1 ? ' disabled' : ''}>›</button>
    </div>
    ${textMode?'':renderStrip(brief,lang,selected.startMs)}
    <div class="haze-timeline-key">
      ${brief.screening?`<span>${tr('เส้นคัดกรอง PM2.5 37.5','PM2.5 screening line 37.5')}</span>`:''}
      <span>${tr('— ข้อมูลขาด · 0 ค่าศูนย์','— missing · 0 zero')}</span>
      ${index>=0 ? `<button type="button" data-haze-time="now">${tr('กลับไปตอนนี้','Return to Now')}</button>` : ''}
    </div>
    <p class="haze-coverage">${esc(status)}</p>
    <p class="haze-sample">${selected.pm?`<strong>${esc(renderHazePin(brief,{lang}))}</strong>`:''}
      <span>${esc(windText(selected.wind,lang,zone))}${selected.rain ? ' · '+esc(rainText(selected.rain,lang)) : ''}</span></p>
    ${note ? `<p class="haze-rain-note">${esc(note)}</p>` : ''}
    ${dailyFallback(brief,selected,lang)}
    ${renderTable(brief,lang,textMode)}${renderWhy(brief,selected,lang,gaugeStatus,whyOpen)}
  </section>`
}

export function renderHazeBrief(brief,options) {
  return renderHazeSummary(brief,options)+renderHazeTimeline(brief,options)
}
