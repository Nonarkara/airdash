import { windArrowSvg, windArrowSize, windBasisLabel, windEncodingText, windRowText, windView, WIND_ARROW } from './wind.js?v=2.4.145'
import { CHANGE_COLOR, HORIZONS, changeCaption, horizonLabel, outlookByProvince, stateLabel } from './horizon.js?v=2.4.145'
import { escapeHtml } from './fmt.js?v=2.4.145'
import { moveMap } from './mapView.js?v=2.4.145'
import { readPreference, writePreference } from './preferences.js?v=2.4.145'
// Leaflet map: Carto basemap + JAXA/NASA satellite overlays + ground data.
// Z-order (bottom→top): basemap · satellite · radar · vectors · station data.
import { on, emit, store } from './state.js?v=2.4.145'
import { tr, LEVEL_NAME, BAND, bandColor } from './i18n.js?v=2.4.145'
import { createOsmBuildingsLayer } from './layers/osm-buildings.js?v=2.4.145'
import { createProvinceBoundariesLayer } from './layers/province-boundaries.js?v=2.4.145'
import { createSatelliteLayers, ensureMapPanes, LAYER_GROUPS, allLayerToggles, createBurnScarLayer } from './layers/satellite.js?v=2.4.145'
import { createBasemaps, BASEMAP_META } from './layers/basemaps.js?v=2.4.145'
import { createPm25HeatmapLayer } from './layers/pm25-heatmap.js?v=2.4.145'
import { createNewsFireLayer } from './layers/news-fire.js?v=2.4.145'
import { createDroughtLayer } from './layers/drought.js?v=2.4.145'
import { createCctvLayer } from './layers/cctv.js?v=2.4.145'
import { createAeronetLayer } from './layers/aeronet.js?v=2.4.145'
import { createCitizenLayer } from './layers/citizen.js?v=2.4.145'
import { createVisibilityLayer } from './layers/visibility.js?v=2.4.145'
import { openWindow } from './witness.js?v=2.4.145'
import { paintRisk, paintAir, paintRain, pm25Color } from './paint.js?v=2.4.145'

const windToggle = {id:'hazeWind',th:'ทิศลมรายจังหวัด + จุดไฟเหนือลม',en:'Province wind field + upwind fire counts',on:true,
  note_th:'ลูกศรชี้ทิศที่ลมพัดไป ทิศหลักรายวัน ไม่ใช่ลม ณ เวลานี้',note_en:'Arrows point where the wind blows. Daily dominant forecast, not current wind.',
  what_th:'ตัวเลขคือจำนวนจุดไฟในแนวเหนือลมของจังหวัด ไม่ใช่ตำแหน่งไฟหรือเวลาถึง',what_en:'Counts are detections upwind of the province, not fire positions or smoke arrival times.'}
LAYER_GROUPS.unshift({id:'preparation',th:'เตรียมรับหมอกควัน',en:'HAZE PREPARATION',layers:[windToggle,{id:'hazeRain',th:'วงกลมฝนพยากรณ์วันนี้ · ใหญ่ = ปริมาณมาก',en:'Today’s model rain · larger = more mm',on:false},{id:'fireCells',th:'จุดความร้อน VIIRS 48 ชม. (รวมกริด)',en:'VIIRS detections 48h (grid cells)',on:false}]})

// ── The wind field ─────────────────────────────────────────────────────────
// The province-wide picture of which way the air is moving.
//
// It is painted from the RISK payload, not from the smoke engine. The bearing
// exists for all 77 provinces whether or not anything is burning upwind, and
// the old wiring took its arrows from the smoke payload — which the snapshot
// only fills for provinces with something upwind. The wind layer was
// therefore empty on exactly the days the wind matters most: a still, dusty,
// no-fire day. Arrows and score now come from the same payload, so the layer
// and the verdict cannot disagree about the same province.
let windFires = new Map()   // province_code → upwind fire detections
function paintWindField(risk) {
  if (!layers.hazeWind) return
  layers.hazeWind.clearLayers()
  for (const p of risk?.provinces ?? []) {
    const w = windView(p)
    if (!w || !Number.isFinite(p.lat) || !Number.isFinite(p.lng)) continue
    const name = store.lang === 'th' ? p.province_th : p.province_en
    const fires = windFires.get(String(p.province_code))
    const size = windArrowSize(w.speedKmh)
    L.marker([p.lat, p.lng], { pane: 'windfield', icon: L.divIcon({
      className: 'haze-wind-icon' + (size.known ? '' : ' no-strength'),
      iconSize: [size.size, size.size], iconAnchor: [size.size / 2, size.size / 2],
      html: windArrowSvg(w.towards, { size: size.size }),
    })}).bindTooltip(escapeHtml(
      `${name} · ${windRowText(p, { degrees: true })} · ${windBasisLabel(w.basis)}` +
      (fires != null ? ` · ${fires} ${tr('จุดไฟเหนือลม', 'upwind detections')}` : '') +
      (w.updatedAt ? ` · ${w.updatedAt}` : '') +
      (size.known ? '' : ` · ${tr('ไม่มีค่าความเร็วลม', 'no wind speed reading')}`)
    )).addTo(layers.hazeWind)
  }
}
const TH_BOUNDS = L.latLngBounds([4.8, 96.5], [21.2, 106.5])
let map
const layers = {}
let satLayers = null
let osmBuildingsApi = null
let newsFireApi = null
let droughtApi = null
let cctvApi = null
let citizenApi = null
let visibilityApi = null
let aeronetApi = null
let basemaps = null
const BASEMAP_KEY = 'ad_basemap'
let currentBasemap = (() => {
  const saved = readPreference(BASEMAP_KEY)
  return BASEMAP_META.some((b) => b.id === saved) ? saved : 'street'
})()

