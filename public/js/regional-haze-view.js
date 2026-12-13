import { buildHazeBrief, createHazePmSampler } from './hazeBrief.js?v=2.4.148'
import { renderHazeSummary, renderHazeTimeline } from './hazeBriefView.js?v=2.4.148'
import { escapeHtml as esc } from './fmt.js?v=2.4.148'
import { createGaugeDetailLoader } from './regional-gauge-detail.js?v=2.4.148'
import { REGION_PLACES, REGION_ZONES, regionPlace, regionalRoute, regionCountry, regionZone, zoneLabel } from './regional-places.js?v=2.4.148'
import { withinPilot, verifiedProvince } from './hazePm.js?v=2.4.148'

export function parseHazeCoordinates(text) {
  const numbers = /^\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*,\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*$/.exec(text)
  if (!numbers) return null
  const lat = Number(numbers[1]), lng = Number(numbers[2])
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null
}

export function resolveHazeTime(requested, blocks, asOfMs) {
  if (requested == null) return { time: null, reset: false }
  if (blocks.some(block => block.startMs === requested)) return { time: requested, reset: false }
  if (requested >= asOfMs) return { time: requested, reset: false }
  const next = blocks.find(block => block.startMs > requested && (block.pm || block.wind || block.precipitation || block.rain))
  return { time: next?.startMs ?? null, reset: true }
}

function placeLabel(place, lang) {
  return typeof place.label === 'string' ? place.label : place.label?.[lang] ?? `${place.lat.toFixed(3)}°, ${place.lng.toFixed(3)}°`
}

