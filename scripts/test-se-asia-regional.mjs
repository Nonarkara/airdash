import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { REGION_COUNTRIES, REGION_PLACES, REGION_ZONES, searchRegionalPlaces, regionalRoute, zoneLabel } from '../public/js/regional-places.js'
import { countryCoverage, countryFlood, fireNear, sourceLinks } from '../public/js/regional-directory.js'
import { buildHazeBrief } from '../public/js/hazeBrief.js'
import { renderHazeBrief, renderHazeTimeline } from '../public/js/hazeBriefView.js'
import { COUNTRIES } from '../server/region.js'

const now=Date.parse('2026-12-12T17:17:00Z')
const hour=3_600_000
const iso=t=>new Date(t).toISOString()
const tr=(_,en)=>en
const countries=Object.values(REGION_COUNTRIES)
const places=Object.values(REGION_PLACES)
assert.equal(countries.length,11)
assert.deepEqual(COUNTRIES.map(c=>[c.code,c.iso3,c.url]),countries.map(c=>[c.code,c.iso3,c.url]))
assert.deepEqual(new Set(places.map(p=>p.country)),new Set(countries.map(p=>p.code)))
assert.equal(new Set(places.map(p=>p.id)).size,38)
for(const country of countries){
  assert.match(sourceLinks(country,tr),new RegExp(country.agency.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')))
  assert.equal(countryCoverage(country,{},now).state,country.hasObservations?'unavailable':'unconnected')
}
for(const place of places){
  assert.ok(place.native&&Object.hasOwn(REGION_ZONES,place.zone))
  const brief=buildHazeBrief({overview:{}},{...place,regional:true},now)
  assert.equal(brief.selection.zone,place.zone)
  assert.equal(brief.current.reported,null)
  assert.deepEqual(brief.blocks.filter(b=>b.pm||b.wind||b.rain),[])
  assert.match(renderHazeBrief(brief),/No current local report/)
}
assert.equal(regionalRoute(new URLSearchParams()).place,null)
assert.equal(regionalRoute(new URLSearchParams('country=constructor&place=__proto__&province=%3Cscript%3E')).country,null)
assert.equal(regionalRoute(new URLSearchParams('place=dili&country=TH')).country,'TL')
assert.ok(searchRegionalPlaces('Ha Noi').some(p=>p.id==='hanoi'))
assert.ok(searchRegionalPlaces('Saigon').some(p=>p.id==='ho-chi-minh-city'))
assert.ok(searchRegionalPlaces('ວຽງຈັນ').some(p=>p.id==='vientiane'))
assert.ok(searchRegionalPlaces('ភ្នំពេញ').some(p=>p.id==='phnom-penh'))
assert.equal(searchRegionalPlaces('', 'SG').length,6)
assert.match(zoneLabel('Asia/Yangon',now),/UTC\+06:30/)
assert.equal(zoneLabel('Asia/Jakarta',now),'WIB (UTC+07:00)')
assert.equal(zoneLabel('Asia/Makassar',now),'WITA (UTC+08:00)')
assert.equal(zoneLabel('Asia/Jayapura',now),'WIT (UTC+09:00)')
assert.equal(zoneLabel('Asia/Kuching',now),'MYT (UTC+08:00)')

const observations=['north','south','east','west','central'].map((name,i)=>({
  id:'SG:'+name,name,country:'SG',lat:1.35,lng:103.82,source:'NEA',source_type:'government regional reading',
  pm25:i?45:0,averaging_hours:1,observed_at:iso(now-hour),
}))
const overview={observations}
for(const row of observations){
  const place=REGION_PLACES['sg-'+row.name]
  const brief=buildHazeBrief({overview},{...place,regional:true,monitorId:row.id},now)
  assert.equal(brief.current.reported.value,row.pm25)
  assert.equal(brief.current.reported.distanceKm,null)
  assert.equal(brief.current.reported.coordinates,null)
  assert.equal(brief.current.action,null)
  const markup=renderHazeBrief(brief)
  assert.match(markup,/1-hour mean/)
  assert.doesNotMatch(markup,/km away|37\.5|Reduce exposure now/)
}
assert.equal(buildHazeBrief({overview},{...REGION_PLACES.singapore,regional:true},now).current.reported,null)
assert.equal(buildHazeBrief({overview},{lat:1.35,lng:103.82,manualCountry:'SG',regional:true},now).selection.zone,'UTC')
assert.equal(buildHazeBrief({overview},{...REGION_PLACES['johor-bahru'],monitorId:'SG:north',regional:true},now).current.reported,null)
const comparison=buildHazeBrief({overview},{...REGION_PLACES.pekanbaru,regional:true,
  scenarioOrigin:{...REGION_PLACES['sg-north'],monitorId:'SG:north'}},now)
const pair=renderHazeTimeline(comparison,{textMode:true})
assert.match(pair,/Pekanbaru[\s\S]+WIB \(UTC\+07:00\)/)
assert.match(pair,/Singapore · North area[\s\S]+0 µg\/m³[\s\S]+SGT \(UTC\+08:00\)/)
assert.doesNotMatch(pair,/haze-chart|PM2\.5 screening line/)
const sg=REGION_COUNTRIES.SG
assert.deepEqual(countryCoverage(sg,{observations:[...observations,observations[0],
  {...observations[0],id:'future',observed_at:iso(now+6*60_000)}]},now).fresh,5)
assert.equal(countryCoverage(sg,overview,now+30*60_000).state,'current')
assert.equal(countryCoverage(sg,overview,now+30*60_000+1).state,'stale')
assert.equal(countryCoverage(sg,null,now,'error').state,'unavailable')

const event={id:'one',period_end:iso(now),countries:['IDN','MYS']}
const flood={available:true,checked_at:iso(now-6*hour),complete:false,rejected:1,events:[event,event,
  {...event,id:'older',period_end:iso(now-14*24*hour-1)}]}
assert.deepEqual(countryFlood(flood,REGION_COUNTRIES.MY,now),{state:'partial',events:[event]})
assert.equal(countryFlood(flood,REGION_COUNTRIES.ID,now).events.length,1)
assert.equal(countryFlood(flood,sg,now).events.length,0)
assert.equal(countryFlood(flood,sg,now+1).state,'unavailable')
const site=REGION_PLACES.pekanbaru
const fires={available:true,checked_at:iso(now-12*hour),evaluated_at:iso(now),latest_acquisition_at:iso(now-12*hour),
  feeds_current:1,feeds_expected:3,bounds:[-11,92,29,142],cells:[{...site,detections:1,last_observed_at:iso(now-hour)}]}
assert.equal(fireNear(fires,site,now).state,'partial')
assert.equal(fireNear(fires,site,now).nearest.distance,0)
assert.equal(fireNear(fires,site,now+1).state,'unavailable')
assert.equal(fireNear(fires,{lat:1,lng:144},now).state,'outside')
const sum = ['public/js/regional-places.js','public/js/regional-directory.js']
  .reduce((n,path)=>n+gzipSync(readFileSync(path)).length,0)
assert.ok(sum < 15_000)
console.log(`PASS all ${countries.length} countries, ${places.length} places, zone and alias search, Singapore area separation, source freshness, disaster clocks and text rendering (${sum} bytes gzip)`)
