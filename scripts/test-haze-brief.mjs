import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { buildHazeBlocks, buildHazeBrief, createHazePmSampler, verifiedProvince } from '../public/js/hazeBrief.js'
import { renderHazeBrief, renderHazeOutlook, renderHazePin, renderHazeSummary, renderHazeTimeline } from '../public/js/hazeBriefView.js'
import { interpolatePm } from '../public/js/layers/pollution-field.js'

const HOUR = 3600000, BLOCK = 3*HOUR
const now = Date.parse('2026-12-11T20:17:00Z'), currentHour = Date.parse('2026-12-11T20:00:00Z')
const first = Date.parse('2026-12-11T21:00:00Z')
const iso = time => new Date(time).toISOString()
const geo = JSON.parse(readFileSync(new URL('../public/geo/province-boundaries.geojson', import.meta.url)))
const bangkok = { lat: 13.73, lng: 100.53, zone: 'Asia/Bangkok', label: {th:'กรุงเทพฯ',en:'Bangkok'} }
const maeSai = { lat: 20.427325, lng: 99.883842, country: 'TH', label: 'Mae Sai' }
const tachileik = { lat: 20.452, lng: 99.891, country: 'MM', label: 'Tachileik' }
const maeSot = { lat: 16.734413, lng: 98.566961, country: 'TH', label: 'Mae Sot' }
const maeHongSon = { lat: 19.3, lng: 97.96, country: 'TH' }
const sea = { lat: 12.8, lng: 100.4 }
const cambodia = { lat: 11.56, lng: 104.92 }
const sg = { lat: 1.34, lng: 103.82, country: 'SG' }
const bounds = { south: 15,north: 21,west: 96,east: 104 }

const receipt = (fetched=now,maxHours=13) => ({
  schema_version:1,status:'available',available:true,fetched_at:iso(fetched),expires_at:iso(fetched+maxHours*HOUR),
})
const frames = Array.from({length:57},(_,i) => ({time:iso(currentHour+i*HOUR),index:i+7}))
const slots = (blocks,current) => {
  const values = Array(7).fill(null)
  values.push(current,...blocks.flatMap(value => Array.isArray(value) ? value : [value,value,value]))
  return values
}
function thai(blocks,current=50){
  return { ...receipt(), frames, source:'CAMS via Open-Meteo', points:[
    { code:'10',name:'Bangkok',lat:13.78,lng:100.55,values:slots(blocks,current),raw_values:slots(blocks,current),bias_scope:'none' },
    { code:'11',name:'Samut Prakan',lat:13.61,lng:100.57,values:slots(blocks,current),raw_values:slots(blocks.map(v => Number.isFinite(v) ? v/2 : v),current/2),bias_scope:'province' },
    { code:'12',name:'Nonthaburi',lat:13.89,lng:100.5,values:slots(blocks,current),raw_values:slots(blocks,current),bias_scope:'national' },
    { code:'57',name:'Chiang Rai',lat:19.88,lng:99.83,values:slots(blocks,current),raw_values:slots(blocks,current),bias_scope:'none' },
  ] }
}
function report(id,point,value,observed=currentHour){
  return { ...point,id,name:point.label?.en ?? point.label, country:point.country ?? 'TH', source_type:'government station',
    pm25:value,observed_at:iso(observed),unit:'µg/m³',source:'PCD / Air4Thai',status:'current' }
}
function border(blocks,current=41){
  const points = []
  for(let lat=bounds.south;lat<=bounds.north;lat++){
    for(let lng=bounds.west;lng<=bounds.east;lng++){
      const delta=(lat-20)*4+(lng-99)*2
      points.push({lat,lng,model_lat:lat+.1,model_lng:lng+.12,values:slots(blocks.map(v=>v==null ? null : v+delta),current+delta)})
    }
  }
  return {...receipt(),source_id:'regional_aq',grid_degrees:1,bounds,frames,points}
}
function wind({ terrain=false,endPrefix=0 }={}){
  const points = [{lat:10,lng:100},{lat:16,lng:100},{lat:16,lng:106},{lat:10,lng:106}].map(p=>({...p,hours:
    frames.slice(0,24).map((f,index)=>({time:f.time,surface:[24,270],aloft:terrain ? [null,null] : [20,180],
      rain_mm:index===endPrefix ? 100 : index<=4 ? index : 0}))
  }))
  return {...receipt(now,9),provider:'Open-Meteo',points}
}
function provinceRain(amounts){
  const precipitation_mm = Array(7).fill(null)
  precipitation_mm.push(0,0,...amounts.flatMap(value=>[value,value,value]))
  return {...receipt(),source_id:'province_weather',frames,byCode:{'10':{
    lat:13.75,lng:100.5,model_lat:13.76,model_lng:100.54,precipitation_mm,
    precipitation_probability:precipitation_mm.map((_,i)=>i%3===0 ? 85 : 10),
    wind_speed_10m:precipitation_mm.map(()=>15),wind_direction_10m:precipitation_mm.map(()=>180),
  }}}
}

