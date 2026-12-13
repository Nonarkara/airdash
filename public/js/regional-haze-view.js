import { buildHazeBrief, createHazePmSampler } from './hazeBrief.js?v=2.4.147'
import { renderHazeSummary, renderHazeTimeline } from './hazeBriefView.js?v=2.4.147'
import { escapeHtml as esc } from './fmt.js?v=2.4.147'
import { createGaugeDetailLoader } from './regional-gauge-detail.js?v=2.4.147'

const presets = {
  'mae-sai': { lat: 20.438, lng: 99.880, country: 'TH', zone: 'Asia/Bangkok', label: { en: 'Mae Sai', th: 'แม่สาย' }, monitorId: 'TH:73t' },
  tachileik: { lat: 20.453, lng: 99.881, country: 'MM', zone: 'Asia/Yangon', label: { en: 'Tachileik', th: 'ท่าขี้เหล็ก' } },
  bangkok: { lat: 13.732, lng: 100.530, country: 'TH', zone: 'Asia/Bangkok', label: { en: 'Central Bangkok', th: 'ใจกลางกรุงเทพฯ' } },
  'mae-sot': { lat: 16.711, lng: 98.572, country: 'TH', zone: 'Asia/Bangkok', label: { en: 'Mae Sot', th: 'แม่สอด' }, monitorId: 'TH:76t' },
  'mae-hong-son': { lat: 19.302, lng: 97.969, country: 'TH', zone: 'Asia/Bangkok', label: { en: 'Mae Hong Son', th: 'แม่ฮ่องสอน' } },
  singapore: { lat: 1.352, lng: 103.820, country: 'SG', zone: 'Asia/Singapore', label: { en: 'Singapore', th: 'สิงคโปร์' } },
}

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

