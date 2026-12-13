import { createHash } from 'node:crypto'

export const hazeRequestHash = url => createHash('sha256').update(url).digest('hex')

export function offerHazeCapture(archive, kind, data) {
  try { archive?.offer(kind, data) } catch { /* Collection stays independent of the prototype. */ }
}

export function hazeArchiveAcceptsSample(archive, kind, key) {
  try { return Boolean(archive?.eligible(kind, key)) } catch { return false }
}

export function offerHazeSample(archive, kind, station, observed, fetched, value) {
  try {
    if (value == null || !hazeArchiveAcceptsSample(archive, kind, station.station_key)) return
    const at = Date.parse(observed)
    if (!Number.isFinite(at)) return
    offerHazeCapture(archive, kind, { key: station.station_key, lat: station.lat, lng: station.lng,
      metadata_revision: hazeRequestHash(JSON.stringify(station)), observed: new Date(at).toISOString(), fetched, value })
  } catch { /* Invalid research metadata cannot block ingest. */ }
}
