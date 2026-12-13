// Bounds are for map navigation. They do not determine country membership.
const pmLinks = {
  TH: ['PCD / Air4Thai', 'https://air4thai.pcd.go.th/'],
  SG: ['NEA / data.gov.sg', 'https://data.gov.sg/datasets/d_e1058d6974c877257e32048ab128ad83/view'],
  ID: ['BMKG PM2.5', 'https://www.bmkg.go.id/kualitas-udara/pm25'],
  MY: ['DOE / APIMS', 'https://eqms.doe.gov.my/apims/main/'],
  VN: ['CEM / VN Air', 'https://cem.gov.vn/'],
  PH: ['DENR / EMB', 'https://air.emb.gov.ph/ambient-air-quality-monitoring/'],
  KH: ['NCSD', 'https://ncsd.moe.gov.kh/dcc/data-portal'],
  LA: ['MONRE / NRERI', 'https://aqm-monre.gov.la/monre/Home?lang=en'],
  MM: ['Department of Meteorology and Hydrology', 'https://www.moezala.gov.mm/en'],
  BN: ['JASTRe', 'https://www.env.gov.bn/'],
  TL: ['DNMG · Avisu Públiku', 'https://dnmg.gov.tl/tet/weather/public-warnings/'],
}
export const ASMC = 'https://asmc.asean.org/asmc-gis-portal/'
export const ADINET = 'https://adinet.ahacentre.org/'
const mekong = ['Mekong River Commission', 'https://ffw.mrcmekong.org/reportflood.php']

const records = [
  ['TH','THA','Thailand','ไทย','ประเทศไทย','Asia/Bangkok',[[5.5,97],[21,106]],['FloodDash Thailand','https://flood.nonarkara.org/']],
  ['SG','SGP','Singapore','สิงคโปร์','Singapore','Asia/Singapore',[[1.15,103.55],[1.5,104.1]],null],
  ['ID','IDN','Indonesia','อินโดนีเซีย','Indonesia',null,[[-11,95],[6,142]],['BMKG','https://iklim.bmkg.go.id/id/kualitas-udara-indonesia/']],
  ['MY','MYS','Malaysia','มาเลเซีย','Malaysia','Asia/Kuala_Lumpur',[[0.7,99],[7.7,120]],['METMalaysia','https://www.met.gov.my/en/']],
  ['VN','VNM','Vietnam','เวียดนาม','Việt Nam','Asia/Ho_Chi_Minh',[[8,102],[24,110]],mekong],
  ['PH','PHL','Philippines','ฟิลิปปินส์','Pilipinas','Asia/Manila',[[4.2,116],[22,128]],['PAGASA flood bulletins','https://bagong.pagasa.dost.gov.ph/index.php/flood']],
  ['KH','KHM','Cambodia','กัมพูชา','កម្ពុជា','Asia/Phnom_Penh',[[9.7,102],[15,108]],mekong],
  ['LA','LAO','Laos','ลาว','ລາວ','Asia/Vientiane',[[13.7,100],[23,108]],mekong],
  ['MM','MMR','Myanmar','เมียนมา','မြန်မာ','Asia/Yangon',[[9,92],[29,102]],null],
  ['BN','BRN','Brunei Darussalam','บรูไน','Brunei Darussalam','Asia/Brunei',[[4,114],[5.2,115.5]],null],
  ['TL','TLS','Timor-Leste','ติมอร์-เลสเต','Timor-Leste','Asia/Dili',[[-10,123.8],[-8,128]],['DNMG forecasts','https://dnmg.gov.tl/en/weather/official-forecasts/']],
]

export const REGION_COUNTRIES = Object.fromEntries(records.map(([code,iso3,en,th,native,zone,bounds,extra]) => {
  const [agency,url] = pmLinks[code]
  return [code,{ code,iso3,en,th,native,zone,bounds,agency,url,extra,hasObservations: code==='TH'||code==='SG' }]
}))

