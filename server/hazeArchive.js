import { createHash } from 'node:crypto'
import { statSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import { gzipSync, gunzipSync } from 'node:zlib'

const DAY = 86_400_000
const HOUR = DAY / 24
const MAX_BYTES = 512 * 1024 * 1024
const MAX_QUEUE = 32
const DEFAULT_DAYS = 400
const KINDS = new Set(['thailand', 'border', 'weather', 'regional_basis', 'air4thai', 'thaiwater_rain'])
const digest = value => createHash('sha256').update(value).digest('hex')

/**
 * Isolated writer for local evaluation. Created explicitly by the caller and never
 * opened by the runtime when no sink is injected. The supplied clock is UTC epoch ms.
 */
export function createHazeArchive({ path, revision, stations = [], maxBytes = MAX_BYTES, retentionDays = DEFAULT_DAYS,
  clock = Date.now } = {}) {
  if (typeof path !== 'string' || !path || path === ':memory:' || typeof revision !== 'string' || !revision
    || !Number.isSafeInteger(maxBytes) || maxBytes < 256 * 1024 || maxBytes > MAX_BYTES
    || !Number.isInteger(retentionDays) || retentionDays < 1 || retentionDays > DEFAULT_DAYS
    || !Array.isArray(stations) || stations.length > 24
    || stations.some(row => !row?.monitor || typeof row.monitor !== 'string'
      || (row.gauge != null && typeof row.gauge !== 'string'))) throw Error('Invalid haze archive configuration')
  const worker = new Worker(new URL(import.meta.url), {
    workerData: { path, revision, maxBytes, retentionDays, hazeArchiveWriter: true },
  })
  const monitors = new Set(stations.map(row => row.monitor))
  const gauges = new Set(stations.map(row => row.gauge).filter(Boolean))
  const waiting = new Map()
  let next = 0, closed = false, fault = null, dropped = 0, rejected = 0
  worker.on('message', ({ id, data, error }) => {
    const result = waiting.get(id)
    if (!result) return
    waiting.delete(id)
    if (error) {
      if (result.capture) rejected++
      result.reject(Error(error))
    } else result.resolve(data)
  })
  function fail(error) {
    fault = error
    for (const item of waiting.values()) item.reject(error)
    waiting.clear()
  }
  worker.on('error', fail)
  worker.on('exit', code => { if (code && !closed) fail(Error('Haze archive writer exited')) })

  function send(action, args, capture = false) {
    if (closed || fault) return Promise.reject(fault ?? Error('Haze archive is closed'))
    return new Promise((resolve, reject) => {
      const id = ++next
      waiting.set(id, { resolve, reject, capture })
      try { worker.postMessage({ id, action, args }) }
      catch (error) { waiting.delete(id); reject(error) }
    })
  }

  return {
    offer(kind, data) {
      if (closed || fault || waiting.size >= MAX_QUEUE || !KINDS.has(kind)) { dropped++; return false }
      send('capture', { kind, data, now: clock() }, true).catch(() => {})
      return true
    },
    eligible(kind, key) { return (kind === 'air4thai' ? monitors : gauges).has(key) },
    async stats() { return { ...await send('stats'), dropped, rejected } },
    read: filters => send('read', filters),
    prune: () => send('prune', { now: clock() }),
    async close() {
      try { if (!closed && !fault) await send('close') }
      finally { closed = true; await worker.terminate() }
    },
  }
}

function instant(value) {
  return typeof value === 'string' && /(?:Z|[+-]\d\d:\d\d)$/.test(value) ? Date.parse(value) : NaN
}

function archiveRows(kind, data) {
  if (!KINDS.has(kind)) throw Error('Unknown archive kind')
  if (kind === 'air4thai' || kind === 'thaiwater_rain') {
    const at = instant(data.observed)
    const fetched = instant(data.fetched)
    const rain = kind === 'thaiwater_rain'
    if (!Number.isFinite(at) || !Number.isFinite(fetched) || at > fetched || !Number.isFinite(data.value)
      || data.value < 0 || data.value > (rain ? 500 : 1500)) throw Error('Invalid archive observation')
    // Revision identity excludes fetch time so repeated polls preserve first availability.
    const { fetched: _poll, ...sample } = data
    const payload = { ...sample, units: rain ? 'mm' : 'µg/m³', start: rain ? at - HOUR : null,
      end: rain ? at : null, qc: 'collector-validated', temporal_support: rain ? 'preceding-hour' : 'unverified' }
    return [{ point: data.key, fetched, captured: at, payload, receipt: digest(JSON.stringify(payload)) }]
  }
  const receipt = data.receipt
  const fetched = instant(receipt?.fetched_at)
  if (!Number.isFinite(fetched)) throw Error('Invalid forecast retrieval time')
  const captured = kind === 'regional_basis' ? instant(data.available_at) : fetched
  if (captured < fetched || !Number.isFinite(captured)) throw Error('Invalid availability time')
  const frames = receipt.frames?.map(row => [row.index, instant(row.time)])
  const start = kind === 'thailand' ? instant(receipt.start_local + '+07:00') : null
  if (kind === 'thailand' ? !Number.isFinite(start) : !frames?.length || frames.length > 72
    || frames.some(([i, time], at) => !Number.isInteger(i) || !Number.isFinite(time)
      || (at && (time <= frames[at - 1][1] || i <= frames[at - 1][0])))) throw Error('Invalid archive forecast axis')
  const entries = kind === 'thailand' || kind === 'weather'
    ? Object.entries(receipt.byCode ?? {})
    : (receipt.points ?? []).map(point => [point.code ?? `${point.lat},${point.lng}`, point])
  const receiptId = digest(JSON.stringify([kind, data.request_hash ?? null, receipt]))
  if (!entries.length || entries.length > 100) throw Error('Invalid archive point count')
  return entries.map(([point, series]) => {
    const values = kind === 'thailand' ? { values: series, ...data.points?.[point] } : series
    const arrays = Object.values(values).filter(Array.isArray)
    if (!arrays.length || arrays.some(arr => arr.length > 72 || !arr.length
      || arr.some(n => n !== null && (!Number.isFinite(n) || n < 0)))) throw Error('Invalid archive forecast samples')
    const payload = { start, frames, ...values, model_run: receipt.model_run ?? null, source_schema: receipt.schema_version ?? 1,
      model: kind === 'weather' ? 'openmeteo-best-match' : 'cams_global', request_hash: data.request_hash ?? null,
      expires_at: receipt.expires_at ?? null, calibration: receipt.calibration ?? null,
      spatial_support: receipt.spatial_support ?? null, units: receipt.units ?? (kind === 'weather' ? null : { pm25: 'µg/m³' }),
      bounds: receipt.bounds ?? receipt.spatial_support?.bounds ?? null,
      grid_degrees: receipt.grid_degrees ?? receipt.spatial_support?.sampling_degrees ?? null }
    // Repeated overview builds with the same basis/window retain first availability.
    return { point, fetched, captured, payload, receipt: receiptId }
  })
}

function openWriter({ path, revision, maxBytes, retentionDays }) {
  const db = new DatabaseSync(path)
  const bytes = () => ['', '-wal', '-shm', '-journal'].reduce((n, suffix) =>
    n + (statSync(path + suffix, { throwIfNoEntry: false })?.size ?? 0), 0)
  // Reserve space for one transaction and SQLite's side files in addition to the main file page cap.
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0;
    PRAGMA max_page_count=${Math.floor(maxBytes * 0.65 / db.prepare('PRAGMA page_size').get().page_size)};
    CREATE TABLE IF NOT EXISTS capture (
      kind TEXT NOT NULL, point TEXT NOT NULL, captured INTEGER NOT NULL, fetched INTEGER NOT NULL,
      receipt TEXT NOT NULL, revision TEXT NOT NULL, body BLOB NOT NULL,
      PRIMARY KEY (kind, point, captured, fetched, receipt, revision)
    );
    CREATE INDEX IF NOT EXISTS capture_age ON capture(captured);
    CREATE INDEX IF NOT EXISTS capture_revisions ON capture(kind,point,captured,fetched);`)
  const checkpoint = () => db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
  const insert = db.prepare('INSERT OR IGNORE INTO capture VALUES(?,?,?,?,?,?,?)')
  const count = db.prepare('SELECT COUNT(*) AS count FROM capture')
  const lastSample = db.prepare(`SELECT receipt FROM capture WHERE kind=? AND point=? AND captured=?
    ORDER BY fetched DESC, rowid DESC LIMIT 1`)
  const lastBasis = db.prepare(`SELECT receipt FROM capture WHERE kind='regional_basis' AND point=?
    ORDER BY captured DESC, rowid DESC LIMIT 1`)
  const prune = now => {
    const result = db.prepare('DELETE FROM capture WHERE rowid IN (SELECT rowid FROM capture WHERE captured < ? ORDER BY captured LIMIT 256)')
      .run(now - retentionDays * DAY)
    checkpoint()
    return Number(result.changes)
  }
  let pruneDay = -1
  return {
    capture({ kind, data, now }) {
      const day = Math.floor(now / DAY)
      if (pruneDay !== day && prune(now) < 256) pruneDay = day
      const rows = archiveRows(kind, data).filter(row => row.captured >= now - retentionDays * DAY)
        .map(row => ({ ...row, body: gzipSync(JSON.stringify(row.payload)) }))
      const estimate = rows.reduce((n, row) => n + row.body.length + 512, 0)
      if (estimate > Math.min(512 * 1024, maxBytes * 0.15) || bytes() + estimate * 2 > maxBytes * 0.85) {
        throw Error('Haze archive capacity reached')
      }
      db.exec('BEGIN IMMEDIATE')
      try {
        for (const row of rows) {
          const previous = kind === 'regional_basis' ? lastBasis.get(row.point)
            : kind === 'air4thai' || kind === 'thaiwater_rain' ? lastSample.get(kind, row.point, row.captured) : null
          if (previous?.receipt !== row.receipt) insert.run(kind, row.point, row.captured, row.fetched, row.receipt, revision, row.body)
        }
        db.exec('COMMIT')
      } catch (error) { db.exec('ROLLBACK'); throw error }
      finally { checkpoint() }
      return rows.length
    },
    stats: () => ({ ...count.get(), bytes: bytes(), maxBytes, retentionDays }),
    read({ kind, point, since = 0, until = Date.now(), limit = 100 } = {}) {
      if (!KINDS.has(kind) || typeof point !== 'string' || !Number.isFinite(since) || !Number.isFinite(until)
        || !Number.isInteger(limit) || limit < 1 || limit > 1000) throw Error('Invalid archive read')
      return db.prepare(`SELECT captured,fetched,receipt,revision,body FROM capture
        WHERE kind = ? AND point = ? AND captured >= ? AND captured < ? ORDER BY captured, fetched, receipt LIMIT ?`)
        .all(kind, point, since, until, limit)
        .map(({ body, ...row }) => ({ ...row, payload: JSON.parse(gunzipSync(body)) }))
    },
    prune: ({ now }) => prune(now),
    close: () => { checkpoint(); db.close() },
  }
}

if (!isMainThread && workerData?.hazeArchiveWriter) {
  const writer = openWriter(workerData)
  parentPort.on('message', ({ id, action, args }) => {
    try { parentPort.postMessage({ id, data: writer[action](args) }) }
    catch (error) { parentPort.postMessage({ id, error: error.message }) }
  })
}
