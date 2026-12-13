import assert from 'node:assert/strict'
import { cp, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { createHazeArchive } from '../server/hazeArchive.js'
import { offerHazeSample } from '../server/hazeArchiveHooks.js'
import { exportReplay } from './export-haze-replay.mjs'
import { replayHaze } from './replay-haze.mjs'

const dir = await mkdtemp(join(tmpdir(), 'haze-replay-'))
const HOUR = 3_600_000, DAY = 24 * HOUR
const start = Date.parse('2026-12-12T00:00:00Z')
const at = n => new Date(start + n * HOUR).toISOString()
let now = start
const path = join(dir, 'study.db')
const options = { revision: 'test', retentionDays: 2, stations: [{ monitor: 'a', gauge: 'r' }], clock: () => now }
let archive
try {
  archive = createHazeArchive({ path, ...options })
  const station = { station_key: 'a', lat: 20.5, lng: 99.5 }
  assert.equal(archive.eligible('air4thai', 'b'), false)
  offerHazeSample(archive, 'air4thai', station, at(-1), at(0), 32)
  offerHazeSample(archive, 'air4thai', station, at(-1), at(1), 32)
  offerHazeSample(archive, 'air4thai', station, at(-1), at(2), 42)
  offerHazeSample(archive, 'air4thai', station, at(-1), at(3), 32)
  offerHazeSample(archive, 'thaiwater_rain', { ...station, station_key: 'r' }, at(1), at(1), 0)
  const sample = await archive.read({ kind: 'air4thai', point: 'a', until: start })
  assert.deepEqual(sample.map(row => row.payload.value), [32, 42, 32])
  assert.equal(sample[0].fetched, start)
  assert.equal(sample[0].payload.temporal_support, 'unverified')
  assert.equal(sample[0].payload.start, null)
  const rain = await archive.read({ kind: 'thaiwater_rain', point: 'r', until: start + 2 * HOUR })
  assert.equal(rain[0].payload.value, 0)
  assert.equal(rain[0].payload.end - rain[0].payload.start, HOUR)
  const latLngs = [[20, 99], [20, 100], [21, 99], [21, 100]]
  const receipt = { fetched_at: at(0), bounds: { south: 20, north: 21, west: 99, east: 100 }, grid_degrees: 1,
    frames: [0, 1, 2].map(i => ({ time: at(i), index: i })),
    points: latLngs.map(([lat, lng]) => ({ lat, lng, values: [30, 50, null] })) }
  assert.ok(archive.offer('border', { receipt }))
  assert.ok(archive.offer('border', { receipt }))
  const stats = await archive.stats()
  assert.equal(stats.count, 8)
  assert.equal(stats.rejected, 0)
  const rows = []
  for (const coords of latLngs) for (const row of await archive.read({ kind: 'border', point: coords.join(','), until: start + HOUR })) {
    rows.push({ ...row, kind: 'border' })
  }
  rows.push({ ...rain[0], kind: 'thaiwater_rain', point: 'r' })
  const manifest = { schema_version: 1, study_id: 'synthetic-schema-check', evaluation_start: at(0), evaluation_end: at(2),
    stations: [{ station_id: 'a', dataset: 'border', lat: station.lat, lng: station.lng, gauge_id: 'r', cluster_id: 'one',
      averaging_hours: 1, reference_role: 'held_out', observation_source: 'test-reference',
      independence_evidence: 'fixture independence', temporal_evidence: 'fixture timing', reuse_evidence: 'fixture rights' }] }
  const observations = [{ station_id: 'a', source: 'test-reference', temporal_support: 'interval_mean',
    averaging_hours: 1, qc: 'valid', value: 39, start_at: at(0), end_at: at(1), available_at: at(1) }]
  const replay = exportReplay({ rows, manifest, observations })
  assert.deepEqual(replay.forecasts.map(row => row.raw), [40, null])
  assert.equal(replay.observations[0].precipitation_mm, 0)
  assert.equal(replayHaze(replay).totals.raw.mae, 1)
  assert.equal(replayHaze({ ...replay, manifest: undefined }).status, 'insufficient-paired-evidence')
  assert.equal(replayHaze({ ...replay, observations: observations.map(row => ({ ...row, temporal_support: 'unverified' })) }).totals.raw.count, 0)
  assert.equal(replayHaze(replay).totals.adjusted.count, 0)
  assert.equal(replayHaze(replay).totals.persistence.count, 0, 'observed values available after issue cannot become persistence')
  await archive.close()
  const backup = join(dir, 'restore.db')
  await cp(path, backup)
  archive = createHazeArchive({ path: backup, ...options })
  assert.deepEqual(await archive.read({ kind: 'air4thai', point: 'a', until: start }), sample)
  now += 3 * DAY
  assert.equal(await archive.prune(), 8)
  assert.equal((await archive.stats()).count, 0)
  await archive.close()
  archive = createHazeArchive({ path: join(dir, 'capped.db'), ...options, maxBytes: 256 * 1024 })
  archive.offer('border', { receipt: { ...receipt, points: receipt.points.map(row => ({ ...row, invalid: 'x' })) } })
  archive.offer('border', { receipt: { ...receipt, fetched_at: 'bad' } })
  const projected = gzipSync(JSON.stringify(Array.from({ length: 72 }, (_, i) => 103 * Math.sin(i ** 2) + 104))).length
  assert.ok(projected > 500)
  assert.ok((await archive.stats()).rejected >= 1)
  console.log('PASS disposable capture, revision deduplication, retained zero rain, matching gates, private restore and bounded prune')
} finally {
  await archive?.close()
  await rm(dir, { recursive: true, force: true })
}