export function createRegionalHazeView({ map, field, windView, tr, getLang, closeImagery, refreshOverview }) {
  const el = id => document.getElementById(id)
  const options = new URLSearchParams(location.search)
  const initialProvince = /^\d{2}$/.test(options.get('province') ?? '') ? options.get('province') : null
  const initialKey = Object.hasOwn(presets, options.get('place')) ? options.get('place') : 'mae-sai'
  const mapFocus = matchMedia('(max-width:700px)')
  const timelinePanel = el('haze-timeline-panel'), timelineContent = el('haze-timeline-content')
  const dialog = el('haze-dialog'), timeline = el('haze-timeline'), slider = el('haze-time-slider')
  const pinLayer = L.layerGroup().addTo(map)
  const scale = document.querySelector('.pm-scale')
  const legend = L.control({ position: 'topright' })
  legend.onAdd = () => {
    L.DomEvent?.disableClickPropagation(scale)
    return scale
  }
  legend.addTo(map)
  let revealSelection = false
  let overview, provincesGeojson, provinces = [], brief, home, comparison, homeMark, compareMark
  let homeRevision = 0, validTime = null, resetNotice = false, pendingTime = null
  let fieldState = {}, stationOptions, provinceOptions, fallbackOutline
  let dataset = 'thailand', imagery = false, frameRequest = 0
  let whyWasOpen = false
  const gauges = createGaugeDetailLoader({ onChange: render, onRotation: refreshOverview })
  function loadOpenGaugeEvidence() {
    if ((!mapFocus.matches || dialog.open) && timeline.querySelector('[data-haze-detail="why"][open]')) void gauges.open()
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
  watch.value = 'pin'
  for (const id of ['haze-place-panel', 'haze-dataset-control', 'haze-timeline-panel']) el(id).hidden = false
  el('field-mode').closest('.field-controls').hidden = true
  el('fires').checked = false
  el('haze-dataset').value = dataset
  el('haze-dataset').onchange = () => {
    dataset = el('haze-dataset').value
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
    const tip = target === 'comparison'
      ? tr('แตะแผนที่เพื่อปักจุดเปรียบเทียบ หมุดสถานที่ของคุณยังอยู่ที่เดิม', 'Click the map to set the comparison pin. Your place stays pinned.')
      : tr('แตะแผนที่หรือป้อนพิกัดเพื่อปักสถานที่ของคุณ', 'Click the map or enter coordinates to pin your place.')
    el('haze-pick-tip').textContent = tip
    el('haze-clear-comparison').hidden = !comparison
    el('haze-chiang-rai').hidden = !(dataset === 'thailand' && province('57') &&
      home?.mode !== 'province' && (home?.monitorId === 'TH:73t' || brief?.selection.provinceCode === '57') && !brief?.coverage.supported)
    const current = new URLSearchParams(location.search)
    if (home?.provinceCode) current.set('province', home.provinceCode)
    else current.delete('province')
    current.set('haze', '0')
    el('haze-layout-link').href = '/region.html?' + current.toString()
  }

  function focusHome() {
    if (!home) return
    windView.unfocus()
    map.setView([home.lat, home.lng], home.country === 'SG' ? 10 : 8, { animate: false })
  }

  function setPoint(point, target = el('haze-pin-target').value, focus = false) {
    if (!Number.isFinite(point?.lat) || !Number.isFinite(point?.lng) || Math.abs(point.lat) > 90 || Math.abs(point.lng) > 180) return
    if (target === 'comparison') comparison = { ...point }
    else {
      home = { ...point }
      homeRevision++
    }
    if (focus) {
      windView.unfocus()
      if (target === 'comparison' && home) {
        map.fitBounds([[home.lat, home.lng], [point.lat, point.lng]], { maxZoom: 8, padding: [36, 32], animate: false })
      } else {
        focusHome()
      }
      watch.value = 'pin'
    }
    render()
  }

  function choosePoint(lat, lng, focus = false) {
    el('haze-place').value = ''
    el('haze-station').value = ''
    const point = parseHazeCoordinates(`${lat}, ${lng}`)
    if (point) setPoint(point, undefined, focus)
  }

  function station(row, focus = false) {
    el('haze-place').value = ''
    el('haze-station').value = row.id
    setPoint({
      lat: row.lat, lng: row.lng, country: row.country, monitorId: row.id, label: row.name,
      zone: row.country === 'SG' ? 'Asia/Singapore' : 'Asia/Bangkok',
    }, undefined, focus)
  }

  function scenario(lat, lng, label) {
    setPoint({ lat, lng, label }, 'comparison')
  }

  function geography(path) {
    return fetch(path).then(response => response.ok ? response.json() : null).catch(() => null)
  }

  const startRevision = homeRevision
  geography('/geo/provinces.json').then(rows => {
    if (Array.isArray(rows)) provinces = rows
    if (initialProvince && homeRevision === startRevision) {
      const point = province(initialProvince)
      setPoint(point ?? presets[initialKey], 'home', true)
    }
    render()
    el('haze-place').value = home?.provinceCode ? 'province:' + home.provinceCode : homeRevision === 1 ? initialKey : ''
  })
  geography('/geo/province-boundaries.geojson').then(geojson => {
    provincesGeojson = geojson
    if (!el('haze-basemap-status').hidden) drawFallbackOutline()
    render()
  })

  function drawFallbackOutline() {
    if (provincesGeojson?.features?.length && !fallbackOutline) {
      fallbackOutline = L.geoJSON(provincesGeojson, {
        interactive: false, style: { color: '#4a6470', weight: 1, fill: false },
      }).addTo(map)
    }
  }

  el('haze-place').onchange = () => {
    const key = el('haze-place').value
    el('haze-station').value = ''
    setPoint(presets[key] ?? (key.startsWith('province:') ? province(key.slice(9)) : null), undefined, true)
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
  }
  el('haze-zone').onchange = () => {
    const active = el('haze-pin-target').value === 'comparison' ? comparison : home
    if (active) {
      active.manualZone = el('haze-zone').value || null
      render()
    }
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
  map.on('click', event => {
    const point = event.latlng.wrap()
    choosePoint(point.lat, point.lng)
  })
  el('haze-open-timeline').onclick = () => {
    if (mapFocus.matches) {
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
    if (!place) {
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
  map.on('zoomend resize', spreadPins)

  function paintChoices(lang) {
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
    if (!home) {
      el('haze-place-summary').textContent = tr('กำลังหาตำแหน่งจังหวัด…', 'Locating your province…')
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
    const scenarioOrigin = comparison && { ...comparison, zone: comparison.manualZone ?? comparison.zone }
    const selection = {
      ...home, zone: home.manualZone ?? home.zone, dataset, validTime,
      windLevel: windView.level(), scenarioOrigin,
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
    const timeLabel = validTime == null ? tr('ตอนนี้', 'Now') : localTime(validTime, lang) + ' ICT'
    slider.setAttribute('aria-valuetext', timeLabel)
    el('haze-time-value').textContent = timeLabel
    el('haze-time-status').textContent = resetNotice ? tr('ช่วงเวลาที่เคยเลือกผ่านไปแล้ว เปลี่ยนเป็นช่วงถัดไปที่มีข้อมูล', 'The previous time has passed. The map moved to the next available time.') : ''
    syncControls()
    whyWasOpen = Boolean(timeline.querySelector('[data-haze-detail="why"][open]'))
    const view = { lang, selectedTime: validTime, gaugeStatus: gauges.status(), whyOpen: whyWasOpen }
    preserveDetails(el('haze-place-summary'), renderHazeSummary(brief, view))
    preserveDetails(timeline, renderHazeTimeline(brief, view))
    if (revealSelection) {
      revealTime(timeline)
      revealSelection = false
    }
    paintField(asOfMs)
    const selectedPm = imagery || (dataset === 'reported' && validTime != null) ? null : brief.selected?.pm
    homeMark = mark(home, selectedPm, homeMark, lang)
    compareMark = mark(comparison, imagery ? null : brief.comparison?.away?.pm, compareMark, lang, true)
    spreadPins()
    windView.sync(overview?.regional_wind, { point: home, origin: comparison, time: validTime })
  }

  if (!initialProvince) {
    el('haze-place').value = initialKey
    setPoint(presets[initialKey], 'home', true)
  } else {
    render()
  }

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
    scenario, station, render, focusHome,
  }
}