function localTime(ms, lang, zone = 'Asia/Bangkok') {
  return new Intl.DateTimeFormat(lang === 'th' ? 'th-TH-u-ca-gregory' : 'en-GB', {
    timeZone: zone, day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(ms)
}

const renderedMarkup = new WeakMap()

function preserveDetails(host, html) {
  if (renderedMarkup.get(host) === html) return
  const focused = document.activeElement
  const focusedControl = host.contains(focused)
    ? [...host.querySelectorAll('button, summary')].indexOf(focused) : -1
  const details = [...host.querySelectorAll('details')].map(node => node.open)
  const chart = host.querySelector('.haze-chart')
  const left = chart?.scrollLeft ?? 0
  host.innerHTML = html
  renderedMarkup.set(host, html)
  host.querySelectorAll('details').forEach((node, index) => {
    if (details[index] !== undefined) node.open = details[index]
  })
  const scroller = host.querySelector('.haze-chart')
  if (scroller) scroller.scrollLeft = left
  if (focusedControl >= 0) host.querySelectorAll('button, summary')[focusedControl]?.focus({ preventScroll: true })
}

function revealTime(timeline) {
  const chart = timeline.querySelector('.haze-chart')
  const column = chart?.querySelector('.haze-column[aria-pressed="true"]')
  if (!column) return
  const axis = chart.querySelector('.haze-axis')
  const chartRect = chart.getBoundingClientRect()
  const columnRect = column.getBoundingClientRect()
  const left = chartRect.left + axis.getBoundingClientRect().width
  if (columnRect.right > chartRect.right) chart.scrollLeft += columnRect.right - chartRect.right
  if (columnRect.left < left) chart.scrollLeft -= left - columnRect.left
}

export function createRegionalHazeView({ map, field, windView, tr, getLang, closeImagery, refreshOverview,
  onContext = () => {} }) {
  const el = id => document.getElementById(id)
  const options = new URLSearchParams(location.search)
  const route=regionalRoute(options)
  const initialProvince=route.place ? null : route.province
  const mapFocus = matchMedia('(max-width:700px)')
  const timelinePanel = el('haze-timeline-panel'), timelineContent = el('haze-timeline-content')
  const dialog = el('haze-dialog'), timeline = el('haze-timeline'), slider = el('haze-time-slider')
  let pinLayer
  const scale = document.querySelector('.pm-scale')
  let revealSelection = false
  let overview, provincesGeojson, geographyJob, provinceJob, provinces = [], brief, home, comparison=route.comparison, homeMark, compareMark
  let country=route.country
  let homeRevision = 0, validTime = null, resetNotice = false, pendingTime = null
  let fieldState = {}, stationOptions, provinceOptions, placeOptions, fallbackOutline
  let dataset = country==='TH' ? 'thailand' : 'off', datasetManual=false, imagery = false, frameRequest = 0
  let whyWasOpen = false
  const gauges = createGaugeDetailLoader({ onChange: render, onRotation: refreshOverview })
  function loadOpenGaugeEvidence() {
    if ((home?.country==='TH'||brief?.selection.provinceCode) && (!map||!mapFocus.matches||dialog.open)
      && timeline.querySelector('[data-haze-detail="why"][open]')) void gauges.open()
  }
  timeline.addEventListener('toggle', event => {
    if (event.target.dataset?.hazeDetail !== 'why' || !timeline.contains(event.target)) return
    if (event.target.open !== whyWasOpen) render()
    if (event.target.open) loadOpenGaugeEvidence()
  }, true)

  document.body.classList.add('haze-map')
  const area = el('haze-pin-area'), watch = el('watch-area')
  area.hidden = false
  area.disabled = false
  const myanmarOption = watch.querySelector('option[value="myanmar"]')
  if (myanmarOption) myanmarOption.dataset.t = 'เมียนมา|Myanmar'
  watch.value = home ? 'pin' : 'region'
  for (const id of ['haze-place-panel', 'haze-dataset-control', 'haze-timeline-panel']) el(id).hidden = false
  el('field-mode').closest('.field-controls').hidden = true
  el('fires').checked = false
  el('haze-dataset').value = dataset
  el('haze-dataset').onchange = () => {
    dataset = el('haze-dataset').value
    datasetManual=true
    if(dataset==='thailand'||dataset==='reported') ensureThaiBoundary()
    if (dataset !== 'off' && imagery) closeImagery()
    else render()
  }

  function province(code) {
    const row = provinces.find(p => String(p.provinceCode) === code)
    const centroid = overview?.pollution_outlook?.points?.find(p => String(p.code) === code)
    return row ? {
      lat: centroid?.lat ?? row.lat, lng: centroid?.lng ?? row.lng, country: 'TH', zone: 'Asia/Bangkok', provinceCode: code, mode: 'province',
      label: { en: row.provinceNameEn, th: row.provinceNameTh },
    } : null
  }

  function syncControls() {
    const target = el('haze-pin-target').value
    const active = target === 'comparison' ? comparison : home
    el('haze-zone').value = active?.manualZone ?? ''
    el('haze-zone').disabled = !active
    el('haze-country-context').value=active?.manualCountry??''
    el('haze-country-context').disabled = !active || Boolean(active.country)
    const tip = !map ? tr('เลือกสถานที่หรือป้อนพิกัด','Choose a place or enter coordinates.') : target === 'comparison'
      ? tr('แตะแผนที่เพื่อปักจุดเปรียบเทียบ หมุดสถานที่ของคุณยังอยู่ที่เดิม', 'Click the map to set the comparison pin. Your place stays pinned.')
      : tr('แตะแผนที่หรือป้อนพิกัดเพื่อปักสถานที่ของคุณ', 'Click the map or enter coordinates to pin your place.')
    el('haze-pick-tip').textContent = tip
    el('haze-clear-comparison').hidden = !comparison
    el('haze-pin-area').disabled = !home
    el('haze-open-timeline').hidden = !home
    el('haze-chiang-rai').hidden = !(dataset === 'thailand' && province('57') &&
      home?.mode !== 'province' && (home?.monitorId === 'TH:73t' || brief?.selection.provinceCode === '57') && !brief?.coverage.supported)
    const current = shareParams()
    current.delete('view')
    current.set('haze', '0')
    el('haze-layout-link').href = '/region.html?' + current.toString()
  }

  function shareParams() {
    const params=new URLSearchParams()
    if (home?.id) params.set('place',home.id)
    if (country&&!home?.id) params.set('country',country)
    if (home?.provinceCode) params.set('province',home.provinceCode)
    if (comparison?.id) params.set('compare',comparison.id)
    if (route.text) params.set('view','text')
    return params
  }

  function publishContext() {
    const params=shareParams()
    if (!home && initialProvince && !homeRevision) params.set('province',initialProvince)
    const query=params.toString()
    globalThis.history?.replaceState(null,'',location.pathname+(query?'?'+query:'')+(location.hash??''))
    onContext(country,home)
  }

  function focusHome() {
    if (!home || !map) return
    windView.unfocus()
    if(comparison)map.fitBounds([[home.lat,home.lng],[comparison.lat,comparison.lng]],{maxZoom:9,padding:[40,36],animate:false})
    else map.setView([home.lat, home.lng], home.country === 'SG' ? 10 : 8, { animate: false })
  }

  function setPoint(point, target = el('haze-pin-target').value, focus = false) {
    if (!Number.isFinite(point?.lat) || !Number.isFinite(point?.lng) || Math.abs(point.lat) > 90 || Math.abs(point.lng) > 180) return
    if (target === 'comparison') comparison = { ...point }
    else {
      home = { ...point }
      country=home.country??home.manualCountry??null
      homeRevision++
      if (!datasetManual || (dataset==='thailand'&&country&&country!=='TH')) {
        dataset=country==='TH' ? 'thailand' : 'off'
        datasetManual=false
      }
    }
    const [[south,west],[north,east]]=regionCountry('TH').bounds
    const couldBeThai=!point.country&&point.lat>=south&&point.lat<=north&&point.lng>=west&&point.lng<=east
    if (couldBeThai || (point.country==='TH' && (map || point.mode!=='province'))) void ensureThaiBoundary()
    if (point.country==='TH') void ensureThaiProvinces()
    if (focus && map) {
      windView.unfocus()
      if (target === 'comparison' && home) {
        map.fitBounds([[home.lat, home.lng], [point.lat, point.lng]], { maxZoom: 8, padding: [36, 32], animate: false })
      } else {
        focusHome()
      }
      watch.value = 'pin'
    }
    render()
    publishContext()
  }

  function choosePoint(lat, lng, focus = false) {
    el('haze-place').value = ''
    el('haze-station').value = ''
    const point = parseHazeCoordinates(`${lat}, ${lng}`)
    if (point) setPoint({...point,manualCountry:regionCountry(country)?.code}, undefined, focus)
  }

  function station(row, focus = false) {
    el('haze-place').value = ''
    el('haze-station').value = row.id
    const areaId=row.country==='SG'&&row.source_type==='government regional reading' ? row.id.split(':')[1]?.toLowerCase() : null
    const area=areaId ? regionPlace('sg-'+areaId) : null
    setPoint({
      lat: row.lat, lng: row.lng, country: row.country, monitorId: row.id, label: row.name,
      ...area, areaId, zone: area?.zone ?? regionCountry(row.country)?.zone ?? 'UTC',
    }, undefined, focus)
  }

  function scenario(lat, lng, label) {
    setPoint({ lat, lng, label }, 'comparison')
  }

  function geography(path) {
    return fetch(path).then(response => response.ok ? response.json() : null).catch(() => null)
  }

  function ensureThaiBoundary() {
    geographyJob ??= geography('/geo/province-boundaries.geojson').then(geojson => {
      provincesGeojson=geojson
      if (home&&!home.country&&!datasetManual&&verifiedProvince(geojson,home)) dataset='thailand'
      if (map && !el('haze-basemap-status').hidden) drawFallbackOutline()
      render()
    })
    return geographyJob
  }

  function ensureThaiProvinces() {
    provinceJob ??= geography('/geo/provinces.json').then(rows=>{
      if (Array.isArray(rows)) provinces=rows
      render()
    })
    return provinceJob
  }

  function drawFallbackOutline() {
    if (map && provincesGeojson?.features?.length && !fallbackOutline) {
      fallbackOutline = L.geoJSON(provincesGeojson, {
        interactive: false, style: { color: '#4a6470', weight: 1, fill: false },
      }).addTo(map)
    }
  }

  el('haze-place').onchange = () => {
    const key = el('haze-place').value
    el('haze-station').value = ''
    setPoint(selectPreset(key) ?? (key.startsWith('province:') ? province(key.slice(9)) : null), undefined, true)
  }
  el('haze-places').addEventListener('toggle',event=>{ if(event.target.open&&country==='TH')void ensureThaiProvinces() })
  function selectPreset(key) {
    const point=regionPlace(key)
    if (!point) return null
    const match=point.areaId ? overview?.observations?.find(row=>row.country==='SG' &&
      row.source_type==='government regional reading' && row.id.toLowerCase()===`sg:${point.areaId}`) : null
    return match ? {...point,monitorId:match.id} : point
  }

  function selectCountry(code) {
    const selected=regionCountry(code)
    country=selected?.code??null
    home=null
    homeRevision++
    datasetManual=false
    dataset='off'
    el('haze-place').value=''
    el('haze-station').value=''
    watch.value='region'
    windView?.unfocus()
    map?.fitBounds(selected?.bounds??[[-11,92],[29,142]],{animate:false})
    if(country==='TH')void ensureThaiProvinces()
    render()
    publishContext()
  }

  function selectNamed(key,target=el('haze-pin-target').value) {
    const place=selectPreset(key)
    if (place) {
      el('haze-place').value=key
      el('haze-station').value=''
      setPoint(place,target,true)
    }
  }
  el('haze-chiang-rai').onclick = () => {
    el('haze-pin-target').value = 'home'
    el('haze-place').value = 'province:57'
    setPoint(province('57'), 'home', true)
    el('haze-open-timeline').focus({ preventScroll: true })
  }
  el('haze-station').onchange = () => {
    const row = overview?.observations?.find(r => r.id === el('haze-station').value)
    if (row) station(row, true)
  }
  el('haze-pin-target').onchange = syncControls
  el('haze-clear-comparison').onclick = () => {
    comparison = null
    el('haze-pin-target').value = 'home'
    syncControls()
    render()
    el('haze-pin-target').focus()
    publishContext()
  }
  el('haze-zone').onchange = () => {
    const active = el('haze-pin-target').value === 'comparison' ? comparison : home
    if (active) {
      active.manualZone = el('haze-zone').value || null
      render()
      publishContext()
    }
  }
  el('haze-country-context').onchange=()=>{
    const target=el('haze-pin-target').value
    const active=target==='comparison'?comparison:home
    if (!active||active.country) return
    active.manualCountry=regionCountry(el('haze-country-context').value)?.code??null
    if(target!=='comparison'){country=active.manualCountry;publishContext()}
    render()
  }
  el('haze-point-form').onsubmit = event => {
    event.preventDefault()
    const input = el('haze-point'), point = parseHazeCoordinates(input.value)
    input.setAttribute('aria-invalid', String(!point))
    el('haze-point-error').textContent = point ? '' : tr('ใส่ละติจูด −90 ถึง 90 และลองจิจูด −180 ถึง 180 คั่นด้วยจุลภาค', 'Enter latitude −90 to 90 and longitude −180 to 180, separated by a comma.')
    if (point) choosePoint(point.lat, point.lng, true)
  }
  el('haze-point').oninput = () => {
    el('haze-point').removeAttribute('aria-invalid')
    el('haze-point-error').textContent = ''
  }
  el('haze-open-timeline').onclick = () => {
    if (map&&mapFocus.matches) {
      el('haze-dialog-content').append(timelineContent)
      dialog.showModal()
      revealTime(timeline)
      loadOpenGaugeEvidence()
    } else {
      el('haze-timeline-title').focus()
    }
  }
  dialog.onclose = () => {
    timelinePanel.append(timelineContent)
    el('haze-open-timeline').focus({ preventScroll: true })
  }
  mapFocus.addEventListener('change', () => {
    if (dialog.open && !mapFocus.matches) dialog.close()
  })

  function setTime(time) {
    validTime = Number.isFinite(time) ? time : null
    resetNotice = false
    revealSelection = true
    render()
  }

  slider.oninput = () => {
    // The input stays mounted during drag. Coalesce a burst of pointer events
    // before recomputing the surface and briefing.
    pendingTime = brief?.blocks[Number(slider.value) - 1]?.startMs ?? null
    if (!frameRequest) {
      frameRequest = requestAnimationFrame(() => {
        frameRequest = 0
        setTime(pendingTime)
      })
    }
  }

  timeline.onclick = event => {
    if (event.target.closest('[data-gauge-retry]')) {
      timeline.querySelector('[data-haze-detail="why"] > summary')?.focus({ preventScroll: true })
      void gauges.open(true)
      return
    }
    const time = event.target.closest('[data-haze-time]')?.dataset.hazeTime
    const step = event.target.closest('[data-haze-step]')?.dataset.hazeStep
    if (time !== undefined) {
      if (time === 'now') setTime(null)
      else if (brief.blocks.some(block => block.startMs === Number(time))) setTime(Number(time))
    }
    if (step && brief) {
      const currentIndex = brief.blocks.findIndex(block => block.startMs === validTime) + 1
      const index = Math.max(0, Math.min(brief.blocks.length, currentIndex + (step === 'prev' ? -1 : 1)))
      setTime(brief.blocks[index - 1]?.startMs ?? null)
    }
  }

  function describeField(effectiveDataset) {
    if (effectiveDataset === 'off') return tr('ปิดพื้นผิวฝุ่น หมุดและช่วงเวลายังใช้ได้', 'PM shading is off. Reporting pins and time controls remain available.')
    if (effectiveDataset === 'reported') return tr('ประมาณระหว่างค่ารายงานที่ช่วงเฉลี่ยเข้ากันได้ ใช้ 3 จุดใน 60 กม. และจุดใกล้สุดใน 30 กม. พื้นที่ไม่มีสีคือข้อมูลไม่พอ', 'Estimated between compatible reports. Requires three points within 60 km and one within 30 km. Unshaded areas lack support.')
    if (effectiveDataset === 'border') return tr('CAMS แบบดิบ 15–21°N, 96–104°E · จุดตัวอย่างห่าง 1° · แบบจำลองต้นทาง 0.4° ทุก 3 ชม. ข้อมูลที่ให้เป็นรายชั่วโมง', 'Raw CAMS, 15–21°N and 96–104°E · 1° sample spacing · hourly values from a 0.4° model with a native 3-hour time step.') +
      (overview?.regional_pm_status?.status === 'disabled' ? ' ' + tr('ฟีดทดสอบปิดอยู่', 'The pilot feed is off.') : '')
    return tr('CAMS · ประมาณจากจุดกึ่งกลางจังหวัด 3 จุดใน 160 กม. และจุดใกล้สุดใน 80 กม. ภายในประเทศไทย', 'CAMS · estimated from three province centroids within 160 km and one within 80 km. Coverage is clipped to Thailand.')
  }

  function paintField(asOfMs) {
    const active = imagery ? 'off' : dataset === 'reported' && validTime != null ? 'off' : dataset
    const version = Math.floor(asOfMs / 60000)
    if (fieldState.overview !== overview || fieldState.provincesGeojson !== provincesGeojson || fieldState.active !== active || fieldState.validTime !== validTime || fieldState.version !== version) {
      const sampler = active === 'off' ? null : createHazePmSampler(overview ?? {}, provincesGeojson, active, asOfMs, validTime)
      field.setData([], { sampler, showUnknown: active !== 'off' })
      fieldState = { overview, provincesGeojson, active, validTime, version }
    }
    scale.hidden = active === 'off'
    const unknown = scale.querySelector('.pm-unknown')
    if (unknown) unknown.hidden = active === 'off'
    const note = dataset === 'reported' && validTime != null && !imagery
      ? tr('พื้นผิวจากค่ารายงานมีในช่วงตอนนี้ เลือกแบบจำลองเพื่อดูพื้นผิวในอนาคต', 'The reported field is available at Now. Choose a model for future shading.')
      : describeField(active)
    el('field-note').textContent = note
    const mapNote = el('layer-note')
    if (!imagery) mapNote.textContent = note
    el('haze-dataset').value = imagery ? 'off' : dataset
  }

  function mark(place, current, marker, lang, second = false) {
    if (!place||place.areaId) {
      if (marker) pinLayer.removeLayer(marker)
      return null
    }
    const name = placeLabel(place, lang)
    if (!marker) {
      marker = L.marker([place.lat, place.lng], {
        keyboard: true, bubblingMouseEvents: false, zIndexOffset: 800,
        icon: L.divIcon({ className: `haze-spot${second ? ' haze-spot-comparison' : ''}`, iconSize: [22, 22], iconAnchor: [11, 11], html: `<span>${second ? 'B' : 'A'}</span>` }),
      }).bindTooltip('').addTo(pinLayer)
    }
    marker.setLatLng([place.lat, place.lng])
    const detail = Number.isFinite(current?.value) ? `${current.value.toFixed(1)} µg/m³` : tr('ไม่มีค่าพื้นผิวที่จุดนี้', 'No supported PM surface at this point')
    marker.setTooltipContent(`${esc(name)} · ${esc(detail)}`)
    marker.getElement()?.setAttribute('aria-label', `${name} · ${detail}`)
    return marker
  }

  function spreadPins() {
    if (!homeMark || !compareMark || !comparison) {
      homeMark?.getElement()?.classList?.remove('haze-spot-west')
      return
    }
    const a = map.latLngToContainerPoint([home.lat, home.lng])
    const b = map.latLngToContainerPoint([comparison.lat, comparison.lng])
    const overlap = Math.hypot(a.x - b.x, a.y - b.y) < 26
    homeMark.getElement()?.classList?.toggle('haze-spot-west', overlap)
    compareMark.getElement()?.classList?.toggle('haze-spot-east', overlap)
  }
  function attachMap(parts) {
    if (pinLayer) return
    ;({map,field,windView}=parts)
    pinLayer = L.layerGroup().addTo(map)
    const legend=L.control({position:'topright'})
    legend.onAdd=()=>{ L.DomEvent?.disableClickPropagation(scale);return scale }
    legend.addTo(map)
    map.on('click', event => {
      const point=event.latlng.wrap()
      choosePoint(point.lat,point.lng)
    })
    map.on('zoomend resize',spreadPins)
    if (home) { watch.value='pin';focusHome() }
    else {
      const selected=regionCountry(country)
      if (selected) map.fitBounds(selected.bounds,{animate:false})
    }
    if(home?.country==='TH')void ensureThaiBoundary()
    render()
  }

  function paintChoices(lang) {
    if (placeOptions!==lang) {
      const selector=el('haze-place'), saved=selector.value
      const group=el('haze-presets')
      group.label=tr('สถานที่ในภูมิภาค','Southeast Asian places')
      group.innerHTML=Object.values(REGION_PLACES).map(p=>`<option value="${p.id}">${esc(p.label[lang])} · ${esc(regionCountry(p.country)[lang])}</option>`).join('')
      const context=el('haze-country-context'), savedCountry=context.value
      context.innerHTML=`<option value="">${tr('ไม่ยืนยันประเทศ','Country unconfirmed')}</option>`+Object.values(REGION_PLACES)
        .filter((p,i,all)=>all.findIndex(other=>other.country===p.country)===i)
        .map(p=>`<option value="${p.country}">${esc(regionCountry(p.country)[lang])}</option>`).join('')
      context.value=savedCountry
      const zones=el('haze-zone'), savedZone=zones.value
      zones.innerHTML=`<option value="">${tr('ตามสถานที่ที่ยืนยันแล้ว','Use confirmed place')}</option>`+Object.keys(REGION_ZONES)
        .map(zone=>`<option value="${zone}">${esc(zoneLabel(zone))} · ${esc(zone)}</option>`).join('')
      zones.value=savedZone
      selector.value=saved
      placeOptions=lang
    }
    const entries = JSON.stringify(provinces.map(row => [row.provinceCode, row.provinceNameEn, row.provinceNameTh]))
    const provinceGroup = el('haze-provinces')
    provinceGroup.label = tr('จังหวัดในประเทศไทย', 'Thai provinces')
    if (provinceOptions !== entries + lang) {
      provinceGroup.innerHTML = provinces.map(row => `<option value="province:${esc(row.provinceCode)}">${esc(lang === 'th' ? row.provinceNameTh : row.provinceNameEn)}</option>`).join('')
      provinceOptions = entries + lang
    }
    const observations = overview?.observations ?? []
    const signature = JSON.stringify(observations.map(row => [row.id, row.name]))
    if (stationOptions !== signature) {
      const picker = el('haze-station'), selected = picker.value
      picker.length = 1
      const sorted = [...observations].sort((a, b) => a.name.localeCompare(b.name))
      for (const row of sorted) picker.append(new Option(`${row.name} · ${row.country}`, row.id))
      picker.value = selected
      stationOptions = signature
    }
  }

  function render() {
    const lang = getLang(), asOfMs = Date.now()
    paintChoices(lang)
    syncControls()
    const picker=el('haze-dataset')
    for (const option of picker.options??[]) {
      if (option.value==='border') option.disabled=!overview?.regional_pm?.available && dataset!=='border'
      if (option.value==='thailand') option.disabled=!!home?.country&&home.country!=='TH'&&dataset!=='thailand'
    }
    picker.value=dataset
    el('haze-model-status').textContent=overview?.regional_pm?.available
      ? home&&!withinPilot(home,overview.regional_pm)
        ? tr('จุดนี้อยู่นอกกริดทดลองชายแดน','This place is outside the border pilot grid.')
        : tr('แบบจำลองชายแดนใช้ได้เฉพาะจุดที่อยู่ในกริดทดลอง','Border model covers its pilot grid only.')
      : tr('แบบจำลองชายแดนยังไม่พร้อม','The border model is unavailable.')
    timelinePanel.hidden=!home
    if (!home) {
      el('haze-place-summary').textContent = initialProvince&&!homeRevision
        ? tr('กำลังหาตำแหน่งจังหวัด…','Locating your province…')
        : tr('เลือกสถานที่เพื่อดูหลักฐานเฉพาะจุด','Choose a place for a local briefing.')
      if(map){
        homeMark=mark(null,null,homeMark,lang)
        compareMark=mark(null,null,compareMark,lang,true)
        paintField(asOfMs)
        windView.sync(overview?.regional_wind,{point:null,origin:null,time:null})
      }
      return
    }
    if (home.mode === 'province') {
      const centroid = province(home.provinceCode)
      if (centroid) home = { ...home, lat: centroid.lat, lng: centroid.lng }
    }
    const evidence = {
      overview: overview ?? {}, wind: overview?.regional_wind, provincesGeojson,
      stationHistory: overview?.station_history?.byStation?.[home.monitorId],
      provinceWeather: overview?.province_weather,
      rainGauges: gauges.receipt(),
    }
    const away=selectPreset(comparison?.id)??comparison
    const scenarioOrigin = away && { ...away, zone: comparison.manualZone ?? away.zone }
    const active = selectPreset(home.id)
    const selection = {
      ...home, ...(active?.monitorId && {monitorId:active.monitorId}), zone: home.manualZone ?? home.zone, dataset, validTime,
      windLevel: windView?.level()??'surface', scenarioOrigin, regional:true, datasetManual,
    }
    brief = buildHazeBrief(evidence, selection, asOfMs)
    const resolved = resolveHazeTime(validTime, brief.blocks, asOfMs)
    if (resolved.reset) {
      resetNotice = true
      revealSelection = true
      validTime = resolved.time
      brief = buildHazeBrief(evidence, { ...selection, validTime }, asOfMs)
    }
    const selectedIndex = brief.blocks.findIndex(block => block.startMs === validTime) + 1
    slider.max = String(brief.blocks.length)
    slider.disabled = !brief.blocks.length
    slider.value = String(selectedIndex)
    const zone=regionZone(brief.selection.zone)
    const timeLabel = validTime == null ? tr('ตอนนี้', 'Now') : localTime(validTime,lang,zone)+' '+zoneLabel(zone,validTime,false)
    slider.setAttribute('aria-valuetext', timeLabel)
    el('haze-time-value').textContent = timeLabel
    el('haze-time-status').textContent = resetNotice ? tr('ช่วงเวลาที่เคยเลือกผ่านไปแล้ว เปลี่ยนเป็นช่วงถัดไปที่มีข้อมูล', 'The previous time has passed. The map moved to the next available time.') : ''
    syncControls()
    whyWasOpen = Boolean(timeline.querySelector('[data-haze-detail="why"][open]'))
    const view = { lang, selectedTime: validTime, gaugeStatus: home.country==='TH'||brief.selection.provinceCode ? gauges.status() : null,
      whyOpen: whyWasOpen, textMode:!map }
    preserveDetails(el('haze-place-summary'), renderHazeSummary(brief, view))
    preserveDetails(timeline, renderHazeTimeline(brief, view))
    if (revealSelection) {
      revealTime(timeline)
      revealSelection = false
    }
    if (!map) return
    paintField(asOfMs)
    const selectedPm = imagery || (dataset === 'reported' && validTime != null) ? null : brief.selected?.pm
    homeMark = mark(home, selectedPm, homeMark, lang)
    compareMark = mark(comparison, imagery ? null : brief.comparison?.away?.pm, compareMark, lang, true)
    spreadPins()
    windView.sync(overview?.regional_wind, { point: {...home,zone}, origin: scenarioOrigin, time: validTime })
  }

  const suppliedMap = map ? {map,field,windView} : null
  map=null
  if (route.place) selectNamed(route.place.id,'home')
  else if(initialProvince) {
    const revision=homeRevision
    void ensureThaiProvinces().then(()=>{
      if(homeRevision!==revision)return
      const point=province(initialProvince)
      if(point) {
        el('haze-place').value='province:'+initialProvince
        setPoint(point,'home',true)
      } else {homeRevision++;render();publishContext()}
    })
  }
  if(suppliedMap) attachMap(suppliedMap)
  else render()
  publishContext()

  return {
    update(value) {
      overview = value
      gauges.update(value?.rain_gauges)
      render()
      loadOpenGaugeEvidence()
    },
    setImagery(value) { imagery = value; render() },
    currentDataset() { return dataset },
    basemapUnavailable() { el('haze-basemap-status').hidden = false; drawFallbackOutline() },
    basemapAvailable() {
      el('haze-basemap-status').hidden = true
      if (fallbackOutline) map.removeLayer(fallbackOutline)
      fallbackOutline = null
    },
    scenario, station, render, focusHome, attachMap, selectCountry, selectNamed, publishContext,
    zone:()=>home ? brief?.selection.zone??home.zone??'UTC' : regionCountry(country)?.zone??'UTC', country:()=>country,
  }
}