export function initMap() {
  map = L.map('map', {
    zoomControl: true, attributionControl: true,
    maxBounds: TH_BOUNDS.pad(0.6), minZoom: 5, maxZoom: 17,
    preferCanvas: true,
  }).fitBounds(TH_BOUNDS)
  map.attributionControl.setPrefix(false)
  const regional = L.control({position:'topright'})
  regional.onAdd = () => {
    const box = L.DomUtil.create('div','leaflet-bar')
    const link = L.DomUtil.create('a','',box)
    link.href='/region';link.style.cssText='width:auto;min-height:44px;padding:0 12px;display:flex;align-items:center;color:#112f3b;background:#fff;font-size:13px;font-weight:700'
    link.textContent='🌏 '+tr('เอเชียตะวันออกเฉียงใต้','Southeast Asia')
    link.setAttribute('aria-label',tr('เปิดภาพรวมเอเชียตะวันออกเฉียงใต้','Open Southeast Asia overview'))
    on('lang',()=>{link.textContent='🌏 '+tr('เอเชียตะวันออกเฉียงใต้','Southeast Asia')})
    L.DomEvent.disableClickPropagation(box)
    return box
  }
  regional.addTo(map)
  ensureMapPanes(map)

  basemaps = createBasemaps()
  basemaps[currentBasemap].addTo(map)

  satLayers = createSatelliteLayers(map, 'satellite')
  // WIRE EVERY SATELLITE TOGGLE IN ONE PASS — and the reason is a bug this
  // replaced. These were eleven hand-written lines (`layers.omiAod =
  // satLayers.omiAod`, …) and eight of the nineteen layers the factory
  // builds were never written down, so their toggles appeared in the menu,
  // took a click, and did absolutely nothing: toggleLayer() resolves
  // `layers[t.id]` and returns early when it is undefined. Eight dead
  // controls, including the TROPOMI NO₂ layer added the day before, all
  // reported as "some layers don't appear".
  //
  // A missing line is invisible in review and impossible to notice in use, so
  // the wiring is now derived from the same LAYER_GROUPS list the menu is
  // rendered from. A satellite layer can no longer be built and forgotten:
  // if it is in the factory and in the menu, it is on the map.
  for (const t of allLayerToggles()) {
    if (t.kind !== 'sat') continue
    if (satLayers[t.id]) layers[t.id] = satLayers[t.id]
  }

  // Burn scars sit in the satellite pane: a ground-truth basemap overlay,
  // under the station markers and risk shading that must stay readable.
  layers.burnscar = createBurnScarLayer('satellite')

  layers.risk = L.layerGroup([], { pane: 'data' })
  layers.air = L.layerGroup([], { pane: 'data' })
  layers.rain = L.layerGroup([], { pane: 'data' })
  layers.heatmap = createPm25HeatmapLayer()
  layers.hazeWind = L.layerGroup()
  layers.fireCells = L.layerGroup()
  layers.hazeRain = L.layerGroup()
  window.addEventListener('airdash:haze-wind', e => {windFires=new Map(e.detail.fires??[]);paintWindField(store.snapshot?.risk);layers.fireCells.clearLayers();layers.hazeRain.clearLayers();
    for (const r of e.detail.rain) {
      L.circleMarker([r.lat,r.lng],{pane:'data',radius:4+Math.min(40,Math.max(0,r.mm))/4,color:'#257caa',weight:1,fillColor:'#257caa',fillOpacity:0.25+Math.min(100,Math.max(0,r.prob))/200}).bindTooltip(escapeHtml(`${r.name} · ${tr('พยากรณ์ฝนวันนี้','Today’s model rain')} ${r.mm} mm / ${r.prob}% · ${tr('ไม่ใช่ฝนตรวจวัด','not observed rain')}`)).addTo(layers.hazeRain)
    }
    for (const c of e.detail.fireCells) {
      if (!Number.isFinite(c.lat)||!Number.isFinite(c.lng)) continue
      L.circleMarker([c.lat,c.lng],{pane:'data',radius:5,color:'#a32f20',weight:1,fillOpacity:0.8}).bindTooltip(escapeHtml(`${c.detections} VIIRS detections / 48h · 0.25° cell centroid, not burned area`)).addTo(layers.fireCells)
    }})
  window.addEventListener('airdash:haze-view', e => {
    const view=e.detail.view
    for (const t of allLayerToggles()) {
      const wanted = ['air','boundaries'].includes(t.id) || (view==='pollution' && t.id==='heatmap') || (view==='transport' && ['hazeWind','fireCells'].includes(t.id)) || (view==='rain' && ['radar','hazeRain'].includes(t.id))
      if (Boolean(t.on)!==wanted && layers[t.id]) toggleLayer(t)
    }
    if (Number.isFinite(e.detail.lat)&&Number.isFinite(e.detail.lng)) moveMap(map,[e.detail.lat,e.detail.lng],7)
    addLayerControl();addLegend()
  })
  newsFireApi = createNewsFireLayer()
  layers.newsfire = newsFireApi.group
  // Isolated in its own try/catch: drought is one optional overlay among
  // many, and initMap() itself is a single point of failure for the
  // entire dashboard (see the 2026-09-15/16 outage note in main.js) — a
  // problem in this one layer must not cost the user the map, the risk
  // shading, or every other layer initialized above and below this line.
  try {
    droughtApi = createDroughtLayer()
    layers.drought = droughtApi.group
  } catch (e) {
    console.error('drought layer init failed — continuing without it:', e)
  }
  try {
    cctvApi = createCctvLayer(map)
    layers.cctv = cctvApi.group
  } catch (e) {
    console.error('cctv layer init failed — continuing without it:', e)
  }
  window.addEventListener('airdash:locate-camera', (e) => {
    const { id, source } = e.detail ?? {}
    if (!id) return
    const t = allLayerToggles().find((x) => x.id === 'cctv')
    if (t && !t.on) { toggleLayer(t); addLayerControl() }
    cctvApi?.refresh().then(() => cctvApi?.locate(id, source))
  })
  try {
    aeronetApi = createAeronetLayer()
    layers.aeronet = aeronetApi.group
  } catch (e) {
    console.error('aeronet layer init failed — continuing without it:', e)
  }
  try {
    visibilityApi = createVisibilityLayer()
    layers.visibility = visibilityApi.group
  } catch (e) {
    console.error('visibility layer init failed — continuing without it:', e)
  }
  try {
    citizenApi = createCitizenLayer(map)
    layers.citizen = citizenApi.group
  } catch (e) {
    console.error('citizen layer init failed — continuing without it:', e)
  }
  osmBuildingsApi = createOsmBuildingsLayer({ getMap: () => map, getRisk: () => store.snapshot?.risk })
  layers.osmbuild = osmBuildingsApi.group
  const boundariesApi = createProvinceBoundariesLayer()
  layers.boundaries = boundariesApi.group
  initRadar()

  for (const t of allLayerToggles()) {
    if (t.on && layers[t.id]) {
      layers[t.id].addTo(map)
      if (t.id === 'osmbuild') osmBuildingsApi.onAdd()
    }
  }

  addLayerControl()
  addLegend()
  addHorizonControl()
  // Expose for testing/devtools — never used by app code.
  window.__airdash = { map, layers, osmBuildingsApi }

  on('snapshot', renderAll)
  on('evidence-age', renderAll)
  on('lang', () => { addLegend(); addLayerControl(); addHorizonControl(); renderAll(store.snapshot) })
  // Drought risk is a separate (weekly) feed, not part of the snapshot
  // pipeline — fetch it once at boot and on every snapshot tick so a
  // long-running tab picks up next week's polygons without a manual
  // reload. refresh() is async; an un-caught rejection here is an
  // unhandled-promise-rejection with nothing downstream to catch it —
  // .catch() makes a fetch/parse failure a logged non-event instead.
  droughtApi?.refresh().catch((e) => console.error('drought refresh failed:', e))
  on('snapshot', () => droughtApi?.refresh().catch((e) => console.error('drought refresh failed:', e)))
  return map
}

