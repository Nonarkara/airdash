import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { renderTimeOfDay, renderTomorrowOutlook, nextBlocks } from '../public/js/panels/citizenLife.js'
import { availableForecastDays } from '../public/js/forecastDate.js'

const citizenLife = new URL('../public/js/panels/citizenLife.js', import.meta.url)
const statePath = readFileSync(citizenLife, 'utf8').match(/from '([\w./?=-]+state\.js\?v=[\d.]+)'/)[1]
const { store } = await import(new URL(statePath, citizenLife))
globalThis.L = { latLngBounds: (...points) => points }
const { renderDailyWatchForecast } = await import('../public/js/panels/forecast.js')

const hour = 3600000
const asOf = Date.parse('2026-12-12T16:40:00Z')
const start = Date.parse('2026-12-12T14:00:00Z')
const first = Date.parse('2026-12-12T18:00:00Z')
const values = [500, 500, 500, 500, 0, 0, 0, 30, null, 40, 37.3, 37.5, 37.7]
const frames = values.map((_, index) => ({ index, time: new Date(start + index * hour).toISOString() })).slice(4)
const blocks = nextBlocks(values, null, asOf, frames)
assert.equal(blocks.length, 7)
assert.deepEqual(blocks.slice(0, 3).map(block => block.startMs), [first, first + 3 * hour, first + 6 * hour])
assert.deepEqual(blocks.slice(0, 3).map(block => block.pm?.value ?? null), [0, null, 37.5])
assert.equal(blocks[2].elevated, true)
assert.equal(blocks[3].pm, null)
assert.deepEqual(nextBlocks(values, '2026-12-12T21:00', asOf), blocks)
assert.equal(nextBlocks(values, '2026-12-12T21:00', asOf, [frames[0], ...frames])[0].pm, null, 'duplicate timestamp cannot supply an interval')
const dates = ['2026-12-12', '2026-12-13', '2026-12-14']
assert.deepEqual(availableForecastDays({ available: [true, false, true] }, dates, asOf), [true, false, true])
assert.deepEqual(availableForecastDays({ available: [true, true, true] }, dates, asOf + hour), [false, false, false], 'Bangkok midnight invalidates the old horizon')

class FakeElement {
  constructor(tag) { this.tag = tag; this.nodeType = 1; this.attributes = {}; this.children = [] }
  addEventListener() {}
  setAttribute(name, value) { this.attributes[name] = value }
  append(child) { this.children.push(child) }
}
globalThis.document = {
  createElement: tag => new FakeElement(tag),
  createTextNode: data => ({ nodeType: 3, data: String(data) }),
}
function allText(node) {
  if (Array.isArray(node)) return node.map(allText).join(' ')
  if (node.nodeType === 3) return node.data
  return node.children.map(allText).join(' ')
}
function one(node, condition) {
  if (condition(node)) return node
  for (const child of node.children ?? []) {
    const match = one(child, condition)
    if (match) return match
  }
}

let clock = asOf
Date.now = () => clock
const row = {
  code: '57', name_en: 'Chiang Rai', name_th: 'เชียงราย',
  forecast: { available: [true, false, true], pm25_d0: 19, pm25_d1: 900, pm25_d2: 41, prob_d0: 0, prob_d1: 99, prob_d2: 28 },
  scores: { now: 10, p24h: 10, p48h: 99, p72h: 69, band: 'normal', b24h: 'normal', b48h: 'high', b72h: 'elevated' },
  delta: 59,
}
const payload = {
  target_dates: dates, provinces: [row], escalators: [row],
  hourly: { available: true, values, frames, fetched_at: new Date(asOf).toISOString(), bias_scope: 'national' },
}
globalThis.fetch = async url => {
  assert.equal(url, '/api/forecast?code=57')
  return { ok: true, json: async () => payload }
}
store.lang = 'en'
const province = { code: '57' }
let tod = await renderTimeOfDay(province)
assert.match(allText(tod), /13 Dec 01:00–04:00 0/)
assert.match(allText(tod), /13 Dec 04:00–07:00 Missing/)
assert.match(allText(tod), /national adjustment/)
assert.doesNotMatch(allText(tod), /best|worst/i)
assert.equal(one(tod, node => node.tag === 'a').attributes.href, '/region.html?haze=1&province=57')

let tomorrow = await renderTomorrowOutlook(province)
assert.match(allText(tomorrow), /Higher watch score the day after tomorrow/)
assert.match(allText(tomorrow), /Daily heuristic score with a forecast rain adjustment/)
assert.equal(one(tomorrow, node => node.tag === 'time').attributes.datetime, '2026-12-14')
let daily = allText(renderDailyWatchForecast(payload, asOf))
assert.match(daily, /Daily heuristic score with a forecast rain adjustment/)
assert.match(daily, /CAMS PM2.5 19 → 41 µg\/m³/)
assert.doesNotMatch(daily, /900|99%|CAMS minus/)
assert.match(allText(renderDailyWatchForecast({ ...payload, target_dates: ['2026-12-12', '2026-12-13', '2026-12-15'] }, asOf)), /Insufficient model coverage/)

store.lang = 'th'
tod = await renderTimeOfDay(province)
assert.match(allText(tod), /ฝุ่นใน 24 ชม./)
assert.match(allText(tod), /ข้อมูลขาด/)
tomorrow = await renderTomorrowOutlook(province)
assert.match(allText(tomorrow), /มะรืนนี้คะแนนเฝ้าระวังสูงขึ้น/)
daily = allText(renderDailyWatchForecast(payload, asOf))
assert.match(daily, /คะแนนคัดกรองรายวันปรับตามผลของฝนที่คาดไว้/)

clock = asOf + hour
assert.equal(await renderTomorrowOutlook(province), null, 'yesterday’s dated watch scores cannot reappear after midnight')
clock = asOf + 13 * hour + 1
assert.match(allText(await renderTimeOfDay(province)), /หมดอายุ/)
console.log('PASS shared complete province blocks, zero and gaps, bilingual My Area, Bangkok date gates and daily watch-score labels')
