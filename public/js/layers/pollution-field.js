// Visual interpolation only, not a dispersion model or regulatory AQI.
const stops=[[0,[44,151,174]],[15,[104,185,160]],[25,[203,215,92]],[37.5,[240,173,54]],[75,[207,75,53]],[150,[129,62,131]],[300,[71,38,86]]]
export function concentrationColor(value){
 if(!Number.isFinite(value)||value<0)return null
 const high=stops.findIndex(s=>s[0]>=value)
 if(high===0)return stops[0][1]
 if(high<0)return stops.at(-1)[1]
 const [a,ca]=stops[high-1],[b,cb]=stops[high],t=(value-a)/(b-a)
 return ca.map((v,i)=>Math.round(v+(cb[i]-v)*t))
}

export function preparePmPoints(points) {
 const unique = [], ids = new Set(), locations = new Set()
 for (const p of points) {
  if (!Number.isFinite(p.pm25) || p.pm25 < 0 || !Number.isFinite(p.lat) || !Number.isFinite(p.lng)) continue
  const location = `${p.lat},${p.lng}`
  if ((p.id && ids.has(p.id)) || locations.has(location)) continue
  if (p.id) ids.add(p.id)
  locations.add(location)
  unique.push(p)
 }
 return unique
}

export function interpolatePreparedPm(lat,lng,points,{radiusKm=60,nearestKm=30,minPoints=3,includeSupport=false}={}){
 const near=[], cos=Math.cos(lat*Math.PI/180), radius2=radiusKm**2
 for(const p of points){
  const d2=((lat-p.lat)*111.2)**2+((lng-p.lng)*111.2*cos)**2
  if(d2<=radius2)near.push({d2,point:p})
 }
 near.sort((a,b)=>a.d2-b.d2)
 if(near.length<minPoints||near[0].d2>nearestKm**2)return null
 const exact=near[0].d2<.01
 const used=near.slice(0,4), baseline=used[0].point.pm25
 let sum=0,total=0
 for(let index=0;index<used.length;index++){
  const {d2,point}=used[index], weight=exact?Number(index===0):1/Math.max(.01,d2)
  sum+=(point.pm25-baseline)*weight
  total+=weight
  used[index].weight=weight
 }
 const value=baseline+sum/total
 const alpha=exact?1:Math.max(.12,Math.min(1,(nearestKm-Math.sqrt(near[0].d2))/(nearestKm*.3)))
 if(!includeSupport)return {value,alpha}
 const support=used.map(({point,d2,weight})=>({...point,distanceKm:Math.sqrt(d2),weight:weight/total}))
 return {value,alpha,support,nearestDistanceKm:support[0].distanceKm,supportCount:near.length}
}

export function interpolatePm(lat,lng,points,settings){
 return interpolatePreparedPm(lat,lng,preparePmPoints(points),settings)
}

export function createPollutionField(options={}){
 const Field=L.Layer.extend({
  initialize(){this.points=[];this.settings={pane:'overlayPane',radiusKm:60,nearestKm:30,minPoints:3,...options}},
  onAdd(map){this.map=map;this.canvas=L.DomUtil.create('canvas','pollution-field-canvas');this.canvas.style.cssText='position:absolute;pointer-events:none;opacity:.68';(map.getPane(this.settings.pane)??map.getPane('overlayPane')).appendChild(this.canvas);map.on('moveend zoomend resize',this.draw,this);this.draw()},
  onRemove(map){map.off('moveend zoomend resize',this.draw,this);this.canvas.remove();this.map=null},
  setData(points,settings={}){this.points=preparePmPoints(points??[]);Object.assign(this.settings,settings);if(this.map)this.draw();return this},
  draw(){const map=this.map;if(!map)return
   const size=map.getSize(),step=Math.max(8,Math.ceil(Math.sqrt(size.x*size.y/18000))),w=Math.ceil(size.x/step),h=Math.ceil(size.y/step)
   this.canvas.width=size.x;this.canvas.height=size.y;L.DomUtil.setPosition(this.canvas,map.containerPointToLayerPoint([0,0]))
   const small=document.createElement('canvas');small.width=w;small.height=h;const ctx=small.getContext('2d'),img=ctx.createImageData(w,h)
   const sampler=this.settings.sampler??((lat,lng)=>interpolatePreparedPm(lat,lng,this.points,this.settings))
   if(this.settings.sampler||this.points.length)for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const ll=map.containerPointToLatLng([(x+.5)*size.x/w,(y+.5)*size.y/h]),sample=sampler(ll.lat,ll.lng,false),i=(y*w+x)*4
    if(!sample){
     if(this.settings.showUnknown&&(x+y)%3===0)img.data.set([70,75,81,13],i)
     continue
    }
    const rgb=concentrationColor(sample.value)
    img.data[i]=rgb[0];img.data[i+1]=rgb[1];img.data[i+2]=rgb[2];img.data[i+3]=Math.round(220*sample.alpha)
   }
   ctx.putImageData(img,0,0);const out=this.canvas.getContext('2d');out.imageSmoothingEnabled=!this.settings.showUnknown;out.drawImage(small,0,0,size.x,size.y)
  },
 })
 return new Field()
}