// ── Overlays ────────────────────────────────────────────────────────────────
function renderAll(snap) {
  if (!snap) return
  paintRisk(layers, snap.risk)
  renderAir(snap.air)
  paintRain(layers, snap.rain)
  layers.heatmap?.setData(snap.air)
  newsFireApi?.setData(snap.news, snap.risk?.provinces)
  paintWindField(snap.risk)
  refreshZoneCounts()
}

let airStations = null
let zoomHookInstalled = false

// AQ stations re-render on the zoom-detail boundary: at close zoom the worst
// stations (Thai AQI level ≥4) swap from dots to numeric PM2.5 badges.
function renderAir(stations) {
  if (stations) airStations = stations
  if (!zoomHookInstalled) {
    zoomHookInstalled = true
    let wasDetailed = map.getZoom() >= 8
    map.on('zoomend', () => {
      const detailed = map.getZoom() >= 8
      if (detailed !== wasDetailed) { wasDetailed = detailed; renderAir(null) }
    })
  }
  paintAir(layers, airStations, { getZoom: () => map.getZoom() })
}

// ── RainViewer radar with animation — rain = washout relief ────────────────
const radar = { frames: [], idx: 0, playing: true, timer: null, layer: null }

function initRadar() {
  radar.layer = L.tileLayer('', { opacity: 0.55, pane: 'radar', maxNativeZoom: 7 })
  layers.radar = radar.layer
  refreshRadarFrames()
  setInterval(refreshRadarFrames, 5 * 60_000)
}