const blockThresholds = buildHazeBlocks({asOfMs:now,horizonHours:24,
  hourlyAt:t => [37.49,37.5,37.51,0][Math.floor((t-first)/BLOCK)]})
assert.deepEqual(blockThresholds.slice(0,4).map(b => b.elevated),[false,true,true,false])
assert.equal(blockThresholds[3].pm.value,0)
assert.equal(blockThresholds[4].pm,null)
assert.equal(blockThresholds.length,7)
assert.equal(blockThresholds[0].startMs,first)
assert.equal(buildHazeBlocks({asOfMs:first,hourlyAt:()=>1}).length,16)

const regionBrief = (overview={},selection={},extra={},clock=now) =>
  buildHazeBrief({overview,provincesGeojson:geo,...extra},{...bangkok,dataset:'thailand',...selection},clock)
const bkkModel = thai([35.3,43.3,27.1,17.2,22.1,39.4,46.2,51.1,48.9,34.4],35)
const samyan = report('TH:samyan',{...bangkok,label:'Samyan Mitrtown'},63.2)
const bangrak = report('TH:bangrak',{lat:13.735,lng:100.529,label:'Bangrak Lovely Plaza'},48.3)
const otherBangkok = report('TH:third',{lat:13.815,lng:100.48,label:'Nearby reporting station'},42)
const bangkokReports = [samyan,bangrak,otherBangkok]
const bkkOverview = { pollution_outlook:bkkModel, observations:bangkokReports, regional_wind:wind(), generated_at:iso(now-1500) }
const bkk = regionBrief(bkkOverview)
assert.equal(bkk.current.reported.id,'TH:samyan')
assert.equal(bkk.current.reported.value,63.2)
assert.equal(bkk.current.action,'protect')
assert.equal(bkk.current.disagreement,true)
assert.equal(bkk.current.estimate.support.length,3)
assert.equal(bkk.peak.startMs,first+7*BLOCK)
assert.equal(bkk.peak.pm.value,51.1)
assert.equal(bkk.lower.startMs,first+2*BLOCK)
assert.equal(bkk.lower.endMs,first+5*BLOCK)
assert.equal(bkk.rebound.startMs,first+5*BLOCK)
assert.equal(bkk.elevatedRuns[0].startMs,first+BLOCK)
assert.equal(bkk.lastSupported.endMs,first+10*BLOCK)
assert.equal(bkk.coverage.supported,10)
assert.equal(bkk.rainContext,null)
assert.equal(bkk.now.wind.speed,24)
assert.match(renderHazeSummary(bkk),/12 Dec 07:00–10:00/)
assert.match(renderHazeSummary(bkk),/13 Dec 01:00–04:00/)
assert.match(renderHazeSummary(bkk),/Reduce exposure now/)
assert.match(renderHazeSummary(bkk),/Samyan Mitrtown/)
assert.match(renderHazeSummary(bkk,{lang:'th'}),/ลดการรับฝุ่นตอนนี้/)
assert.match(renderHazeOutlook(bkk,{lang:'th'}),/ตรวจอีกครั้ง/)
assert.match(renderHazeBrief(bkk),/Source-reported averaging period unavailable/)
assert.match(renderHazeBrief(bkk),/Province adjustment/)
assert.match(renderHazeBrief(bkk),/National adjustment/)
assert.match(renderHazeBrief(bkk),/Raw model value/)
assert.match(renderHazeBrief(bkk),/Wind from west toward east/)
assert.match(renderHazeBrief(bkk),/12 Dec 22:00–13 Dec 01:00/)
assert.match(renderHazeBrief(bkk,{lang:'th'}),/ทำไมจึงคาดการณ์เช่นนี้/)
assert.equal(bkk.blocks[0].rain.amountMm,9)
assert.equal(bkk.blocks[0].rain.scope,'regional')
assert.equal(bkk.blocks[1].rain.amountMm,0)

