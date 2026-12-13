import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRegionalHazeView, parseHazeCoordinates, resolveHazeTime } from '../public/js/regional-haze-view.js'
import { createRegionalWindView } from '../public/js/regional-wind-view.js'

const hour = 3600000
const now = Date.parse('2026-12-12T20:17:00Z')
const first = Date.parse('2026-12-12T21:00:00Z')
const next = first + 3 * hour
const model = { pm: { value: 0 } }
assert.deepEqual(parseHazeCoordinates(' −20, 100'), null)
assert.deepEqual(parseHazeCoordinates(' 20.44, +99.88 '), { lat: 20.44, lng: 99.88 })
assert.deepEqual(parseHazeCoordinates('0, 0'), { lat: 0, lng: 0 })
assert.deepEqual(parseHazeCoordinates('91, 0'), null)
assert.deepEqual(parseHazeCoordinates('45, -181'), null)
assert.deepEqual(parseHazeCoordinates('0,'), null)
assert.deepEqual(resolveHazeTime(first, [{ startMs: first }], now), { time: first, reset: false })
assert.deepEqual(resolveHazeTime(first, [], now), { time: first, reset: false })
assert.deepEqual(resolveHazeTime(first, [{ startMs: next }, { startMs: next + 3 * hour, ...model }], first + 1),
  { time: next + 3 * hour, reset: true })
assert.deepEqual(resolveHazeTime(first, [], next), { time: null, reset: true })

const element = () => ({
  value: '', hidden: false, checked: true, dataset: {},
  append() {}, prepend() {}, focus() {}, setAttribute() {}, removeAttribute() {}, addEventListener() {},
  closest: () => ({}), querySelector: () => null, querySelectorAll: () => [], contains: () => false,
})
const elements = new Map()
const el = id => {
  if (!elements.has(id)) elements.set(id, element())
  return elements.get(id)
}
const report = {
  id: 'TH:73t', country: 'TH', name: 'Mae Sai test station', lat: 20.438, lng: 99.880, pm25: 42,
  source: 'Air4Thai', source_type: 'government station', observed_at: '2026-12-12T20:00:00Z', status: 'current',
}
const geo = JSON.parse(readFileSync(new URL('../public/geo/province-boundaries.geojson', import.meta.url)))
const provinces = JSON.parse(readFileSync(new URL('../public/geo/provinces.json', import.meta.url)))
const frames = Array.from({ length: 60 }, (_, index) => ({ index, time: new Date(first - hour + index * hour).toISOString() }))
const points = [20, 21].flatMap(lat => [99, 100].map(lng => ({ lat, lng, model_lat: lat, model_lng: lng,
  values: frames.map((_, index) => index),
})))
const overview = {
  observations: [report],
  regional_pm: { available: true, source_id: 'CAMS', fetched_at: new Date(now).toISOString(), frames, points,
    bounds: { south: 15, north: 21, west: 96, east: 104 }, grid_degrees: 1 },

  regional_pm_status: { status: 'available' },
}
const requests = [], mapCallbacks = {}, draws = [], markers = new Set()
let instant = now, pendingFrame, lang = 'en'
Date.now = () => instant
globalThis.document = {
  body: { classList: { add() {} } },
  getElementById: el,
  querySelector: sel => sel === '.wind-instrument' ? { parentElement: element() } : element(),
}
globalThis.location = { search: '?haze=1&province=57' }
globalThis.Option = class {
  constructor(text, value) { this.text = text; this.value = value }
}
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} })
globalThis.fetch = async path => {
  requests.push(path)
  return { ok: true, json: async () => path.endsWith('.geojson') ? geo : provinces }
}
globalThis.requestAnimationFrame = fn => { pendingFrame = fn; return 1 }
const layer = () => ({
  addTo(target) { target.addLayer?.(this); return this },
  clearLayers() { this.cleared = true },
  bindTooltip(text) { this.tooltip = text; return this },
  setTooltipContent(text) { this.tooltip = text; return this },
  setLatLng(point) { this.point = point; return this },
})
globalThis.L = {
  layerGroup: () => ({ ...layer(), addLayer: marker => markers.add(marker), removeLayer: marker => markers.delete(marker) }),
  marker: (point, options) => ({ ...layer(), point, options, getElement: element }),
  divIcon: options => options,
  circleMarker: layer,
  geoJSON: layer,
  control: () => ({ addTo() { this.node = this.onAdd() } }),
  DomUtil: { create: element },
  polyline: layer,
}
const map = {
  setView() {}, fitBounds() {}, removeLayer() {},
  latLngToContainerPoint([lat, lng]) { return { x: lng * 10000, y: lat * 10000 } },
  containerPointToLatLng([x, y]) { return [y / 10000, x / 10000] },
  getMaxZoom: () => 12,
  getZoom: () => 8,

  on(type, fn) { (mapCallbacks[type] ??= []).push(fn) },
}
const tr = (th, en) => lang === 'th' ? th : en
const coordination = {
  unfocus() {}, level: () => 'surface', sync: (data, selection) => draws.push(selection),
}
el('haze-pin-target').value = 'home'
const field = { setData(points, settings) { this.sampler = settings.sampler } }
const view = createRegionalHazeView({ map, field, windView: coordination, tr, getLang: () => lang, closeImagery() {} })
await new Promise(resolve => setImmediate(resolve))
view.update(overview)
assert.match(el('haze-place-summary').innerHTML, /Chiang Rai/)
assert.equal(el('haze-place').value, 'province:57')
assert.equal(draws.at(-1).point.mode, 'province')