async function refreshRadarFrames() {
  try {
    const res = await fetch('https://api.rainviewer.com/public/weather-maps.json')
    const j = await res.json()
    radar.frames = [...(j.radar?.past ?? []).slice(-7).map(f=>({...f,kind:'observed'})), ...(j.radar?.nowcast ?? []).map(f=>({...f,kind:'nowcast'}))]
      .map((f) => ({ time: f.time, kind:f.kind, url: `${j.host}${f.path}/256/{z}/{x}/{y}/2/1_1.png` }))
    if (radar.frames.length && !radar.timer) startRadarLoop()
  } catch { /* radar is optional */ }
}

function startRadarLoop() {
  clearInterval(radar.timer)
  radar.timer = setInterval(() => {
    if (!radar.playing || document.hidden || !map.hasLayer(radar.layer) || radar.frames.length === 0) return
    radar.idx = (radar.idx + 1) % radar.frames.length
    radar.layer.setUrl(radar.frames[radar.idx].url)
    updateRadarClock()
  }, 900)
}

function updateRadarClock() {
  const elClock = document.getElementById('radar-time')
  const f = radar.frames[radar.idx]
  if (elClock && f) {
    elClock.textContent = (f.kind==='nowcast' ? tr('คาดระยะสั้น ', 'nowcast ') : tr('ตรวจพบ ', 'observed ')) + new Date(f.time * 1000).toLocaleString('en-GB',
      { day:'2-digit', month:'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' })
  }
}

// ── The horizon: when will the air get worse? ─────────────────────────────
//
// The zone answers "where is the air bad". The wind answers "which way is
// it moving". Neither answered "and tomorrow?" — even though the server
// already cooks an hourly, station-adjusted model outlook for every province.
//
// The horizon picks WHICH question the areas answer. At "now" they carry the
// band's LEVEL; at "+24 h" they carry the model's expected CHANGE. The two
// are never on screen together, and the legend says which meaning is live.
//
// The outlook is fetched the first time a reader asks for a future hour —
// the default page pays nothing for a horizon nobody used.
let horizonCtl
let horizonBusy = false
let horizonNote = ''

async function setHorizon(hours) {
  if (hours === (store.horizon ?? 0)) return
  if (hours > 0 && !store.outlook) {
    if (horizonBusy) return
    horizonBusy = true
    horizonCtl?.paint?.()
    try {
      // Bounded: a hung request must not leave the control stuck on
      // "loading" forever. The reader gets the present instead, and a note.
      const res = await fetch('/api/outlook', { signal: AbortSignal.timeout(15000) })
      store.outlook = await res.json()
    } catch {
      store.outlook = null
    }
    horizonBusy = false
  }
  if (hours > 0 && !store.outlook?.available) {
    // No model, no future field invented. Say so and stay on the present.
    horizonNote = tr('แบบจำลองไม่พร้อม — ไม่สร้างภาพอนาคตขึ้นเอง', 'model unavailable — no future field invented')
    horizonCtl?.paint?.()
    return
  }
  horizonNote = ''
  store.horizon = hours
  emit('horizon', hours)
  addLegend()
  refreshZoneCounts()
  horizonCtl?.paint?.()
}

function addHorizonControl() {
  horizonCtl?.remove()
  // BOTTOM-left, beside the legend button: on a phone the map's top-left
  // corner holds the north-west provinces, and the control was sitting on
  // top of them. The bottom-left corner is open sea on both viewports, and
  // it puts the mode next to the key that explains it.
  horizonCtl = L.control({ position: 'bottomleft' })
  horizonCtl.onAdd = () => {
    const div = L.DomUtil.create('div', 'mapctl horizon-ctl')
    L.DomEvent.disableClickPropagation(div)
    const head = L.DomUtil.create('div', 'mapctl-group', div)
    head.textContent = tr('โซน: ตอนนี้ / อนาคต', 'ZONE: NOW / FUTURE')
    const body = L.DomUtil.create('div', 'mapctl-body', div)
    for (const h of HORIZONS) {
      const row = L.DomUtil.create('button', 'row', body)
      row.type = 'button'
      row.dataset.horizon = String(h)
      row.innerHTML = `<span class="sw"></span><span class="lbl">${escapeHtml(horizonLabel(h))}</span>`
      row.onclick = () => setHorizon(h)
    }
    const note = L.DomUtil.create('div', 'mapctl-note', div)
    note.textContent = horizonNote
    const paint = () => {
      for (const row of body.querySelectorAll('.row')) {
        const h = Number(row.dataset.horizon)
        row.classList.toggle('on', h === (store.horizon ?? 0))
        // The swatch shows what the areas will carry: the band colours at
        // "now", the diverging change palette in a forecast horizon.
        const sw = row.querySelector('.sw')
        sw.style.background = h === 0
          ? 'linear-gradient(90deg,#00933C,#B58800,#E86A10,#A51931)'
          : `linear-gradient(90deg,${CHANGE_COLOR.worse},${CHANGE_COLOR.steady},${CHANGE_COLOR.better})`
        row.disabled = horizonBusy
      }
      note.textContent = horizonBusy
        ? tr('กำลังโหลดแบบจำลอง…', 'loading the model…')
        : horizonNote
      note.hidden = !note.textContent
    }
    paint()
    horizonCtl.paint = paint
    return div
  }
  horizonCtl.addTo(map)
}