const caseBrief = (blocks,extra={}) => regionBrief({pollution_outlook:thai(blocks),...extra})
const tied = caseBrief([50,50,20,40,10,0,51,51])
assert.equal(tied.peak.startMs,first+6*BLOCK)
assert.equal(tied.lull.startMs,first+2*BLOCK)
assert.equal(tied.lower.startMs,first+4*BLOCK)
assert.equal(tied.rebound.startMs,first+6*BLOCK)
assert.equal(tied.elevatedRuns.at(-1).endReason,'forecast_end')
const precision = caseBrief([37.49,37.5,37.51,0])
assert.match(renderHazeBrief(precision),/37\.49 µg\/m³/)
assert.match(renderHazeBrief(precision),/37\.51 µg\/m³/)
const lull = caseBrief([45,21,42,46])
assert.equal(lull.lower,null)
assert.match(renderHazeSummary(lull),/Possible 3-hour lull/)
assert.match(renderHazeSummary(lull,{lang:'th'}),/ช่วงสั้น 3 ชม./)
const unbroken = caseBrief([45,51,50])
assert.equal(unbroken.lower,null)
assert.match(renderHazeSummary(unbroken),/Still elevated at forecast end/)
const gapped = caseBrief([45,[40,null,40],19,18,20])
assert.equal(gapped.lower,null)
assert.equal(gapped.blocks[1].missingPmHours.length,1)
assert.match(renderHazeSummary(gapped),/then a gap leaves conditions unknown/)
assert.equal(gapped.gaps[0].startMs,first+BLOCK)
const allLow = caseBrief([10,22,7])
assert.equal(allLow.peak.pm.value,22)
assert.equal(allLow.elevatedRuns.length,0)
assert.equal(allLow.lower,null)
const noData = regionBrief()
assert.match(renderHazeSummary(noData),/No current local report/)
assert.match(renderHazeSummary(noData,{lang:'th'}),/ไม่มีรายงานปัจจุบันในพื้นที่/)
assert.match(renderHazeSummary(noData),/before leaving/)
const windGap = regionBrief({...bkkOverview,regional_wind:wind({terrain:true})},{windLevel:'aloft'})
assert.equal(windGap.blocks[0].wind,null)
assert.equal(windGap.blocks[0].rain.amountMm,9)
assert.equal(windGap.blocks[0].pm.value,35.3)
const wet = caseBrief([42,18,16],{province_weather:provinceRain([0,2,0])})
assert.equal(wet.rainContext.reason,'rain_near_lower')
assert.equal(wet.blocks[1].rain.amountMm,6)
assert.equal(wet.blocks[1].rain.probability,85)
assert.match(renderHazeBrief(wet),/Rain could help/)
const wetHigh = caseBrief([42,48,45],{province_weather:provinceRain([0,2,1])})
assert.equal(wetHigh.rainContext.reason,'rain_with_elevated')
assert.match(renderHazeBrief(wetHigh),/PM model stays elevated/)
assert.equal(caseBrief([42,18,16],{regional_wind:wind()}).rainContext,null)

const stationMaeSai = report('TH:73t',{...maeSai,label:'Mae Sai Health Office'},35.1)
const stationMaeSot = report('TH:76t',maeSot,33.7,Date.parse('2026-12-11T10:00:00Z'))
const maeHistory = {available:true,samples:[35.2,35,35,35.1].map((pm25,i)=>({pm25,observed_at:iso(currentHour+(i-3)*HOUR)}))}
const pilot = border([37.5,22,17,52])
const borderOverview = { regional_pm:pilot,pollution_outlook:bkkModel,observations:[stationMaeSai,stationMaeSot],
  station_history:{byStation:{'TH:73t':maeHistory}} }
const pair = regionBrief(borderOverview,{...maeSai,dataset:'border',monitorId:'TH:73t',scenarioOrigin:tachileik,validTime:first+BLOCK})
assert.equal(verifiedProvince(geo,maeSai).code,'57')
assert.equal(verifiedProvince(geo,maeSot).code,'63')
assert.equal(verifiedProvince(geo,maeHongSon).code,'58')
assert.equal(verifiedProvince(geo,tachileik),null)
assert.equal(verifiedProvince(geo,sea),null)
assert.equal(pair.current.reported.name.en,'Mae Sai Health Office')
assert.equal(pair.current.history.trend,'little_change')
const historyGap = regionBrief(borderOverview,{...maeSai,dataset:'border',monitorId:'TH:73t'},
  {stationHistory:{available:true,samples:maeHistory.samples.filter((_,i)=>i!==1)}})
