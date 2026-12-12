import assert from 'node:assert/strict'
import { mock } from 'node:test'
import { openDb } from '../server/db.js'
import { createRisk } from '../server/risk.js'
import { createScience } from '../server/science.js'
import { CONFIG } from '../server/config.js'

const now = Date.parse('2026-12-12T17:02:00Z')
mock.timers.enable({ apis: ['Date'], now })
const db = openDb(':memory:')
function measure(source, code, metric, value, minutes, key = code) {
  const station_key = source === 'gistda_pm25' ? 'pv_' + key : key
  db.upsertStation({ source, station_key, province_code: code, province_th: code, province_en: code,
    name_th: key, name_en: key, now: new Date().toISOString() })
  db.insertReading({ source, station_key, metric, value,
    obs_time: new Date(now + (420 + minutes) * 60_000).toISOString().slice(0, 16),
    fetched_at: new Date().toISOString() })
}
const sat = (code, value, minutes) => measure('gistda_pm25', code, 'pm25', value, minutes)
const ground = (code, value, minutes, key) => measure('air4thai', code, 'pm25', value, minutes, key)
measure('gistda_pm25', '10', 'pm25_avg24h', 82, -60)
sat('50', 85, -720)
sat('51', 61, -120)
measure('gistda_pm25', '51', 'pm25_avg24h', 83, -5)
ground('52', 18, -120)
sat('52', 31, -10)
ground('53', 27, -40, 'winning-monitor')
ground('53', 17, -1, 'newer-monitor')
sat('53', 55, -2)
ground('54', 99, 30)
sat('54', 12, -10)

const risk = JSON.parse(JSON.stringify(createRisk(db).get()))
const science = JSON.parse(JSON.stringify(createScience({ db, CONFIG }).get()))
const province = (code) => risk.provinces.find((p) => p.province_code === code)
const scienceRow = (code) => science.provinces.find((p) => p.code === code)
assert.equal(province('10').pm25, null, '24-hour average must not occupy the reported PM column')
assert.equal(province('10').pm25_average_24h.value, 82)
assert.equal(scienceRow('10').pm25_current, null)
assert.equal(scienceRow('10').pm25_source, null)
assert.equal(province('50').pm25, 85)
assert.equal(province('50').pm25_current, null)
assert.equal(province('50').card.head_en, 'Current PM2.5 unavailable')
assert.equal(province('51').pm25_observed_at, '2026-12-12T15:02:00.000Z')
assert.equal(scienceRow('51').pm25_observed_at, '2026-12-12T15:02:00.000Z')
assert.equal(scienceRow('51').pm25_average_24h.observed_at, '2026-12-12T16:57:00.000Z')
for (const [code, value, source, at] of [
  ['52', 31, 'gistda', '2026-12-12T16:52:00.000Z'],
  ['53', 27, 'air4thai', '2026-12-12T16:22:00.000Z'],
  ['54', 12, 'gistda', '2026-12-12T16:52:00.000Z'],
]) {
  for (const row of [province(code), scienceRow(code)]) {
    assert.deepEqual(row.pm25_current, { value, source, observed_at: at, averaging_hours: source === 'gistda' ? 1 : null })
  }
}
assert.equal(risk.national.worstCurrentPm25.ug, 31)
assert.equal(science.national.pm25_current.observed_at, '2026-12-12T16:22:00.000Z')
mock.timers.reset()
console.log('PASS serialized national and local readings expose real age, source and measurement period')