// ── Layer control (grouped toggles) ─────────────────────────────────────────
let layerCtl, legendCtl, radarCtl

function toggleLayer(t) {
  t.on = !t.on
  const layer = layers[t.id]
  if (!layer) return
  if (t.on) {
    layer.addTo(map)
    if (t.id === 'osmbuild') osmBuildingsApi.onAdd()
    if (t.id === 'cctv') cctvApi?.onAdd()
    if (t.id === 'citizen') citizenApi?.start()
  } else {
    layer.remove()
    if (t.id === 'osmbuild') osmBuildingsApi.onRemove()
    if (t.id === 'cctv') cctvApi?.onRemove()
    if (t.id === 'citizen') citizenApi?.stop()
  }
}

function addLayerControl() {
  layerCtl?.remove()
  layerCtl = L.control({ position: 'topright' })
  layerCtl.onAdd = () => {
    const div = L.DomUtil.create('div', 'mapctl')
    L.DomEvent.disableClickPropagation(div)
    const head = L.DomUtil.create('button', 'row head', div)
    head.type = 'button'
    head.setAttribute('aria-expanded', 'false')
    head.innerHTML = `<span class="sw" style="background:var(--th-navy)"></span><span>${tr('ชั้นข้อมูล', 'layers')}</span>`
    const body = L.DomUtil.create('div', 'mapctl-body', div)
    body.hidden = true
    head.onclick = () => {
      body.hidden = !body.hidden
      head.setAttribute('aria-expanded', body.hidden ? 'false' : 'true')
    }

    const bh = L.DomUtil.create('div', 'mapctl-group', body)
    bh.textContent = tr('พื้นแผนที่', 'BASEMAP')
    const basemapRows = []
    for (const b of BASEMAP_META) {
      const row = L.DomUtil.create('button', `row${b.id === currentBasemap ? ' on' : ''}`, body)
      row.type = 'button'
      row.innerHTML = `<span class="sw"></span><span class="lbl">${tr(b.th, b.en)}</span>`
      row.onclick = () => {
        if (b.id === currentBasemap) return
        basemaps[currentBasemap].remove()
        currentBasemap = b.id
        writePreference(BASEMAP_KEY, currentBasemap)
        basemaps[currentBasemap].addTo(map)
        for (const r of basemapRows) r.el.classList.toggle('on', r.id === currentBasemap)
      }
      basemapRows.push({ id: b.id, el: row })
    }

    for (const group of LAYER_GROUPS) {
      const gh = L.DomUtil.create('div', 'mapctl-group', body)
      gh.textContent = tr(group.th, group.en)
      for (const t of group.layers) {
        // A row is a toggle AND a source of explanation, so it is a container:
        // the switch and the "what is this?" disclosure are separate buttons.
        // Nesting one <button> inside another is invalid HTML and breaks
        // keyboard activation, which is why this is not just an extra span.
        const wrap = L.DomUtil.create('div', 'row-wrap', body)
        const row = L.DomUtil.create('button', `row${t.on ? ' on' : ''}`, wrap)
        row.type = 'button'
        row.innerHTML = `<span class="sw"></span><span class="lbl">${tr(t.th, t.en)}</span>`
        row.onclick = () => {
          toggleLayer(t)
          row.classList.toggle('on', t.on)
        }

        // Every toggle carries a note saying what it measures, what that lets
        // you conclude, and what it CANNOT tell you. The third clause is the
        // point: a legend that only sells the layer teaches people to over-read
        // it, and this dashboard's premise is that a number without its limits
        // is a lie. Clicking the switch must not be the only way to find out.
        const note = L.DomUtil.create('div', 'row-note', wrap)
        note.hidden = true
        const hasNote = Boolean(t.note_th || t.what_th)
        if (hasNote) {
          note.innerHTML =
            `<p class="row-note-lead">${tr(t.note_th || '', t.note_en || '')}</p>` +
            `<p class="row-note-what">${tr(t.what_th || '', t.what_en || '')}</p>`
        }
        const info = L.DomUtil.create('button', 'row-info', wrap)
        info.type = 'button'
        info.setAttribute('aria-expanded', 'false')
        if (!hasNote) {
          info.hidden = true
        } else {
          info.textContent = '?'
          info.setAttribute('aria-label', tr(
            `อธิบายชั้นข้อมูลนี้: ${t.th}`, `what this layer shows: ${t.en}`))
          info.onclick = (e) => {
            e.stopPropagation()
            note.hidden = !note.hidden
            info.setAttribute('aria-expanded', note.hidden ? 'false' : 'true')
          }
        }
      }
    }

    const eyes = L.DomUtil.create('button', 'row', body)
    eyes.type = 'button'
    eyes.innerHTML = `<span class="sw" style="background:var(--th-amber)"></span><span class="lbl">${tr('หน้าต่างฟ้า — กล้อง รายงาน และข่าว', 'The Window — camera, report, headline')}</span>`
    eyes.onclick = () => openWindow()

    return div
  }
  layerCtl.addTo(map)

  radarCtl?.remove()
  radarCtl = L.control({ position: 'bottomright' })
  radarCtl.onAdd = () => {
    const div = L.DomUtil.create('div', 'radarctl')
    L.DomEvent.disableClickPropagation(div)
    div.innerHTML = `<span>${tr('เรดาร์', 'RADAR')}</span><button id="radar-toggle" type="button" aria-label="${tr('หยุดหรือเล่นเรดาร์', 'pause or play radar')}">⏸</button><span id="radar-time" class="num">--:--</span>`
    div.querySelector('#radar-toggle').onclick = (e) => {
      radar.playing = !radar.playing
      e.target.textContent = radar.playing ? '⏸' : '▶'
    }
    return div
  }
  radarCtl.addTo(map)
}