assert.equal(historyGap.current.history.trend,null)
assert.match(renderHazeBrief(historyGap),/Missing hour/)
assert.equal(pair.comparison.sharedSupport,true)
assert.equal(pair.comparison.home.zone,'Asia/Bangkok')
assert.equal(pair.comparison.away.zone,'Asia/Yangon')
assert.equal(pair.comparison.home.pm.support.length,4)
assert.ok(pair.comparison.away.pm.support.every(point=>Number.isFinite(point.model_lat)))
assert.equal(pair.comparison.startMs,first+BLOCK)
assert.equal(pair.comparison.endMs,first+2*BLOCK)
assert.match(renderHazeBrief(pair),/MMT \(UTC\+06:30\)/)
assert.match(renderHazeBrief(pair),/07:00–10:00/)
assert.match(renderHazeBrief(pair),/06:30–09:30/)
assert.match(renderHazeBrief(pair),/Both use the same model support/)
assert.match(renderHazeBrief(pair,{lang:'th'}),/ใช้กลุ่มจุดตัวอย่างแบบจำลองชุดเดียวกัน/)
assert.match(renderHazePin(pair),/Raw border model estimate/)
const painter = createHazePmSampler(borderOverview,geo,'border',now,first+BLOCK)
assert.equal(painter(maeSai.lat,maeSai.lng,false).value,pair.selected.pm.value)
const across = regionBrief(borderOverview,{...tachileik,country:'MM',dataset:'thailand'})
assert.equal(across.current.reported,null)
assert.equal(across.current.crossBorder[0].id,'TH:73t')
assert.equal(across.reasons.pm,'outside_thailand')
assert.equal(regionBrief(borderOverview,{...maeSai}).reasons.pm,'insufficient_pm_support')
assert.ok(regionBrief(borderOverview,{...maeHongSon,dataset:'border'}).current.model)
assert.equal(regionBrief(borderOverview,{...cambodia,dataset:'border'}).reasons.pm,'outside_pilot')
assert.equal(regionBrief(borderOverview,{...sea,dataset:'thailand'}).reasons.pm,'outside_thailand')
const missingCorner = structuredClone(borderOverview)
missingCorner.regional_pm.points.find(p=>p.lat===20&&p.lng===99).values[8]=null
const incompletePair = regionBrief(missingCorner,{...maeSai,dataset:'border',scenarioOrigin:tachileik,validTime:first})
assert.equal(incompletePair.comparison.home.pm,null)
assert.equal(incompletePair.comparison.away.pm,null)
assert.equal(incompletePair.comparison.missing.home,'insufficient_pm_support')
assert.equal(incompletePair.selected.pm,null)
const stale = regionBrief(borderOverview,{...maeSot,dataset:'border',monitorId:'TH:76t'})
assert.equal(stale.current.reported.status,'stale')
assert.match(renderHazeSummary(stale),/Last report at Mae Sot 33.7 µg\/m³ · 11 Dec,? 17:00/)
assert.equal(stale.current.action,null)
const rawCentroid = regionBrief(bkkOverview,{ mode:'province',provinceCode:'10' })
assert.equal(rawCentroid.peak.pm.basis,'thailand_centroid')
assert.equal(rawCentroid.peak.pm.support[0].raw,51.1)
assert.equal(rawCentroid.peak.pm.support[0].biasScope,'none')

const singapore = {...report('SG:central',{...sg,label:'Central'},18),source:'NEA / data.gov.sg',
  source_type:'government regional reading',averaging_period:'1 hour'}
const nearSingapore = regionBrief({observations:[singapore]},{...sg,dataset:'reported',monitorId:'SG:central'})
assert.equal(nearSingapore.current.reported.sourceType,'reporting_area')
assert.match(renderHazeBrief(nearSingapore),/1-hour mean/)
assert.match(renderHazeSummary(nearSingapore),/Singapore regional reading/)
assert.doesNotMatch(renderHazeSummary(nearSingapore),/regional label|km away/)
assert.equal(nearSingapore.current.estimate,null)

const cluster = [{id:'x',lat:13,lng:100,pm25:0},{id:'y',lat:13.1,lng:100.1,pm25:37.5},{id:'x',lat:13.2,lng:100.05,pm25:10}]
assert.equal(interpolatePm(13,100,cluster),null)
assert.equal(createHazePmSampler({observations:bangkokReports},null,'reported',now)(bangkok.lat,bangkok.lng),null)
const incompatible = [{...samyan,averaging_hours:1},{...bangrak,averaging_hours:24},otherBangkok]
assert.equal(createHazePmSampler({observations:incompatible},geo,'reported',now)(bangkok.lat,bangkok.lng),null)
assert.ok(createHazePmSampler({observations:bangkokReports},geo,'reported',now)(bangkok.lat,bangkok.lng)?.support)
assert.equal(interpolatePm(13,100,[{lat:13.31,lng:100,pm25:1},{lat:13.32,lng:100.02,pm25:2},{lat:13.33,lng:100.05,pm25:3}]),null)