// Reviewed public place anchors, never monitor coordinates unless the report supplies them.
const sites = [
  ['bangkok','TH','Bangkok','กรุงเทพฯ','กรุงเทพมหานคร',13.732,100.53,null,null,'Krung Thep'],
  ['chiang-rai','TH','Chiang Rai','เชียงราย','เชียงราย',19.91,99.84],
  ['mae-sai','TH','Mae Sai','แม่สาย','แม่สาย',20.438,99.880,null,'TH:73t'],
  ['mae-sot','TH','Mae Sot','แม่สอด','แม่สอด',16.711,98.572,null,'TH:76t'],
  ['mae-hong-son','TH','Mae Hong Son','แม่ฮ่องสอน','แม่ฮ่องสอน',19.302,97.969],
  ['singapore','SG','Singapore','สิงคโปร์','Singapura',1.352,103.820,null,null,'新加坡 Singapore சிங்கப்பூர்'],
  ['pekanbaru','ID','Pekanbaru','เปกันบารู','Pekanbaru',0.5071,101.4478,'Asia/Jakarta'],
  ['palembang','ID','Palembang','ปาเล็มบัง','Palembang',-2.9761,104.7754,'Asia/Jakarta'],
  ['pontianak','ID','Pontianak','ปนเตียนัก','Pontianak',-0.0263,109.3425,'Asia/Pontianak'],
  ['jakarta','ID','Jakarta','จาการ์ตา','Jakarta',-6.1754,106.8272,'Asia/Jakarta'],
  ['makassar','ID','Makassar','มากัสซาร์','Makassar',-5.1477,119.4327,'Asia/Makassar'],
  ['jayapura','ID','Jayapura','จายาปูรา','Jayapura',-2.5337,140.7181,'Asia/Jayapura'],
  ['kuala-lumpur','MY','Kuala Lumpur','กัวลาลัมเปอร์','Kuala Lumpur',3.139,101.687],
  ['johor-bahru','MY','Johor Bahru','ยะโฮร์บาห์รู','Johor Bahru',1.4927,103.7414],
  ['kuching','MY','Kuching','กูจิง','Kuching',1.5533,110.3592,'Asia/Kuching'],
  ['kota-kinabalu','MY','Kota Kinabalu','โกตากีนาบาลู','Kota Kinabalu',5.9804,116.0735,'Asia/Kuching'],
  ['hanoi','VN','Hanoi','ฮานอย','Hà Nội',21.0285,105.8542,null,null,'Ha Noi'],
  ['da-nang','VN','Da Nang','ดานัง','Đà Nẵng',16.0544,108.2022],
  ['ho-chi-minh-city','VN','Ho Chi Minh City','โฮจิมินห์ซิตี','Thành phố Hồ Chí Minh',10.7769,106.7009,null,null,'Saigon Sài Gòn'],
  ['manila','PH','Manila','มะนิลา','Maynila',14.5995,120.9842],
  ['cebu','PH','Cebu','เซบู','Sugbo',10.3157,123.8854],
  ['davao','PH','Davao','ดาเบา','Dabaw',7.1907,125.4553],
  ['phnom-penh','KH','Phnom Penh','พนมเปญ','ភ្នំពេញ',11.5564,104.9282],
  ['siem-reap','KH','Siem Reap','เสียมราฐ','សៀមរាប',13.3633,103.8564],
  ['vientiane','LA','Vientiane','เวียงจันทน์','ວຽງຈັນ',17.9757,102.6331,null,null,'Viangchan'],
  ['pakse','LA','Pakse','ปากเซ','ປາກເຊ',15.1202,105.7989,null,null,'Pakxe'],
  ['tachileik','MM','Tachileik','ท่าขี้เหล็ก','တာချီလိတ်',20.453,99.881,null,null,'Tachilek'],
  ['yangon','MM','Yangon','ย่างกุ้ง','ရန်ကုန်',16.8409,96.1735,null,null,'Rangoon'],
  ['mandalay','MM','Mandalay','มัณฑะเลย์','မန္တလေး',21.9588,96.0891],
  ['bandar-seri-begawan','BN','Bandar Seri Begawan','บันดาร์เสรีเบกาวัน','بندر سري بڬاوان',4.9031,114.9398],
  ['kuala-belait','BN','Kuala Belait','กัวลาเบอไลต์','کوالا بلايت',4.5833,114.1833],
  ['dili','TL','Dili','ดิลี','Díli',-8.5569,125.5603],
  ['baucau','TL','Baucau','เบาเกา','Baukau',-8.4706,126.4574],
]
export const SINGAPORE_AREAS = {
  north: ['North','เหนือ',1.42,103.82], south: ['South','ใต้',1.29,103.82],
  east: ['East','ตะวันออก',1.35,103.94], west: ['West','ตะวันตก',1.36,103.71],
  central: ['Central','ตอนกลาง',1.37,103.83],
}
export const REGION_PLACES = Object.fromEntries([
  ...sites.map(([id,country,en,th,native,lat,lng,zone,monitorId,aliases]) => [id, {
    id,country,label:{en,th},native,aliases,lat,lng,zone:zone??REGION_COUNTRIES[country].zone,monitorId,
  }]),
  ...Object.entries(SINGAPORE_AREAS).map(([areaId,[en,th,lat,lng]]) => ['sg-'+areaId,{
    id:'sg-'+areaId,country:'SG',areaId,lat,lng,zone:'Asia/Singapore',
    label:{en:`Singapore · ${en} area`,th:`สิงคโปร์ · พื้นที่${th}`},native:en,
  }]),
])