// The legend's zone counts are live: the legend is built once, when the
// snapshot may not have arrived yet, so the counts are written into the
// open legend rather than baked into it. A key that says "0 provinces" is
// worse than no key.
function refreshZoneCounts() {
  const counts = store.snapshot?.risk?.national?.bandCounts ?? {}
  for (const el of document.querySelectorAll('.legend-body .zcount[data-band]')) {
    el.textContent = String(counts[el.dataset.band] ?? 0)
  }
  // In a forecast horizon the zone carries the model's change, so the key
  // counts provinces by CHANGE, not by band.
  const horizon = store.horizon ?? 0
  const changeCounts = horizon ? countChanges() : null
  for (const el of document.querySelectorAll('.legend-body .zcount[data-change]')) {
    el.textContent = String(changeCounts?.[el.dataset.change] ?? 0)
  }
}

/** How many provinces the model expects to get worse / stay / get better. */
function countChanges() {
  const h = store.horizon ?? 0
  if (!h || !store.outlook) return null
  const rows = outlookByProvince(store.outlook, h)
  const out = { worse: 0, steady: 0, better: 0, unknown: 0 }
  for (const p of store.snapshot?.risk?.provinces ?? []) {
    const row = rows.get(String(p.province_code))
    out[row?.state ?? 'unknown']++
  }
  return out
}

