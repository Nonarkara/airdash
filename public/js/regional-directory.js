import { escapeHtml as esc } from './fmt.js?v=2.4.148'
import { reportStatus, stationDistance } from './hazePm.js?v=2.4.148'
import { fireView } from './regional-fire-view.js?v=2.4.148'
import { ADINET, ASMC, REGION_COUNTRIES, regionCountry, searchRegionalPlaces } from './regional-places.js?v=2.4.148'

const SOURCE_TEXT = {
  TH: ['รายงานจากสถานี Air4Thai ยังไม่ยืนยันช่วงเฉลี่ยของค่าที่ใช้','Air4Thai station reports. Averaging period for the supplied field is unverified.'],
  SG: ['ค่าเฉลี่ย 1 ชั่วโมงใน 5 พื้นที่รายงานของ NEA','NEA one-hour averages for five reporting areas.'],
  MY: ['APIMS แสดงดัชนีมลพิษทางอากาศของมาเลเซีย','APIMS publishes Malaysia’s Air Pollutant Index.'],
  VN: ['CEM แสดงดัชนี VN_AQI','CEM publishes the Vietnamese VN_AQI index.'],
  BN: ['JASTRe เผยแพร่ดัชนี PSI','JASTRe publishes the local PSI index.'],
  TL: ['DNMG เผยแพร่พยากรณ์และประกาศอากาศ','DNMG publishes weather forecasts and warnings.'],
  LA: ['ตรวจวันที่และช่วงเฉลี่ย 24 ชั่วโมงของแต่ละรายการ','Check each observation date and 24-hour averaging window.'],
}
const statusText = {
  current: ['มีรายงานล่าสุด','Current reports'],
  stale: ['รายงานเก่า','Stale reports'],
  unconnected: ['ยังไม่ได้เชื่อมต่อรายงาน PM2.5','PM2.5 feed unconnected'],
  unavailable: ['รายงาน PM2.5 ไม่พร้อม','PM2.5 reports unavailable'],
  loading: ['กำลังตรวจรายงาน PM2.5','Checking PM2.5 reports'],
}
export const coverageLabel = (state,tr) => tr(...(statusText[state]??statusText.unavailable))
const HOUR = 3_600_000
const LINK_REVIEW = '2026-12-13'
const UNCONFIRMED_LINKS = new Set(['TH','LA'])
const validDate = (date, now) => Number.isFinite(Date.parse(date)) && Date.parse(date) <= now + 5 * 60_000

export function countryCoverage(country, overview, now, phase = 'loading') {
  if (!country.hasObservations) return { state: 'unconnected', fresh: 0, stale: 0 }
  if (!overview) return { state: phase === 'error' ? 'unavailable' : 'loading', fresh: 0, stale: 0 }
  const seen = new Set()
  let fresh = 0, stale = 0, newest = null
  const rows = (overview.observations ?? []).filter(row=>row.country===country.code)
    .sort((a,b)=>Date.parse(b.observed_at)-Date.parse(a.observed_at))
  for (const row of rows) {
    const status = reportStatus(row, now)
    if (status === 'invalid' || seen.has(row.id)) continue
    seen.add(row.id)
    if (status === 'current') fresh++
    else stale++
    if (!newest || Date.parse(row.observed_at) > Date.parse(newest)) newest = row.observed_at
  }
  return { state: fresh ? 'current' : stale ? 'stale' : 'unavailable', fresh, stale, newest }
}

export function countryFlood(flood, country, now) {
  const checked = Date.parse(flood?.checked_at)
  if (!flood?.available || !validDate(flood.checked_at,now) || now - checked > 6 * HOUR) {
    return { state: 'unavailable', events: [] }
  }
  const unique = new Set()
  const events = (flood.events ?? []).filter(row => {
    const end = Date.parse(row.period_end)
    if (!row.id || unique.has(row.id) || !Number.isFinite(end) || end < now - 14 * 24 * HOUR
      || (country && !row.countries?.includes(country.iso3))) return false
    unique.add(row.id)
    return true
  })
  return { state: (flood.pagination_complete ?? flood.complete) && flood.rejected===0 ? 'current' : 'partial', events }
}

