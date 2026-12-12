// A horizontal fixed-pressure/height scenario, never a smoke arrival model.
export const kmBetween=(a,b)=>{const rad=Math.PI/180,p=(a.lat+b.lat)/2*rad;return Math.hypot((a.lat-b.lat)*111.195,(a.lng-b.lng)*111.195*Math.cos(p))}
const HOUR = 3600000
export const WIND_MAX_AGE = 9 * HOUR
export const WIND_CALM_KMH = 0.5
const indexedHours = new WeakMap()

function windPointHours(point) {
 if (!indexedHours.has(point)) indexedHours.set(point, new Map((point.hours ?? []).map(h => [Date.parse(h.time), h])))
 return indexedHours.get(point)
}

function sampleRows(data,lat,lng,time,now) {
 const age=now-Date.parse(data?.fetched_at)
 const expires=Date.parse(data?.expires_at)
 if(!Number.isFinite(lat)||!Number.isFinite(lng)||lat< -11||lat>29||lng<92||lng>142)return []
 if(!data?.available||!Number.isFinite(age)||age< -300000||age>WIND_MAX_AGE||(Number.isFinite(expires)&&now>expires))return []
 const hour=Math.floor(time/HOUR)*HOUR
 const nearby=(data.points??[]).map(p=>({p,d:kmBetween({lat,lng},p)})).filter(x=>x.d<=650).sort((a,b)=>a.d-b.d).slice(0,4)
 if(!nearby.length||nearby[0].d>480)return []
 return nearby.flatMap(({p,d})=>{
  const row=windPointHours(p).get(hour)
  return row?[{p,row,weight:1/Math.max(1,d*d),distanceKm:d}]:[]
 })
}

function rainSample(rows,time) {
 const usable=rows.filter(({row})=>Number.isFinite(row.rain_mm)&&row.rain_mm>=0)
 if(usable.length<2||usable[0].distanceKm>480)return null
 const weight=usable.reduce((sum,s)=>sum+s.weight,0)
 return {amountMm:usable.reduce((sum,s)=>sum+s.row.rain_mm*s.weight,0)/weight,
  endMs:Math.floor(time/HOUR)*HOUR,sampleCount:usable.length,
  support:usable.map(({p,row,distanceKm,weight:w})=>({lat:p.lat,lng:p.lng,model_lat:p.model_lat,model_lng:p.model_lng,
   amountMm:row.rain_mm,distanceKm,weight:w/weight}))}
}

// These samples cover the preceding hour, independently of wind-level terrain masks.
export function regionalRainAt(data,lat,lng,time,now=Date.now()){
 return rainSample(sampleRows(data,lat,lng,time,now),time)
}

export function windAt(data,lat,lng,time,level='surface',now=Date.now(),includeSupport=false){
 if(!['surface','aloft'].includes(level))return null
 const rows=sampleRows(data,lat,lng,time,now)
 let east=0,north=0,total=0,count=0,nearest=Infinity
 const support=[]
 for(const {p,row,weight,distanceKm} of rows){
  const v=row[level]
  if(!Array.isArray(v)||v.length!==2||!v.every(Number.isFinite)||v[0]<0||v[0]>500||v[1]<0||v[1]>360)continue
  const towards=(v[1]+180)*Math.PI/180
  east+=Math.sin(towards)*v[0]*weight;north+=Math.cos(towards)*v[0]*weight;total+=weight;count++;nearest=Math.min(nearest,distanceKm)
  if(includeSupport) support.push({lat:p.lat,lng:p.lng,model_lat:p.model_lat,model_lng:p.model_lng,
   speed:v[0],from:v[1],distanceKm,weight})
 }
 if(count<2||nearest>480)return null
 east/=total;north/=total
 const speed=Math.hypot(east,north),towards=(Math.atan2(east,north)*180/Math.PI+360)%360
 return {east,north,speed,towards,from:(towards+180)%360,calm:speed<WIND_CALM_KMH,
  rain:rainSample(rows,time)?.amountMm??null,samples:count,timeMs:Math.floor(time/HOUR)*HOUR,level,
  ...(includeSupport?{support:support.map(row=>({...row,weight:row.weight/total}))}:{})}
}
export function airPath(data,start,time,level='surface',hours=6,now=Date.now()){
 if(!Number.isFinite(start.lat)||!Number.isFinite(start.lng)||start.lat< -11||start.lat>29||start.lng<92||start.lng>142||!Number.isFinite(time)||hours<0||hours>6)return {points:[],complete:false}
 const points=[{...start,time,hours:0}],end=time+hours*3600000;let at=time,pos={...start},distance=0
 while(at<end){const w=windAt(data,pos.lat,pos.lng,at,level,now);if(!w)return {points,complete:false,distance}
  // Bound integration to 15 min and never cross a missing model hour.
  const dt=Math.min(900000,end-at,(Math.floor(at/3600000)+1)*3600000-at,time+(Math.floor((at-time)/3600000)+1)*3600000-at),h=dt/3600000
  const nextLat=pos.lat+w.north*h/111.195,nextLng=pos.lng+w.east*h/(111.195*Math.cos(pos.lat*Math.PI/180))
  if(!Number.isFinite(nextLat)||!Number.isFinite(nextLng)||nextLat< -11||nextLat>29||nextLng<92||nextLng>142)return {points,complete:false,distance}
  distance+=w.speed*h;at+=dt;pos={lat:nextLat,lng:nextLng};points.push({...pos,time:at,hours:(at-time)/3600000,speed:w.speed})
 }
 return {points,complete:true,distance}
}
