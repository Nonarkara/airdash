import { createRegionalWindView } from './regional-wind-view.js?v=2.4.147'
import { fireView, fireOpacity } from './regional-fire-view.js?v=2.4.147'
import { createPollutionField } from './layers/pollution-field.js?v=2.4.147'
import { escapeHtml as esc } from './fmt.js?v=2.4.147'
import { readPreference, writePreference } from './preferences.js?v=2.4.147'
let lang=readPreference('ad_lang')==='th'?'th':'en'
const tr=(th,en)=>lang==='th'?th:en
const whole=[[-11,92],[28,142]]
const hazeRequested=new URLSearchParams(location.search).get('haze')!=='0'
const hazeModule=hazeRequested?await import('./regional-haze-view.js?v=2.4.147').catch(()=>null):null
const hazeEnabled=Boolean(hazeModule)
let hazeView,obsMarkerSignature,fireMarkerSignature
const map=L.map('regional-map',{minZoom:3,maxZoom:12,preferCanvas:true,fadeAnimation:false,zoomAnimation:false,markerZoomAnimation:false}).fitBounds(whole)
map.attributionControl.setPrefix(false)
const basemap=L.tileLayer('https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}',{maxNativeZoom:16,attribution:'Esri, HERE, Garmin · © OpenStreetMap'}).addTo(map)
const pm=L.layerGroup().addTo(map),fire=L.layerGroup().addTo(map)
const field=createPollutionField().addTo(map)

const floods=L.layerGroup().addTo(map)

const fireBounds=L.rectangle([[4,92],[29,110]],{weight:1,dashArray:'6 6',color:'#86551c',fill:false,interactive:false}).addTo(map)
let data=null,imagery=null,loading=false,lastError=false,refreshFollowups=0,refreshFollowupTimer=null
const byId=id=>document.getElementById(id)
function clock(time){if(!time)return '—';const date=new Date(time);return Number.isFinite(date.getTime())?date.toLocaleString(lang==='th'?'th-TH':'en-GB',{timeZone:'Asia/Bangkok',hour12:false})+' ICT':'—'}
const windViewUI=createRegionalWindView({
 map,tr,clock,unified:hazeEnabled,
 onLevel:()=>hazeView?.render(),
 onOrigin:(lat,lng,label)=>hazeView?.scenario(lat,lng,label),
})
basemap.on('tileerror',()=>hazeView?.basemapUnavailable())
basemap.on('tileload',()=>hazeView?.basemapAvailable())

// A test hook: the live check has to be able to read the map's zoom and
// centre, or it cannot prove that a focused path survives a resize — it
// would be comparing two nulls and calling it a pass.
window.__regionMap=map
function translate(){document.documentElement.lang=lang;
 byId('haze-dataset').setAttribute('aria-label',tr('ข้อมูลฝุ่นบนแผนที่','Map PM data'));byId('watch-area').setAttribute('aria-label',tr('พื้นที่เฝ้าระวัง','Watch area'));for(const n of document.querySelectorAll('[data-t]')){const [th,en]=n.dataset.t.split('|');n.textContent=tr(th,en)}byId('language').textContent=lang==='th'?'EN':'ไทย';paint();setImagery()}