let legendOpen = false
function addLegend() {
  legendCtl?.remove()
  legendCtl = L.control({ position: 'bottomleft' })
  legendCtl.onAdd = () => {
    const div = L.DomUtil.create('div', 'legend')
    L.DomEvent.disableClickPropagation(div)
    const head = L.DomUtil.create('button', 'legend-head', div)
    head.type = 'button'
    head.setAttribute('aria-expanded', 'false')
    head.textContent = tr('คำอธิบายแผนที่', 'Map legend')
    const body = L.DomUtil.create('div', 'legend-body', div)
    body.hidden = true
    // Thai AQI 2023 PM2.5 breakpoints — sample µg/m³ per level for swatch colour.
    const PM_SAMPLE = { 1: 10, 2: 20, 3: 30, 4: 50, 5: 90 }
    const PM_RANGE = { 1: '≤15', 2: '15–25', 3: '25–37.5', 4: '37.5–75', 5: '>75' }
    const lv = (n) => `<div class="lrow"><span class="lsw" style="background:${pm25Color(PM_SAMPLE[n])}"></span>${PM_RANGE[n]} ${tr('มคก./ลบ.ม.', 'µg/m³')} · ${LEVEL_NAME[n][store.lang]}</div>`
    // The zone key: the four bands the province areas are filled with, and
    // how many provinces are in each. A key that names the colours is what
    // makes the map readable; a key that omits them makes it decoration.
    //
    // In a forecast horizon the areas carry the model's expected CHANGE
    // instead, so the key changes with them: a key that still described
    // bands would be a key describing something that is not on screen.
    const horizon = store.horizon ?? 0
    const zoneKey = horizon
      ? ['worse', 'steady', 'better', 'unknown'].map(s =>
        `<div class="lrow"><span class="lsw" style="background:${CHANGE_COLOR[s]}"></span>${escapeHtml(stateLabel(s))} · <span class="zcount" data-change="${s}">0</span> ${tr('จังหวัด', 'provinces')}</div>`).join('')
      : ['normal', 'watch', 'elevated', 'high'].map(b => {
        const name = store.lang === 'th' ? BAND[b].noun_th : BAND[b].noun_en
        return `<div class="lrow"><span class="lsw" style="background:${bandColor(b)}"></span>${name} · <span class="zcount" data-band="${b}">0</span> ${tr('จังหวัด', 'provinces')}</div>`
      }).join('')
    const zoneEyebrow = horizon
      ? tr(`โซนอากาศรายจังหวัด · เปลี่ยนแปลงที่คาด +${horizon} ชม.`, `PROVINCE AIR ZONE · EXPECTED CHANGE +${horizon} H`)
      : tr('โซนอากาศรายจังหวัด', 'PROVINCE AIR ZONE')
    const zoneNote = horizon
      ? `${changeCaption()} · ${tr('แบบจำลองอ่านทั้งเซลล์ จังหวัดอาจดีขึ้นในแบบจำลองแต่แย่กว่าที่ถนนของคุณ', 'the model reads a whole cell — a province can improve in the model and be worse at your street')}`
      : tr('สีพื้นที่ = ระดับเฝ้าระวังของจังหวัด (ดัชนีรวมหลายปัจจัย ไม่ใช่ค่าความเข้มข้น) กดพื้นที่เพื่อดูการ์ดของจังหวัด', 'Area colour = the province’s watch band (a multi-factor composite, not a concentration). Click an area for its card.')
    body.innerHTML = `
      <div class="eyebrow">${zoneEyebrow}</div>
      ${zoneKey}
      <div class="lrow">${zoneNote}</div>
      <div class="eyebrow">${tr('PM2.5 (AQI ไทย 2566)', 'PM2.5 (THAI AQI 2023)')}</div>
      ${[5, 4, 3, 2, 1].map(lv).join('')}
      <div class="lrow"><span class="lsw" style="background:linear-gradient(90deg,#2c97ae,#68b9a0,#cbd75c,#f0ad36,#cf4b35,#813e83,#472656)"></span>${tr('พื้นผิวประมาณ PM2.5: 0 · 15 · 25 · 37.5 · 75 · 150 · 300 µg/m³ ไม่ใช่ AQI ช่องว่าง = ข้อมูลไม่พอ','Estimated PM surface: 0 · 15 · 25 · 37.5 · 75 · 150 · 300 µg/m³, not AQI. Blank = unsupported.')}</div>
      <div class="lrow" style="margin-top:4px"><span class="lsw round" style="background:#0039A6;opacity:.5"></span>${tr('ฝนสะสม 24 ชม. (ช่วยล้างฝุ่น)', 'rain 24h (washout)')}</div>
      <div class="lrow"><span class="lsw round" style="background:#1565C0;opacity:.5"></span>${tr('GPM IMERG ฝนดาวเทียม', 'GPM IMERG satellite rain')}</div>
      <div class="lrow"><span class="lsw" style="background:#5C6BC0;opacity:.6"></span>${tr('Himawari-9 IR เมฆ', 'Himawari-9 IR clouds')}</div>
      <div class="lrow"><span class="lsw" style="background:linear-gradient(90deg,#f7f4b8,#f0a030,#c0341a,#6b1f10)"></span>${tr('หมอกควัน/ละอองลอย AOD (เหลือง→น้ำตาล = หนาแน่นขึ้น)', 'smoke/aerosol AOD (yellow→brown = thicker)')}</div>
      <div class="lrow"><span class="lsw" style="background:linear-gradient(90deg,#f7f4b8,#f0a030,#c0341a,#6b1f10)"></span>${tr('AOD 3 กม. (MODIS Aqua — ละเอียดกว่า AOD ด้านบน 50 เท่า)', 'AOD 3 km (MODIS Aqua — 50× sharper than the AOD above)')}</div>
      <div class="lrow"><span class="lsw" style="background:linear-gradient(90deg,#e8f0e8,#8fb98f,#3a6b3a,#1f3a1f)"></span>${tr('ละอองลอย JAXA Himawari-9 — สดทุก 10 นาทีตอนกลางวัน (ดาวเทียม JAXA จริง ไม่ใช่ตัวแทน)', 'JAXA Himawari-9 aerosol — live every 10 min in daylight (genuine JAXA data, not a stand-in)')}</div>
      <div class="lrow"><span class="lsw" style="background:linear-gradient(90deg,#05060f,#3b3f6b,#f2e6b8)"></span>${tr('แสงไฟกลางคืน — จุดสว่างนอกเมือง = อาจเป็นการเผากลางคืน', 'night lights — bright spots outside towns can be night burning')}</div>
      <div class="lrow"><span class="lsw" style="background:linear-gradient(90deg,#e8edf2,#c9a227,#8a4b1f)"></span>${tr('ดัชนีควัน UV — ค่าสูง = ควันดูดกลืนแสงลอยอยู่เหนือพื้นที่', 'UV smoke index — higher = absorbing smoke aloft')}</div>
      <div class="lrow"><span class="lsw" style="background:linear-gradient(90deg,#7be3c0,#5ad17f,#f5b13b,#e85a4f)"></span>${tr('ดัชนี PyroCb (ควันที่พุ่งขึ้นสตราโทสเฟียร์ — ใช้ดูการขนส่งข้ามพรมแดน)', 'PyroCb index (smoke lofted to stratosphere — cross-border transport)')}</div>
      <div class="lrow"><span class="lsw" style="background:linear-gradient(90deg,#7ee3a6,#d6c84b,#c37936,#855ad1)"></span>${tr('ชนิดละอองลอย VIIRS (ควัน/ฝุ่น/เกลือทะเล) — ใกล้เคียงดาวเทียม JAXA SGLI', 'VIIRS aerosol type (smoke/dust/sea-salt) — near-JAXA SGLI')}</div>
      <div class="lrow"><span class="lsw round" style="background:#7be3c0;border:2px solid #fff"></span>${tr('AERONET (สถานีภาคพื้นดิน — ค่า AOD ตรงจากแสงแดด ใช้สอบเทียบดาวเทียม)', 'AERONET (ground sunphotometer — direct AOD, cross-checks satellite layers)')}</div>
      <div class="lrow"><span class="lsw" style="background:linear-gradient(90deg,#0f2f4a,#2f8fa8,#d8e04a)"></span>${tr('CO 500 hPa — ควันที่ลอยมาจากที่อื่น ไม่ใช่ไฟที่กำลังไหม้ตรงนี้', 'CO 500 hPa — smoke transported from elsewhere, not fire below')}</div>
      <div class="lrow"><span class="lsw" style="background:var(--th-red)"></span>${tr('รอยเผาภาคเกษตร — สะสมทั้งฤดู ธ.ค.68–เม.ย.69 (ไม่ใช่ไฟวันนี้) เฉพาะภาคเหนือ+กลาง', 'agri burn scars — whole season Dec 25–Apr 26 (not today\'s fires), north+central only')}</div>
      <div class="eyebrow" style="margin-top:6px">${tr('ความเสี่ยงจังหวัด', 'PROVINCE RISK')}</div>
      <div class="lrow"><span class="lsw" style="background:#A51931;opacity:.22;border:1px solid #A51931"></span>${tr('วงกว้าง = คะแนนเฝ้าระวังสูง (เปิดชั้นวงคะแนนเพื่อดู) — พื้นที่จังหวัดแสดงระดับเดียวกันอยู่แล้ว', 'circle size = watch score (turn the score-circles layer on) — the province areas already carry the band')}</div>
      <div class="eyebrow" style="margin-top:6px">${tr('ทิศลมรายจังหวัด', 'PROVINCE WIND')}</div>
      <!-- The key for the wind field: the two arrows are the SCALE'S OWN ends
           (WIND_ARROW.MIN and MAX), so the reader can decode any arrow on the
           map by comparing it to the pair. The sentence that states the rule
           comes from wind.js, so the legend, the layer panel and the popup
           cannot drift into two different rules. -->
      <div class="lrow"><span class="lrow-arrow">${windArrowSvg(90, { size: WIND_ARROW.MIN })}${windArrowSvg(90, { size: WIND_ARROW.MAX })}</span>${windEncodingText()} (${tr('ทิศลมหลักรายวัน ไม่ใช่เส้นทางควัน', 'daily dominant direction, not a smoke path)')})</div>
      <div class="eyebrow" style="margin-top:6px">${tr('ฮีทแมป PM2.5', 'PM2.5 HEAT MAP')}</div>
      <div class="lrow">${tr('สีของแต่ละจุด = ค่า PM2.5 จริงที่สถานีนั้น ไม่ใช่ความหนาแน่นจุด', 'blob colour = the actual PM2.5 at that station, not point density')}</div>
      <div class="eyebrow" style="margin-top:6px">${tr('กล้อง CCTV', 'CCTV')}</div>
      <div class="lrow">📹 ${tr('ภาพสดที่ตรวจแล้ว · สีขอบ = PM2.5 ที่สถานีใกล้ที่สุด', 'verified live · ring colour = PM2.5 at the nearest station')}</div>
      <div class="eyebrow" style="margin-top:6px">${tr('ข่าวไฟป่า/มลพิษ', 'FIRE & POLLUTION NEWS')}</div>
      <div class="lrow"><span class="lsw round" style="background:#A51931"></span>🔥 ${tr('ข่าวไฟป่า/การเผา', 'wildfire / open-burning news')}</div>
      <div class="lrow"><span class="lsw round" style="background:#A51931"></span>📰 ${tr('ข่าวมลพิษอื่น + ค่าฝุ่นปัจจุบันของพื้นที่', 'other pollution news + current PM2.5 there')}</div>`
    // Close button at the BOTTOM of the body — the head is at the TOP of
    // the upward-growing panel, which a mobile user reported being unable
    // to reach to close the legend. Appended AFTER the innerHTML assignment
    // above (innerHTML would wipe anything created into body before it).
    const close = L.DomUtil.create('button', 'legend-close', body)
    close.type = 'button'
    close.textContent = tr('ปิดคำอธิบาย ✕', 'Close legend ✕')
    const setOpen = (open) => {
      legendOpen = open
      if (open) {
        // Fit the body inside the ACTUAL map strip. The CSS max-height
        // (min(48vh,340px)) alone wasn't enough on mobile: the map area
        // there is shorter than 340px, so the bottom-anchored panel grew
        // upward past the map's top edge and put the head — the only
        // close control — under the sticky header (real user report).
        // 60 ≈ head height + control margins + breathing room.
        const mapH = map.getContainer()?.clientHeight ?? 400
        body.style.maxHeight = Math.max(120, Math.min(340, mapH - 60)) + 'px'
      }
      body.hidden = !open
      head.setAttribute('aria-expanded', open ? 'true' : 'false')
    }
    head.onclick = () => setOpen(body.hidden)
    close.onclick = () => setOpen(false)
    // The legend is rebuilt when the horizon changes (its key changes with
    // what the areas carry). A reader who had it open should not have it
    // slammed shut by their own click.
    if (legendOpen) setOpen(true)
    return div
  }
  legendCtl.addTo(map)
}

export function flyToProvince(p) {
  moveMap(map, [p.lat, p.lng], 9, { duration: 0.8 })
}
export function flyToStation(s) {
  moveMap(map, [s.lat, s.lng], 12, { duration: 0.8 })
}
export function invalidateMap() { map?.invalidateSize() }