const windExpired = regionBrief(bkkOverview,{}, {},now+9*HOUR+1)
assert.equal(windExpired.now.wind,null)
assert.equal(windExpired.reasons.wind,'stale')
assert.ok(windExpired.lastSupported)
const pilotExpired = regionBrief(borderOverview,{...maeSai,dataset:'border'},{},now+13*HOUR+1)
assert.equal(pilotExpired.current.model,null)
assert.equal(pilotExpired.reasons.pm,'stale')
const recentWeather = provinceRain([1,1,1])
const retainedOld = regionBrief({...bkkOverview,pollution_outlook:{...bkkModel,...receipt(now-14*HOUR)},province_weather:recentWeather,overview_status:'refreshing'})
assert.equal(retainedOld.reasons.pm,'stale')
assert.equal(retainedOld.current.model,null)
assert.ok(retainedOld.blocks[0].rain)
assert.equal(retainedOld.evidence.retained,true)
const disabled = regionBrief({regional_pm_status:{status:'disabled'}},{...maeSai,dataset:'border'})
assert.match(renderHazeSummary(disabled),/Pilot feed disabled/)

const daily = regionBrief({pollution_outlook:bkkModel,daily_weather:{source_id:'openmeteo',byCode:{'10':[
  {date:'2026-12-12',start_at:'2026-12-12T00:00:00+07:00',end_at:'2026-12-13T00:00:00+07:00',expires_at:iso(now+HOUR),precipitation_mm:0,precipitation_probability:45},
]}}})
assert.match(renderHazeBrief(daily),/Daily province rain forecast · 12 Dec ICT · 0 mm · peak hourly chance 45% · No hourly timing available/)
assert.match(renderHazeBrief(daily,{lang:'th'}),/โอกาสฝนรายชั่วโมงสูงสุด 45%/)
assert.equal(daily.rainContext,null)

const rainNoPair = regionBrief({...bkkOverview,rain_gauges:{...receipt(),source_id:'thaiwater_rain',points:[
  {id:'gauge-1',lat:13.74,lng:100.53,name:'Canal gauge',precipitation_mm:3,interval_hours:1,observed_at:iso(currentHour),expires_at:iso(currentHour+HOUR)},
]}})
assert.match(renderHazeBrief(rainNoPair),/Nearest current rain gauge/)
assert.match(renderHazeBrief(rainNoPair),/observed PM change is unknown/)
assert.equal(rainNoPair.gauge.pairing,null)
const dryGauge = {...receipt(),source_id:'thaiwater_rain',points:[
  {id:'gauge-2',...maeSai,name:'Border gauge',precipitation_mm:0,interval_hours:1,observed_at:iso(currentHour),expires_at:iso(currentHour+HOUR)},
]}
const dryLocal = regionBrief({...borderOverview,rain_gauges:dryGauge},{...maeSai,dataset:'border'})
assert.match(renderHazeBrief(dryLocal),/Nearest current rain gauge/)
assert.match(renderHazeBrief(dryLocal),/Border gauge · 0 km · 0 mm/)
assert.match(renderHazeTimeline(dryLocal,{whyOpen:false}),/Why this outlook/)
assert.doesNotMatch(renderHazeTimeline(dryLocal,{whyOpen:false}),/Border gauge/)
assert.match(renderHazeTimeline(dryLocal,{whyOpen:true}),/Border gauge · 0 km · 0 mm/)
assert.match(renderHazeBrief(dryLocal,{lang:'th'}),/สถานีวัดฝนใกล้ที่สุดที่มีค่าปัจจุบัน/)
assert.doesNotMatch(renderHazeBrief(dryLocal),/Check PM2.5 at the same monitor after rain/)
const foreignGauge = regionBrief({...borderOverview,rain_gauges:{...dryGauge,
  points:[{...dryGauge.points[0],precipitation_mm:3}]}},{...tachileik,dataset:'border'})
assert.equal(foreignGauge.gauge.localGauge,false)
assert.match(renderHazeBrief(foreignGauge),/Nearest current rain gauge in Thailand/)
assert.doesNotMatch(renderHazeBrief(foreignGauge),/Check PM2.5 at the same monitor after rain/)
console.log('PASS shared PM surface, fixed-time decisions, dated Thai and English evidence, border support and clocks, no-reading actions, and independent rain and wind')