export const REGION_ZONES = Object.fromEntries([
  ['UTC','UTC'], ['Asia/Bangkok','ICT'], ['Asia/Yangon','MMT'], ['Asia/Singapore','SGT'],
  ['Asia/Jakarta','WIB'], ['Asia/Pontianak','WIB'], ['Asia/Makassar','WITA'], ['Asia/Jayapura','WIT'],
  ['Asia/Kuala_Lumpur','MYT'], ['Asia/Kuching','MYT'], ['Asia/Manila','PHT'], ['Asia/Ho_Chi_Minh','ICT'],
  ['Asia/Phnom_Penh','ICT'], ['Asia/Vientiane','ICT'], ['Asia/Brunei','BNT'], ['Asia/Dili','TLT'],
])
export const regionCountry = code => Object.hasOwn(REGION_COUNTRIES,code) ? REGION_COUNTRIES[code] : null
export const regionPlace = id => Object.hasOwn(REGION_PLACES,id) ? REGION_PLACES[id] : null
export const regionZone = zone => Object.hasOwn(REGION_ZONES,zone) ? zone : 'UTC'

const offsetFormatters = new Map()
export function zoneLabel(zone,time=Date.now(),withOffset=true) {
  zone=regionZone(zone)
  if (!withOffset || zone==='UTC') return REGION_ZONES[zone]
  if (!offsetFormatters.has(zone)) offsetFormatters.set(zone,new Intl.DateTimeFormat('en-GB',{timeZone:zone,timeZoneName:'longOffset'}))
  const offset = offsetFormatters.get(zone).formatToParts(Number.isFinite(time)?time:Date.now()).find(p=>p.type==='timeZoneName')?.value
  return `${REGION_ZONES[zone]} (${offset?.replace('GMT','UTC')??'UTC'})`
}

function normalized(value) {
  return String(value??'').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d').trim()
}
export function searchRegionalPlaces(query,country=null) {
  const terms=normalized(query).split(/\s+/).filter(Boolean)
  return Object.values(REGION_PLACES).filter(place=>{
    if(country&&place.country!==country)return false
    const entry=regionCountry(place.country)
    const search=normalized([place.id,place.native,place.label.en,place.label.th,place.aliases,entry.code,entry.en,entry.th,entry.native].join(' '))
    return terms.every(term=>search.includes(term))
  })
}

export function regionalRoute(params) {
  const direct=regionPlace(params.get('place'))
  const province=/^\d{2}$/.test(params.get('province')??'')?params.get('province'):null
  return { place:direct,province,country:direct?.country??(province?'TH':regionCountry(params.get('country'))?.code??null),
    comparison:regionPlace(params.get('compare')),text:params.get('view')==='text',classic:params.get('haze')==='0' }
}
