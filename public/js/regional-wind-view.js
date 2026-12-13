import { windAt, airPath } from './wind-transport.js?v=2.4.148'
import { windArrowSvg } from './wind.js?v=2.4.148'
import { escapeHtml as esc } from './fmt.js?v=2.4.148'
import { HOUR_STEPS, MARK_SEPARATION_PX, CHIP_HEIGHT_PX, clusterMarks, minSeparationPx, zoomForSeparation, focusZoom } from './hour-marks.js?v=2.4.148'
export function createRegionalWindView({map,tr,clock,unified=false,onOrigin,onLevel}){
 const vectors=L.layerGroup().addTo(map),track=L.layerGroup().addTo(map)
 let data=null,origin={lat:20,lng:98},offset=0,level='surface',lastPath=[],focusActive=false
 let point=null,mapTime=null,scenarioTime=null,hasOrigin=false,releaseChoices=''
 const pathClock=time=>clock(time,unified?origin.zone??'UTC':undefined)

 const key=L.control({position:'bottomleft'});let keyNode;key.onAdd=()=>{keyNode=L.DomUtil.create('div','wind-map-key');return keyNode};key.addTo(map)
 const el=id=>document.getElementById(id)
 const instrument=document.querySelector('.wind-instrument'),home=instrument.parentElement,dialog=el('wind-dialog')
 const scenarioPicker=unified?el('wind-scenario-time'):null
 if(unified){
  for(const id of ['wind-scenario-label','wind-scenario-time'])el(id).hidden=false
  el('wind-hour').hidden=true
  document.querySelector('label[for="wind-hour"]').hidden=true
  scenarioPicker.onchange=()=>{scenarioTime=scenarioPicker.value==='selected'?null:Number(scenarioPicker.value);draw()}
 }
 el('wind-reading').onclick=()=>{if(matchMedia('(max-width:700px)').matches){el('wind-dialog-content').appendChild(instrument);dialog.showModal()}else el('wind-origin').focus()}
 dialog.onclose=()=>home.prepend(instrument)
 map.on('resize',()=>{if(dialog.open&&!matchMedia('(max-width:700px)').matches)dialog.close()})
 const compass=d=>{
  const idx=Math.round(((d%360+360)%360)/45)%8
  const directions=unified?[
   ['เหนือ','north'],['ตะวันออกเฉียงเหนือ','northeast'],['ตะวันออก','east'],['ตะวันออกเฉียงใต้','southeast'],
   ['ใต้','south'],['ตะวันตกเฉียงใต้','southwest'],['ตะวันตก','west'],['ตะวันตกเฉียงเหนือ','northwest'],
  ]:null
  return directions?tr(...directions[idx]):['N','NE','E','SE','S','SW','W','NW'][idx]
 }
 function paintScenarioTime(now,time){
  if(!unified)return
  const from=Math.floor(now/3600000)*3600000
  const hours=[...new Set((data?.points??[]).flatMap(p=>(p.hours??[]).map(h=>Date.parse(h.time))))].filter(at=>at>=from).sort((a,b)=>a-b)
  const options=[['selected',tr('ตามเวลาบนแผนที่','Use selected map time')+' · '+clock(time)],
   ...hours.map(at=>[String(at),pathClock(at)])]
  if(scenarioTime!=null&&!hours.includes(scenarioTime))options.push([String(scenarioTime),pathClock(scenarioTime)+' · '+tr('ไม่มีชั่วโมงนี้','Hour unavailable')])
  const signature=JSON.stringify(options)
  if(signature!==releaseChoices){
   scenarioPicker.innerHTML=options.map(([value,label])=>'<option value="'+value+'">'+esc(label)+'</option>').join('')
   releaseChoices=signature
  }
  scenarioPicker.value=scenarioTime==null?'selected':String(scenarioTime)
  scenarioPicker.disabled=!hasOrigin
 }

 function draw(){
  vectors.clearLayers();track.clearLayers();lastPath=[]
  const now=Date.now(),time=unified?(mapTime??Math.floor(now/3600000)*3600000):Math.floor(now/60000)*60000+offset*3600000
  const start=unified?(scenarioTime??time):time
  const sampleHour=Math.floor(time/3600000)*3600000
  el('wind-time-label').textContent=unified?tr('ชั่วโมงตัวอย่าง','Sample hour')+' · '+clock(sampleHour):clock(start)
  paintScenarioTime(now,time)
  const samplePoint=unified?point:origin
  const w=samplePoint?windAt(data,samplePoint.lat,samplePoint.lng,time,level,now):null
  const mapKey=[]
  const grid=unified&&!point&&el('wind').checked&&Array.isArray(data?.points)
  if(!unified||(w||grid)&&el('wind').checked)mapKey.push((level==='surface'?'10 m · ':'850 hPa · ')+tr('ลูกศรชี้ตามลม · km/h','Arrows point downwind · km/h'))
  if(!unified||hasOrigin&&(w||scenarioTime!=null))mapKey.push(tr('เส้น +ชม. คือสถานการณ์ลมสมมุติ','+h path shows an air-movement scenario'))
  if(!unified||el('fires').checked)mapKey.push(tr('ช่องส้ม: การตรวจจับไฟ 48 ชม.','Orange cells: 48h fire detections'))
  const keyBase=mapKey.join('\n')
  keyNode.textContent=keyBase
  keyNode.hidden=!keyBase
  if(unified&&el('wind').checked&&(w||grid)){
   for(const p of data.points){
    const v=windAt(data,p.lat,p.lng,time,level,now)
    if(!v||v.speed<.5)continue
    L.marker([p.lat,p.lng],{interactive:false,icon:L.divIcon({className:'wind-grid-label',iconSize:[46,40],iconAnchor:[23,20],html:`${windArrowSvg(v.towards,{size:24})}<span>${Math.round(v.speed)}</span>`})}).addTo(vectors)
   }
   if(w?.speed>=.5&&point&&!point.areaId)L.marker([point.lat,point.lng],{
    interactive:false,keyboard:false,zIndexOffset:850,
    icon:L.divIcon({className:'haze-pin-wind',iconSize:[32,32],iconAnchor:[16,49],html:windArrowSvg(w.towards,{size:30})}),
   }).addTo(vectors)
  }

  el('wind-receipt').textContent=data?.fetched_at?tr('ดึงพยากรณ์','Forecast retrieved')+' '+clock(data.fetched_at):tr('ยังไม่มีลมรายชั่วโมง','No hourly wind receipt')
  el('wind-level-note').textContent=level==='surface'?tr('10 ม. เหนือพื้นดิน · กริดห่าง 6° ไม่เห็นลมหุบเขา','10 m above ground · 6° samples cannot resolve valley winds'):tr('850 hPa ≈ 1.5 กม. เหนือทะเล อาจอยู่ใต้ภูเขา ไม่ใช่ความสูงควัน','850 hPa ≈ 1.5 km above sea level; may intersect terrain. Not smoke height.')
  el('wind-position').textContent=unified&&!hasOrigin?tr('เลือกจุดเปรียบเทียบหรือจุดเริ่มเส้นทาง', 'Choose a comparison point or scenario origin'):`${origin.lat.toFixed(2)}°, ${origin.lng.toFixed(2)}°`
  if(!w){el('wind-reading').setAttribute('aria-label',tr('รายละเอียดลม · ไม่มีข้อมูล','Wind details · unavailable'));el('wind-rain').textContent='';el('wind-reading').textContent=unified&&!point?tr('เลือกจุดดูลม','Choose place for wind'):tr('ไม่มีลมรายชั่วโมง','Wind unavailable');el('wind-path-summary').textContent=tr('ไม่วาดเส้นทางเมื่อข้อมูลขาดหรือเก่า','No path drawn with missing or stale winds');el('wind-steps').innerHTML='';if(!unified||!hasOrigin||scenarioTime==null)return}
  if(w){
  el('wind-reading').setAttribute('aria-label',tr('รายละเอียดลม','Wind details')+` · ${Math.round(w.speed)} km/h · ${w.speed<.5?tr('ลมสงบ','calm'):compass(w.towards)+' '+Math.round(w.towards)+'°'} · ${level==='surface'?'10 m':'850 hPa'}`)
  el('wind-reading').innerHTML=w.speed<.5?`<strong>0 <small>km/h</small></strong><span>${tr('ลมสงบ','Calm')}</span>`:`${windArrowSvg(w.towards,{size:32})}<strong>${Math.round(w.speed)} <small>km/h</small></strong><span>→ ${compass(w.towards)} <small>${Math.round(w.towards)}°</small></span>`
  if(!unified&&el('wind').checked)for(const p of data.points){const v=windAt(data,p.lat,p.lng,start,level,now);if(!v||v.speed<.5)continue
   L.marker([p.lat,p.lng],{interactive:false,icon:L.divIcon({className:'wind-grid-label',iconSize:[46,40],iconAnchor:[23,20],html:`${windArrowSvg(v.towards,{size:24})}<span>${Math.round(v.speed)}</span>`})}).addTo(vectors)
  }
  el('wind-rain').textContent=Number.isFinite(w.rain)?tr('ฝนคาดการณ์ชั่วโมงนี้','Forecast rain this hour')+`: ${w.rain.toFixed(1)} mm`:tr('ไม่มีข้อมูลฝนชั่วโมงนี้','Hourly rain unavailable')
  if(unified)el('wind-rain').textContent=w.speed<.5
   ?tr('ลมสงบที่หมุด · ','Calm at the pin · ')+clock(sampleHour)
   :tr('ลมจาก ','Wind from ')+compass(w.towards+180)+tr(' ไปทาง ',' toward ')+compass(w.towards)+` · ${Math.round(w.speed)} km/h · ${level==='surface'?'10 m':'850 hPa'} · ${clock(sampleHour)}`
  }
  if(unified&&!hasOrigin){
   el('wind-path-summary').textContent=''
   el('wind-steps').innerHTML=''
   return
  }
  if(unified&&!windAt(data,origin.lat,origin.lng,start,level,now)){
   el('wind-path-summary').textContent=tr('ไม่มีลมที่จุดเริ่ม · ','Wind unavailable at the path origin · ')+pathClock(start)
   el('wind-steps').innerHTML=''
   return
  }
  const path=airPath(data,origin,start,level,6,now)
  if(!unified)L.circleMarker([origin.lat,origin.lng],{radius:6,color:'#075672',fillColor:'#fff',fillOpacity:1,weight:3}).bindTooltip(tr('จุดเริ่มสมมุติ','Scenario release point')).addTo(track)
  if(path.points.length>1)L.polyline(path.points.map(p=>[p.lat,p.lng]),{color:'#075672',weight:4}).addTo(track)
  lastPath=path.points
  const steps=path.points.filter(p=>p.hours>0&&Math.abs(p.hours-Math.round(p.hours))<.0001)
  // The hour marks. They are never dropped: marks too close to read apart
  // are clustered into one chip that names every hour it covers, so a
  // reader is never left believing a step does not exist.
  const marks=steps.filter(p=>HOUR_STEPS.includes(p.hours)).map(p=>{const pt=map.latLngToContainerPoint([p.lat,p.lng]);return {hours:p.hours,x:pt.x,y:pt.y,time:p.time}})
  const groups=clusterMarks(marks)
  for(const g of groups){
   const tip=g.hours.length===1?pathClock(g.times[0]):g.hours.map((h,i)=>`+${h}h ${pathClock(g.times[i])}`).join(' · ')
   L.marker(map.containerPointToLatLng([g.x,g.y]),{icon:L.divIcon({className:'wind-hour-mark',iconSize:[g.width,CHIP_HEIGHT_PX],iconAnchor:[g.width/2,CHIP_HEIGHT_PX/2],html:`<span>${g.label}</span>`})}).bindTooltip(tip).addTo(track)
  }
  // When the marks cannot be read apart, the map says so instead of
  // pretending there is only one of them.
  if(marks.length&&groups.length<marks.length){
   const sepAtMax=minSeparationPx(marks)*2**(map.getMaxZoom()-map.getZoom())
   keyNode.textContent=keyBase+'\n'+(sepAtMax>=MARK_SEPARATION_PX
    ?tr('ป้ายเวลาทับกันที่ซูมนี้ — ซูมเข้าเพื่อแยก','Hour marks overlap at this zoom — zoom to separate.')
    :tr(`เส้นทางนี้ยาวเพียง ${Math.round(path.distance??0)} กม. — แยกป้ายเวลาที่นี่ไม่ได้`,`This path is only ${Math.round(path.distance??0)} km — the hour marks cannot be separated here.`))
  }
  const last=path.points.at(-1)
  if(!last)return
  el('wind-path-summary').textContent=`${tr('เส้นทางอากาศสมมุติ','Air-movement scenario')} · ${last.hours.toFixed(1)} h · ${Math.round(path.distance??0)} km${path.complete?'':' · '+tr('หยุดเมื่อข้อมูลขาด/พ้นกริด','stopped at data/grid gap')}`
  if(unified)el('wind-path-summary').textContent+=` · ${pathClock(start)}`
  el('wind-steps').innerHTML=steps.filter(p=>HOUR_STEPS.includes(p.hours)).map(p=>`<li><time>+${p.hours}h</time><span>${esc(pathClock(p.time))}</span><span>${p.lat.toFixed(2)}°, ${p.lng.toFixed(2)}°</span></li>`).join('')
 }
 function select(lat,lng){focusActive=false;origin={lat,lng};el('wind-origin').value='custom';draw()}
 if(!unified)map.on('click',e=>select(e.latlng.lat,e.latlng.lng))
 // "Zoom to +hour path" has to deliver what it promises: a view where the
 // three hour marks can be read apart. The old cap of zoom 8 put an 18 km
 // path at about 30 px — smaller than the separation — so the marks could
 // never come apart and the button was a promise the map could not keep.
 // The zoom is computed from the geometry and the map's own maximum.
 function focusPath(){
  focusActive=true
  if(dialog.open)dialog.close()
  if(!lastPath.length)return
  const bounds=L.latLngBounds(lastPath.map(p=>[p.lat,p.lng]))
  const z0=map.getZoom()
  const projected=lastPath.filter(p=>HOUR_STEPS.includes(p.hours)).map(p=>map.project([p.lat,p.lng],z0))
  const z=focusZoom({fitZoom:map.getBoundsZoom(bounds.pad(0.15)),sepZoom:zoomForSeparation(z0,minSeparationPx(projected)),maxZoom:map.getMaxZoom(),minZoom:map.getMinZoom()})
  map.setView(bounds.getCenter(),z,{animate:false})
 }
 el('focus-wind').onclick=focusPath
 map.on('zoomend',draw)
 el('wind-hour').oninput=()=>{offset=Number(el('wind-hour').value);draw()}
 el('wind-level').onchange=()=>{level=el('wind-level').value;if(unified)onLevel?.();else draw()}
 el('wind').onchange=draw
 el('wind-origin').onchange=()=>{
  const picker=el('wind-origin'),coords=picker.value.split(',').map(Number)
  if(coords.length!==2||!coords.every(Number.isFinite))return
  focusActive=false
  if(unified){
   const [th,en]=picker.selectedOptions[0].dataset.t.split('|')
   onOrigin?.(coords[0],coords[1],{th,en})
  }else{
   origin={lat:coords[0],lng:coords[1]}
   el('watch-area').value=coords[0]<6?'indonesia':coords[0]===20?'myanmar':'mainland'
   map.setView([origin.lat,origin.lng],6,{animate:false});draw()
  }
 }
 if(unified)el('wind-origin').value='custom'

 // Browsers restore form values on navigation. Read those same values when
 // evidence arrives so the selected level/origin never labels a different path.
 function readControls(){
  level=el('wind-level').value==='aloft'?'aloft':'surface'
  offset=Math.max(0,Math.min(12,Number(el('wind-hour').value)||0))
  const coords=el('wind-origin').value.split(',').map(Number)
  if(coords.length===2&&coords.every(Number.isFinite))origin={lat:coords[0],lng:coords[1]}
 }
 function sync(value,selection){
  data=value
  point=selection.point
  level=el('wind-level').value==='aloft'?'aloft':'surface'
  mapTime=selection.time
  hasOrigin=Boolean(selection.origin)
  const next=selection.origin??selection.point
  if(next)origin={lat:next.lat,lng:next.lng,zone:next.zone}
  if(!hasOrigin)scenarioTime=null
  const picker=el('wind-origin'),coordValue=`${origin.lat},${origin.lng}`
  picker.value=hasOrigin&&[...picker.options].some(option=>option.value===coordValue)?coordValue:'custom'
  draw()
 }
 return {level:()=>el('wind-level').value==='aloft'?'aloft':'surface',sync,isFocused:()=>focusActive,focus:focusPath,unfocus(){focusActive=false},update(value){data=value;readControls();draw()},select,draw}
}
