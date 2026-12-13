import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { performance } from 'node:perf_hooks'
import { createHazeArchive } from '../server/hazeArchive.js'
import { allProvinces } from '../server/provinces.js'
import { REGIONAL_AQ_POINTS } from '../server/sources/regional-aq.js'

const H = 3_600_000, D = 24 * H
const days = Number(process.argv[2] ?? 7)
if (!Number.isInteger(days) || days < 1 || days > 40) throw Error('Sample days must be between 1 and 40')
const dir = await mkdtemp(join(tmpdir(), 'haze-archive-bench-'))
let time = Date.parse('2026-12-01T00:00:00Z')
const clock = () => time
const iso = ms => new Date(ms).toISOString()
const provinces = allProvinces()
const stations = Array.from({ length: 24 }, (_, i) => ({ monitor: 'monitor-' + i, gauge: 'gauge-' + i }))
const archive = createHazeArchive({ path: join(dir, 'capacity.db'), revision: 'seeded-fixture',
  clock, stations })
let seed = 92837
const random = max => Math.round(((seed = Math.imul(1_664_525, seed) + 1_013_904_223 | 0) >>> 0) / 2 ** 32 * max * 100) / 100
const values = (count, max) => Array.from({ length: count }, () => random(max))
const frames = length => Array.from({ length }, (_, index) => ({ index, time: iso(time + index * H) }))
const history = []
const start = performance.now()
try {
  for (let day = 0; day < days; day++) {
    for (let h = 0; h < 24; h++, time += H) {
      if (h % 6 === 0) {
        const fetched_at = iso(time)
        const byCode = Object.fromEntries(provinces.map(p => [p.province_code, values(72, 200)]))
        archive.offer('thailand', { receipt: { fetched_at, start_local: iso(time + 7 * H).slice(0, 16), byCode } })
        archive.offer('regional_basis', { receipt: { fetched_at, frames: frames(49),
          points: provinces.map(p => ({ code: p.province_code, lat: p.lat, lng: p.lng,
            raw_values: byCode[p.province_code], values: byCode[p.province_code].map(n => n * 1.2),
            bias_scope: 'synthetic', bias_ratio: 1.2, bias_pair_days: 14 })) }, available_at: iso(time) })
        archive.offer('weather', { receipt: { fetched_at, frames: frames(72),
          byCode: Object.fromEntries(provinces.map(p => [p.province_code, {
            lat: p.lat, lng: p.lng, precipitation_mm: values(72, 30), precipitation_probability: values(72, 100),
            wind_speed_10m: values(72, 50), wind_direction_10m: values(72, 360),
          }])) } })
      }
      if (h % 12 === 0) archive.offer('border', { receipt: { fetched_at: iso(time), frames: frames(66),
        points: REGIONAL_AQ_POINTS.map(p => ({ ...p, values: values(66, 200) })) } })
      for (const { monitor, gauge } of stations) {
        for (const [kind, key, max] of [['air4thai', monitor, 200], ['thaiwater_rain', gauge, 50]]) {
          assert.ok(archive.offer(kind, { key, lat: 13, lng: 100, metadata_revision: 'fixture',
            observed: iso(time - H), fetched: iso(time), value: random(max) }))
        }
        if (monitor === stations[11].monitor) await archive.stats()
      }
      const stats = await archive.stats()
      assert.equal(stats.rejected, 0)
    }
    history.push({ day: day + 1, ...await archive.stats() })
  }
  const perDay = Math.ceil((history.at(-1).bytes - (history[0]?.bytes ?? 0)) / Math.max(1, days - 1))
  const projected = days === 1 ? history[0].bytes * 400 : history[0].bytes + 399 * perDay
  console.log(JSON.stringify({ evidence: 'simulated', days, history, perDay, projected_400_days_bytes: projected,
    elapsed_ms: Math.round(performance.now() - start),
    within_prototype_page_budget: projected <= 0.65 * history[0].maxBytes,
    interpretation: 'Measured page growth at fixed synthetic cadence, including WAL/SHM after checkpoint. Corrections, downtime and backups require separate estimates.' }, null, 2))
} finally {
  await archive.close()
  await rm(dir, { recursive: true, force: true })
}