view.station(report)
assert.match(el('haze-place-summary').innerHTML, /Mae Sai/)
el('haze-dataset').value = 'border'
el('haze-dataset').onchange()
el('haze-time-slider').value = '1'
el('haze-time-slider').oninput()
pendingFrame()
assert.equal(draws.at(-1).time, first)
const pin = [...markers].find(marker => marker.options?.icon?.html === '<span>A</span>')
assert.match(pin.tooltip, /2\.0 µg\/m³/)
assert.equal(field.sampler(report.lat, report.lng).value, 2, 'pin and surface both use the selected three-hour mean')

el('haze-pin-target').value = 'comparison'
el('haze-place').value = 'tachileik'
el('haze-place').onchange()
assert.equal(draws.at(-1).point.monitorId, report.id)
assert.equal(draws.at(-1).origin.zone, 'Asia/Yangon')
assert.equal(draws.at(-1).time, first)
assert.match(el('haze-timeline').innerHTML, /Tachileik/)
assert.match(el('haze-timeline').innerHTML, /shared|same/i)

mapCallbacks.click[0]({ latlng: { wrap: () => ({ lat: 20.5, lng: 99.8 }) } })
assert.equal(draws.at(-1).point.monitorId, report.id)
assert.equal(draws.at(-1).origin.lat, 20.5)
view.scenario(20.6, 99.9, 'Past detections')
assert.equal(draws.at(-1).point.monitorId, report.id)
assert.equal(draws.at(-1).origin.lat, 20.6)
assert.equal(draws.at(-1).time, first)

lang = 'th'
view.update(overview)
assert.equal(draws.at(-1).time, first)
view.setImagery(true)
assert.equal(field.sampler, null)
assert.equal(draws.at(-1).time, first)
view.setImagery(false)
assert.equal(field.sampler(report.lat, report.lng).value, 2)
instant = first + 10
view.update(overview)
assert.equal(draws.at(-1).time, next)
assert.ok(el('haze-time-status').textContent)
assert.deepEqual(requests, ['/geo/provinces.json', '/geo/province-boundaries.geojson'], 'pin, scenario, time, language and imagery changes make no evidence request')

lang = 'en'
instant = now
el('wind-origin').options = [{ value: 'custom' }]
const wind = createRegionalWindView({ map, tr, clock: time => new Date(time).toISOString(), unified: true })
const windHours = Array.from({ length: 15 }, (_, index) => ({ time: new Date(first - hour + index * hour).toISOString(),
  surface: [index, 270], aloft: null, rain_mm: 0,
}))
const windData = {
  available: true, fetched_at: new Date(now).toISOString(),
  points: [{ lat: 20, lng: 99, hours: windHours }, { lat: 21, lng: 100, hours: windHours }],
}
const context = { point: report, origin: null, time: first }
wind.sync(windData, context)
assert.match(el('wind-time-label').textContent, /21:00:00/)
assert.match(el('wind-rain').textContent, /from west toward east/)
assert.equal(el('wind-path-summary').textContent, '')
assert.equal(el('wind-scenario-time').disabled, true)
wind.sync(windData, { ...context, origin: { lat: 20.45, lng: 99.88 } })
assert.match(el('wind-path-summary').textContent, /21:00:00/)
el('wind-scenario-time').value = String(next)
el('wind-scenario-time').onchange()
assert.match(el('wind-path-summary').textContent, /00:00:00/)
assert.match(el('wind-time-label').textContent, /21:00:00/)
el('wind-scenario-time').value = 'selected'
el('wind-scenario-time').onchange()
assert.match(el('wind-path-summary').textContent, /21:00:00/)
wind.sync(windData, { ...context, time: first + 24 * hour, origin: report })
assert.equal(el('wind-reading').textContent, 'Wind unavailable')
assert.match(el('wind-path-summary').textContent, /No path drawn/)
console.log('PASS regional pin and three-hour surface, province entry, comparison, wind scenario override, age, language, imagery and local-only evidence controls')