byId('language').onclick=()=>{lang=lang==='th'?'en':'th';writePreference('ad_lang',lang);translate()}
byId('reset-map').onclick=()=>{windViewUI.unfocus();byId('watch-area').value='region';map.fitBounds(whole,{animate:false})}
const watchAreas={region:whole,mainland:[[4,92],[29,110]],myanmar:[[9,92],[29,102]],indonesia:[[-11,95],[6,142]]}
function fitWatchArea(){map.fitBounds(watchAreas[byId('watch-area').value]??whole,{animate:false})}
fitWatchArea()
byId('watch-area').onchange=()=>{if(hazeView&&byId('watch-area').value==='pin'){hazeView.focusHome();return}fitWatchArea();if(hazeView)return;const seeds={myanmar:[20,98],indonesia:[0,114],mainland:[20,98],region:[20,98]};windViewUI.select(...seeds[byId('watch-area').value])}
map.on('resize',e=>{
 // Scrollbar/layout-size changes must not reset the user's geographic task.
 if(hazeView)return
 if(Math.abs(e.newSize.x-e.oldSize.x)<20&&Math.abs(e.newSize.y-e.oldSize.y)<20)return
 if(windViewUI.isFocused())windViewUI.focus();else fitWatchArea()
})
byId('open-directory').onclick=()=>{byId('country-directory').open=true}
byId('floods').onchange=()=>byId('floods').checked?floods.addTo(map):map.removeLayer(floods)
byId('fires').onchange=()=>{byId('fires').checked?fire.addTo(map):map.removeLayer(fire)}
let imageryKey
function setImagery(){
 const id=byId('imagery').value
 if(imagery&&imageryKey!==id){map.removeLayer(imagery);imagery=null}
 imageryKey=id
 const date=new Date(Date.now()-86400000).toISOString().slice(0,10)
 const products={aod:['MODIS_Combined_Value_Added_AOD',6],colour:['MODIS_Terra_CorrectedReflectance_TrueColor',9],rain:['IMERG_Precipitation_Rate',6]}
 byId('layer-note').textContent=id==='none'?tr('ไม่มีภาพทับซ้อน ตรวจเวลาแต่ละหมุด','No imagery overlay. Inspect observation times on each pin.'):`${date} UTC · NASA GIBS · ${tr('ภาพรายวัน ไม่ใช่สภาพสดทุกจุด มีช่องว่างได้','Daily context, not live conditions at every point; gaps possible')}${id==='rain'?' · '+tr('อัตราฝน mm/h ไม่ใช่ฝนคาดการณ์หรือฝนสะสม','Rain rate mm/h, not forecast or accumulated rainfall'):''}`
 byId('imagery-legend').hidden=true
 if(!products[id]){hazeView?.setImagery(false);return}
 const legend=byId('imagery-legend')
 const legendName=id==='aod'?'MODIS_Combined_Value_Added_AOD_H':id==='rain'?'GPM_Precipitation_Rate_H':null
 legend.hidden=!legendName
 if(legendName){legend.src=`https://gibs.earthdata.nasa.gov/legends/${legendName}.svg`;legend.alt=id==='aod'?'NASA AOD dimensionless colour scale':'NASA precipitation rate colour scale (mm/h)'}
 const [product,zoom]=products[id]
 hazeView?.setImagery(true)
 if(imagery)return
 imagery=L.tileLayer(`https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/${product}/default/${date}/GoogleMapsCompatible_Level${zoom}/{z}/{y}/{x}.png`,{maxNativeZoom:zoom,maxZoom:12,opacity:.72,attribution:'NASA GIBS'}).addTo(map)
 imagery.on('tileerror',()=>{byId('layer-note').textContent=`${date} UTC · ${tr('ภาพบางส่วนโหลดไม่ได้ ข้อมูลขาดไม่ใช่อากาศสะอาด','Some imagery unavailable; a gap does not mean clean air')}`})
}
byId('imagery').onchange=()=>{if(!hazeView&&byId('imagery').value!=='none'){byId('field-mode').value='off';paintField()}setImagery()}
function paintField(){
 const mode=byId('field-mode').value,outlook=data?.pollution_outlook
 document.querySelector('.pm-scale').hidden=mode==='off'
 byId('time-control').hidden=mode!=='model'
 let points=[],note=''
 if(mode==='observed'){
  points=(data?.observations??[]).filter(r=>r.status==='current'&&Date.now()-Date.parse(r.observed_at)<=90*60000)
  note=tr('ค่าระหว่างจุดเป็นการประมาณ ไม่ใช่ค่าตรวจวัด: ต้องมีอย่างน้อย 3 จุดใน 60 กม. และห่างจุดใกล้สุดไม่เกิน 30 กม. ช่องว่างไม่ใช่อากาศสะอาด ช่วงเฉลี่ยไทย/สิงคโปร์ต่างกัน','Estimated between reports, not measured everywhere: at least 3 points within 60 km and a point within 30 km. Blank means unsupported, not clean. Thai/Singapore averaging periods differ.')
 }else if(mode==='model'){
  const fresh=outlook?.available&&Date.now()-Date.parse(outlook.issued_at)<=13*3600000
  byId('field-time').disabled=!fresh
  byId('field-time').max=Math.max(0,(outlook?.frames?.length??0)-1)
  const frame=outlook?.frames?.[Number(byId('field-time').value)]
  if(fresh&&frame){points=outlook.points.map(p=>({...p,pm25:p.values[frame.index]})).filter(p=>Number.isFinite(p.pm25));byId('field-clock').textContent=clock(frame.time)}else byId('field-clock').textContent='—'
  note=fresh?(outlook.calibration==='raw-model'?tr('CAMS ยังไม่ปรับด้วยสถานี · ','Unadjusted CAMS model · '):'')+tr('แบบจำลอง CAMS เฉพาะประเทศไทย ปรุงเป็นพื้นผิวจากจุดกึ่งกลางจังหวัด ไม่ใช่กริดต้นฉบับหรือเวลาควันมาถึง','CAMS, Thailand only. Surface estimated from province centroids, not the native model grid or smoke arrival time.')+' · '+tr('ดึงโมเดล','Model retrieved')+' '+clock(outlook.issued_at):tr('โมเดลรายชั่วโมงไม่พร้อมหรือเก่า ไม่สร้างภาพอนาคตขึ้นเอง','Hourly model unavailable or stale; no future field invented.')
  note+=' · '+tr('หมุดคือค่ารายงานปัจจุบัน ไม่ใช่ค่าในเวลาพยากรณ์','Pins remain current reports, not observations at the forecast time.')
 }else note=tr('ซ่อนพื้นผิว แสดงหมุดต้นทาง','Field hidden; source pins remain visible.')
 field.setData(points,mode==='model'?{radiusKm:160,nearestKm:80,minPoints:3}:{radiusKm:60,nearestKm:30,minPoints:3})
 byId('field-note').textContent=note
}
byId('field-mode').onchange=()=>{if(byId('field-mode').value!=='off'){byId('imagery').value='none';setImagery()}paintField()}
byId('field-time').oninput=paintField
function paint(){
 if(!data){hazeView?.render();return}
 const bounds=data.fires?.bounds
 if(Array.isArray(bounds)&&bounds.length===4)fireBounds.setBounds([[bounds[0],bounds[1]],[bounds[2],bounds[3]]])
 if(hazeView)hazeView.update(data)
 else{paintField();windViewUI.update(data.regional_wind)}
 paintFlood()
 const now=Date.now(),obs=(data.observations??[]).map(r=>{
  const age=now-Date.parse(r.observed_at)
  return {...r,status:age>90*60000||age< -300000||!Number.isFinite(age)?'stale':r.status}
 })
 const obsSignature=JSON.stringify([lang,obs])
 if(obsSignature!==obsMarkerSignature){
  obsMarkerSignature=obsSignature
  pm.clearLayers()
  for(const r of obs){
   const stale=r.status!=='current'
   const marker=L.circleMarker([r.lat,r.lng],{radius:r.country==='SG'?9:5,color:stale?'#636e75':'#086a8c',weight:2,fillOpacity:stale?.25:.7,bubblingMouseEvents:!hazeView})
    .bindPopup(`<strong>${esc(r.name)} · ${esc(r.country)}</strong><br>${r.pm25} µg/m³ PM2.5<br>${esc(r.averaging_period)}<br>${esc(r.source)} · ${esc(r.source_type)}<br>${esc(clock(r.observed_at))}<br>${esc(stale?tr('ข้อมูลเก่า ไม่ใช่สภาพปัจจุบัน','Stale; not current conditions'):tr('ค่ารายงานล่าสุด ไม่ใช่การรับรองความแม่นยำ','Recent report; not a certification of accuracy'))}`)
    .addTo(pm)
   if(hazeView)marker.on('click',()=>hazeView.station(r))
  }
 }
 const fireState=fireView(data.fires)
 const fireStatus=byId('fire-status')
 fireStatus.classList.toggle('stale',!fireState.available)
 fireStatus.textContent=fireState.available?`${tr('ทั้งภูมิภาค','Region total')}: ${fireState.detections} ${tr('การตรวจจับ / 48 ชม. สิ้นสุด','detections / 48h ending')} ${clock(data.fires.evaluated_at)} · ${data.fires.feeds_current}/${data.fires.feeds_expected} ${tr('ฟีดมีข้อมูลใหม่','feeds with recent acquisitions')}${fireState.partial?' · '+tr('ข้อมูลไม่ครบ','Partial coverage'):''}`:tr('ข้อมูลไฟไม่พร้อม เก่า หรือรอการตรวจเวลาใหม่ — ไม่ได้แปลว่าไม่มีไฟ','Fire evidence unavailable, stale or awaiting acquisition checks — not evidence of no fires')
 const fireSignature=JSON.stringify([lang,fireState.cells])
 if(fireSignature!==fireMarkerSignature){
  fireMarkerSignature=fireSignature;fire.clearLayers()
  for(const c of fireState.cells){
   L.rectangle([[c.lat-.125,c.lng-.125],[c.lat+.125,c.lng+.125]],{color:'#a44216',weight:0,fillOpacity:fireOpacity(c.detections),bubblingMouseEvents:false})
    .bindPopup(`${c.detections} ${tr('จุดตรวจจับ / 48 ชม. · จุดกลางกริด 0.25° ไม่ใช่พื้นที่เผา','detections / 48h · 0.25° cell centroid, not burned area')}<br>${esc(clock(c.first_observed_at))} → ${esc(clock(c.last_observed_at))}`)
    .on('click',()=>hazeView?hazeView.scenario(c.lat,c.lng,{th:'จุดตรวจไฟที่ผ่านมา',en:'Past fire detections'}):windViewUI.select(c.lat,c.lng)).addTo(fire)
  }
 }
 const current=obs.filter(r=>r.status==='current')
 byId('status').textContent=lastError?tr('โหลดใหม่ไม่สำเร็จ แสดงข้อมูลครั้งก่อนพร้อมเวลาเดิม','Refresh failed; showing previous evidence with its original times'):`${tr('ข้อมูล PM สดเชื่อมต่อ','Current PM feeds connected')}: ${new Set(current.map(r=>r.country)).size} / ${data.countries.length} ${tr('ประเทศ','countries')} · ${tr('สร้างภาพรวม','Overview generated')} ${clock(data.generated_at)}`
 if(!lastError&&data.overview_status)byId('status').textContent=(data.overview_status==='refresh_failed'?tr('อัปเดตไม่สำเร็จ แสดงภาพรวมครั้งก่อน · ','Refresh failed; last known overview · '):tr('ภาพรวมครั้งก่อน · ใช้ปุ่มอัปเดตเพื่อดูค่าล่าสุด · ','Last known overview · use Refresh for latest · '))+byId('status').textContent
 byId('coverage').innerHTML=['TH','SG'].map(code=>{const rows=obs.filter(r=>r.country===code),fresh=rows.filter(r=>r.status==='current');return `<div class="reading"><h3>${code==='TH'?tr('ประเทศไทย','Thailand'):tr('สิงคโปร์','Singapore')}</h3><strong>${fresh.length}</strong> ${tr('จุดรายงานสด','current reporting locations')} / ${rows.length}<p>${code==='SG'?tr('PM2.5 เฉลี่ย 1 ชั่วโมง / 5 ภูมิภาค ไม่ใช่ตำแหน่งเซ็นเซอร์','One-hour PM2.5 / five regions, not individual monitor locations'):tr('ค่าตรวจวัด Air4Thai ช่วงเฉลี่ยไม่ถูกเก็บในตารางปัจจุบัน','Air4Thai reported values; averaging window not retained in our normalized table')}</p>${code==='SG'&&!data.singapore.available?`<p class="stale">${tr('แหล่งสิงคโปร์ไม่พร้อม','Singapore feed unavailable')}</p>`:''}</div>`}).join('')+`<p>${tr('ตรวจแหล่งไฟ','Fire source checked')}: ${esc(clock(data.fires?.checked_at))} · ${data.fires?.available?Number.isFinite(data.fires.feeds_ok)?`${data.fires.feeds_current} / ${data.fires.feeds_expected} ${tr('ฟีดมีข้อมูลตรวจจับใหม่ · มีช่องว่างจากเมฆและรอบโคจร','feeds with recent acquisitions · cloud and overpass gaps remain')}`:tr('ข้อมูลเก่าเฉพาะแผ่นดินใหญ่ รอเชื่อมต่อส่วนทะเล','Legacy mainland archive; maritime coverage not yet collected'):tr('ไม่พร้อมหรือเก่า','Unavailable or stale')}</p><details><summary>${tr('ค่ารายภูมิภาคของสิงคโปร์','Singapore regional readings')}</summary>${obs.filter(r=>r.country==='SG').map(r=>`<p>${esc(r.name)}: <strong>${r.pm25} µg/m³</strong><br>${esc(clock(r.observed_at))} · ${esc(r.status)}</p>`).join('')||tr('ไม่มีข้อมูล','No readings')}</details>`
 byId('countries').innerHTML=data.countries.map(c=>{const rows=obs.filter(r=>r.country===c.code);return `<article><button data-country="${c.code}">${esc(lang==='th'?c.name_th:c.name_en)}</button><p class="status-label">${rows.length?`${rows.filter(r=>r.status==='current').length} ${tr('จุดสด','current')} / ${rows.length} ${tr('จุดรายงาน','reporting locations')}`:tr('ยังไม่เชื่อมต่อค่าตัวเลข','Numeric feed not connected')}</p><p>${esc(c.note_en)}</p><a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.agency)} ↗</a></article>`}).join('')
 for(const b of document.querySelectorAll('[data-country]'))b.onclick=()=>{const c=data.countries.find(c=>c.code===b.dataset.country);map.setView([c.lat,c.lng],c.code==='SG'?10:c.code==='ID'?4:6);byId('regional-map').scrollIntoView({block:'center',behavior:'instant'})}
 byId('resources').innerHTML=data.resources.map(r=>`<article><h3><a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.name)} ↗</a></h3><p>${esc(r.role)}</p></article>`).join('')
}
if(hazeEnabled){
 hazeView=hazeModule.createRegionalHazeView({
  map,field,windView:windViewUI,tr,getLang:()=>lang,
  refreshOverview:()=>load(),
  closeImagery:()=>{if(byId('imagery').value!=='none'){byId('imagery').value='none';setImagery()}},
 })
 const resizeMap=()=>map.invalidateSize({animate:false,debounceMoveend:true})
 if(typeof ResizeObserver==='function')new ResizeObserver(resizeMap).observe(byId('regional-map'))
 requestAnimationFrame(resizeMap)
 if(!byId('fires').checked)map.removeLayer(fire)
 byId('fires').onchange=()=>{
  if(byId('fires').checked){fire.addTo(map);fireBounds.addTo(map)}
  else{map.removeLayer(fire);map.removeLayer(fireBounds)}
  windViewUI.draw()
 }
 if(!byId('fires').checked)map.removeLayer(fireBounds)
 const resume=()=>{
  if(document.hidden)return
  paint()
  if(!refreshFollowupTimer)load()
 }
 document.addEventListener('visibilitychange',resume)
 window.addEventListener('online',resume)
 window.addEventListener('pageshow',event=>{if(event.persisted)resume()})
 setInterval(()=>{if(!document.hidden&&!refreshFollowupTimer)load()},300000)
}else{
 const earlier=new URLSearchParams(location.search)
 earlier.set('haze','1')
 const link=byId('haze-layout-link')
 link.href='/region.html?'+earlier.toString()
 link.dataset.t='เปิดมุมมองช่วงเวลาฝุ่น|Open haze timeline view'
}
function paintFlood(){
 floods.clearLayers()
 const f=data?.flood,age=Date.now()-Date.parse(f?.checked_at),fresh=f?.available&&Number.isFinite(age)&&age>=-300000&&age<=6*3600000
 const events=fresh?(f.events??[]).filter(e=>Date.parse(e.period_end)>=Date.now()-14*86400000):[]
 byId('flood-status').textContent=fresh?`${events.length} ${tr('รายงาน / 14 วัน · ตรวจแหล่ง','reports / 14 days · Source checked')} ${clock(f.checked_at)}${(f.pagination_complete??f.complete)&&f.rejected===0?'':' · '+tr('ข้อมูลไม่ครบ','Partial coverage')}`:tr('รายงานน้ำท่วมไม่พร้อมหรือเก่า ไม่ใช่สถานการณ์ปกติ','Flood reports unavailable or stale; this does not mean normal conditions.')
 const detail=e=>`<strong>${esc(e.name)}</strong><br>${esc(e.countries.join(' / '))}<br>${tr('ระดับผลกระทบมนุษยธรรม GDACS','GDACS humanitarian impact alert')}: ${esc(e.alert)}<br>${tr('ช่วงรายงาน','Reported period')}: ${esc(clock(e.period_start))} → ${esc(clock(e.period_end))}<br>${tr('แก้ไขรายงาน','Report updated')}: ${esc(clock(e.updated_at))}<br>${tr('จุดอ้างอิง ไม่ใช่พื้นที่น้ำท่วม','Event location, not inundation extent')}<br><a href="${esc(e.url)}" target="_blank" rel="noopener">GDACS ↗</a>`
 for(const e of events){
  const marker=L.marker([e.lat,e.lng],{title:e.name,icon:L.divIcon({className:'regional-flood',iconSize:[26,22],iconAnchor:[13,11],html:'<span>FL</span>'})}).bindPopup(detail(e)).addTo(floods)
  marker.getElement?.()?.setAttribute('aria-label',tr('รายงานน้ำท่วม: ','Flood report: ')+e.name)
 }
 byId('flood-events').innerHTML=events.map(e=>`<p>${detail(e)}</p>`).join('')||`<p>${tr('ไม่มีรายงานที่แสดงได้ ตรวจคำเตือนของหน่วยงานท้องถิ่น','No displayable reports. Check local agency warnings.')}</p>`
 const th=f?.thailand,thAge=Date.now()-Date.parse(th?.updated_at),thFresh=th?.available&&Number.isFinite(thAge)&&thAge>=-300000&&thAge<=3600000
 const levelLabels={prepare:tr('เตรียมพร้อม','Prepare'),protect:tr('ป้องกัน','Protect'),evacuate:tr('อพยพ','Evacuate')}
 byId('thai-flood').innerHTML=thFresh?`${esc(tr('FloodDash ประเทศไทย · ปรับปรุง ','Thailand FloodDash · Updated ')+clock(th.updated_at))}${(th.warnings??[]).map(w=>`<br>${esc((lang==='th'?w.name_th:w.name_en)||w.code)} — <strong>${esc(levelLabels[w.level]??w.level)}</strong>`).join('')}`:esc(tr('การประเมิน FloodDash ประเทศไทยไม่พร้อมหรือเก่า เปิดระบบต้นทางเพื่อตรวจสถานี','Thailand FloodDash assessment unavailable or stale. Open the source system to check gauges.'))
}
async function load(){if(loading)return;loading=true;byId('refresh').disabled=true
 try{
  const url=hazeEnabled?'/api/region?view=haze-v1':'/api/region'
  const res=await fetch(url,{signal:AbortSignal.timeout(30000),cache:'no-store'})
  if(!res.ok)throw Error('Region overview unavailable')
  const next=await res.json()
  if(!Array.isArray(next?.observations)||!Array.isArray(next.countries)||!Array.isArray(next.resources)||!Number.isFinite(Date.parse(next.generated_at))){
   throw Error('Invalid regional overview')
  }
  data=next
  lastError=false
  paint()
 }
 catch{lastError=true;if(data)paint();else byId('status').textContent=tr('โหลดภาพรวมไม่สำเร็จ ลองอีกครั้งหรือเปิด ASMC / หน่วยงานต้นทาง','Regional evidence unavailable. Retry or open ASMC / official providers.');if(!data)byId('resources').innerHTML='<a href="https://asmc.asean.org/asmc-gis-portal/">ASMC haze information portal ↗</a>'}
 finally{loading=false;byId('refresh').disabled=false
  // Three coalesced follow-up reads at most. No permanent provider polling
  // loop; a failed rebuild remains labelled last-known with a manual action.
  if(data?.overview_status==='refreshing'&&refreshFollowups<3){refreshFollowups++;refreshFollowupTimer=setTimeout(()=>{refreshFollowupTimer=null;if(typeof document==='undefined'||!document.hidden)load()},5000)}
  else if(!data?.overview_status)refreshFollowups=0
 }
}
byId('refresh').onclick=()=>{
 if(refreshFollowupTimer){clearTimeout(refreshFollowupTimer);refreshFollowupTimer=null}
 refreshFollowups=0
 load()
}
translate();load()
setInterval(()=>{if(data&&!document.hidden)paint()},60000)