export function fireNear(fires, place, now) {
  const state=fireView(fires,now)
  if (!state.available || !Number.isFinite(place?.lat) || place.areaId) return { state: state.available ? 'region' : 'unavailable', nearest: null }
  const bounds = fires.bounds
  const inside = Array.isArray(bounds) && bounds.length===4 && place.lat>=bounds[0]&&place.lng>=bounds[1]
    && place.lat<=bounds[2]&&place.lng<=bounds[3]
  if (!inside) return { state: 'outside', nearest: null }
  let nearest=null
  for (const cell of state.cells) {
    const distance=stationDistance(place,cell)
    if (distance!==null && distance<=100 && (!nearest||distance<nearest.distance)) nearest={cell,distance}
  }
  return { state: state.partial?'partial':'current',nearest }
}

const https = value => /^https:\/\//.test(value??'') ? value : null

export function sourceLinks(country, tr) {
  const items = country ? [[country.agency,country.url],country.extra] : []
  return [...items,[tr('ควันภูมิภาค ASMC','ASMC regional haze'),ASMC],
    [tr('รายงานภัยพิบัติอาเซียน','ASEAN disaster reports'),ADINET]].filter(Boolean)
    .map(([label,url])=>`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`).join(' · ')
}

export function createRegionalDirectory({ tr, getLang, selectCountry, selectPlace, clock }) {
  const el=id=>document.getElementById(id)
  const countries=Object.values(REGION_COUNTRIES)
  const select=el('region-country'), search=el('region-search'), choices=el('region-places')
  let overview, countryCode=null, selectedPlace=null, phase='loading', choiceKey
  function syncPlaces() {
    const query=search.value.trim()
    const key=JSON.stringify([query,countryCode,selectedPlace?.id,getLang()])
    if (choiceKey===key) return
    choiceKey=key
    const list=searchRegionalPlaces(query,query ? null : countryCode)
    choices.innerHTML=`<option value="">${tr('เลือกสถานที่','Choose a place')}</option>`+list.map(place=>{
      const country=regionCountry(place.country)
      const label=place.label[getLang()]
      const native=!place.areaId&&place.native!==label ? ' · '+place.native : ''
      return `<option value="${place.id}">${esc(label+native)} · ${esc(country[getLang()])}</option>`
    }).join('')
    choices.value=selectedPlace?.id??''
    el('region-search-result').textContent=query ? list.length
      ? tr(`พบ ${list.length} แห่ง`,`${list.length} places found`)
      : tr('ไม่พบสถานที่ ลองค้นชื่ออื่น','No listed place matches. Try another name.') : ''
  }
  function updateCountryOptions() {
    const label=tr('ทั้งภูมิภาค','All countries')
    if (select.options[0]?.textContent===label && select.options.length===12) return
    select.innerHTML=`<option value="">${label}</option>`+countries.map(c=>`<option value="${c.code}">${esc(c[getLang()])}</option>`).join('')
  }
  function updateViewLinks() {
    const url=new URL(location.href)
    if (url.searchParams.get('view')==='text') url.searchParams.delete('view')
    else url.searchParams.set('view','text')
    // Keep share links limited to allowlisted public places and comparison.
    for (const key of [...url.searchParams.keys()]) {
      if (!['view','place','compare','country','province','haze'].includes(key)) url.searchParams.delete(key)
    }
    el('region-mode').href=url.pathname+url.search
    el('region-mode').textContent=document.body.classList.contains('region-text')
      ? tr('เปิดมุมมองแผนที่','Open map view') : tr('เปิดมุมมองข้อความ','Open text view')
  }
  function render() {
    const now=Date.now(), country=regionCountry(countryCode)
    select.value=countryCode??''
    const date=selectedPlace?.manualZone??selectedPlace?.zone??country?.zone??'UTC'
    const lang=getLang()
    const stage=el('region-country-evidence')
    const status=country ? countryCoverage(country,overview,now,phase) : null
    const title=country?.[lang]??tr('เอเชียตะวันออกเฉียงใต้','Southeast Asia')
    el('region-country-title').textContent=title
    const freshCount=countries.filter(c=>countryCoverage(c,overview,now,phase).state==='current').length
    const note=status ? tr(...statusText[status.state])+(status.fresh ? ` · ${status.fresh}`:'')
      : tr(`${freshCount} จาก 11 ประเทศมีรายงาน PM2.5 ล่าสุด`,`${freshCount} of 11 countries have current PM2.5 reports`)
    const sourceNote=country&&SOURCE_TEXT[country.code] ? tr(...SOURCE_TEXT[country.code]) : ''
    const sourceCheck=UNCONFIRMED_LINKS.has(country?.code)
      ? tr('ยังยืนยันการเข้าถึงหน้าต้นทางไม่ได้ ใช้ลิงก์ภูมิภาคได้','Official page reachability is unconfirmed. Regional references are also available.')
      : ''
    const last=status?.newest? `<p>${tr('เวลารายงานล่าสุด','Latest observation')} · ${esc(clock(status.newest,date))}</p>` : ''
    const fire=fireNear(overview?.fires,selectedPlace,now)
    const fireNote=fire.nearest
      ? `<p>${tr('การตรวจจับไฟดาวเทียมภายใน 100 กม.','Satellite fire detections within 100 km')} · ${fire.nearest.cell.detections} · ${esc(clock(fire.nearest.cell.last_observed_at,selectedPlace?.zone??date))}${fire.state==='partial'?' · '+tr('ข้อมูลไม่ครบ','Partial coverage'):''}</p>`
      : selectedPlace && !selectedPlace.areaId ? `<p>${fire.state==='current'||fire.state==='partial' ? tr('ไม่พบการตรวจจับในข้อมูลที่มีภายใน 100 กม.','No detections within 100 km in available data') : tr('ไม่มีข้อมูลการตรวจจับไฟเฉพาะจุด','Local fire detections unavailable')}</p>` : ''
    const flood=countryFlood(overview?.flood,country,now)
    const floodNote=flood.state==='unavailable'?tr('รายงานน้ำท่วมไม่พร้อม','Flood reports unavailable')
      : `${flood.events.length} ${tr('รายงานน้ำท่วมใน 14 วัน','flood reports in 14 days')}${flood.state==='partial'?' · '+tr('ข้อมูลไม่ครบ','Partial coverage'):''}`
    const events=flood.events.map(row=>{
      const url=https(row.url)
      const at=clock(row.updated_at??row.period_start,date)
      return `<li>GDACS · ${esc(at)} · ${url?`<a href="${esc(url)}">${esc(row.name)}</a>`:esc(row.name)}</li>`
    }).join('')
    const warning=tr('ตรวจประกาศท้องถิ่น ข้อมูลขาดไม่ยืนยันว่าปลอดภัย','Check local advisories. Gaps leave conditions unknown.')
    const areaLinks=country?.code==='SG'? `<p>${tr('เลือกพื้นที่ของ NEA จากรายการสถานที่','Choose a named NEA area from the place list.')}</p>` : ''
    stage.innerHTML=`<p><strong>${esc(note)}</strong>${sourceNote?' · '+esc(sourceNote):''}</p>${last}${areaLinks}${fireNote}
      <p>${esc(floodNote)} · ${warning}</p>${events?`<details><summary>${tr('รายการ GDACS','GDACS event list')}</summary><ul>${events}</ul></details>`:''}
      <p class="region-official">${sourceLinks(country,tr)}</p>${sourceCheck ? `<p class="caption">${sourceCheck} · ${LINK_REVIEW}</p>`:''}`
  }
  function renderList() {
    el('countries').innerHTML=countries.map(country=>{
      const status=countryCoverage(country,overview,Date.now(),phase)
      return `<article><button type="button" data-country="${country.code}">${esc(country[getLang()])}</button><p>${tr(...statusText[status.state])}${status.fresh ? ` · ${status.fresh}`:''}</p><a href="${esc(country.url)}">${esc(country.agency)}</a></article>`
    }).join('')
  }
  el('countries').onclick=event=>{
    const code=event.target.closest('[data-country]')?.dataset.country
    if (regionCountry(code)) {
      selectCountry(code)
      el('region-country').focus()
    }
  }
  select.onchange=()=>selectCountry(select.value||null)
  search.oninput=syncPlaces
  search.onkeydown=event=>{
    if (event.key==='Enter'&&choices.options.length===2) {
      event.preventDefault()
      selectPlace(choices.options[1].value)
    }
  }
  choices.onchange=()=>{ if (choices.value) selectPlace(choices.value) }
  return {
    context(code,place) {
      if (countryCode!==code) search.value=''
      countryCode=code
      selectedPlace=place
      const host=el(place&&!document.body.classList.contains('region-classic')?'haze-place-country':'region-country-home')
      const evidence=el('region-country-evidence')
      if(evidence.parentNode!==host)host.append(evidence)
      document.body.classList.toggle('region-place-selected',Boolean(place))
      updateCountryOptions();syncPlaces();updateViewLinks();render()
    },
    update(value,state) { overview=value;phase=state;render();renderList() },
    translate() { updateCountryOptions();select.value=countryCode??'';syncPlaces();updateViewLinks() },
  }
}
