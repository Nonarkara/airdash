const indexes = new WeakMap()

export function coordinates(point) {
  const lat = point?.lat, lng = point?.lng ?? point?.lon
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180
    ? { lat, lng } : null
}

function bounds(ring) {
  const extent = [Infinity, Infinity, -Infinity, -Infinity]
  for (const [lng, lat] of ring) {
    extent[0] = Math.min(extent[0], lng)
    extent[1] = Math.min(extent[1], lat)
    extent[2] = Math.max(extent[2], lng)
    extent[3] = Math.max(extent[3], lat)
  }
  return extent
}

function contains([west, south, east, north], lng, lat) {
  return lng >= west && lng <= east && lat >= south && lat <= north
}

// Positions exactly on an edge leave the location unassigned.
function inRing(lng, lat, ring) {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [a, b] = ring[i], [c, d] = ring[j]
    if ((a !== c || b !== d) && lng >= Math.min(a, c) && lng <= Math.max(a, c) &&
        lat >= Math.min(b, d) && lat <= Math.max(b, d) &&
        Math.abs((lng - a) * (d - b) - (lat - b) * (c - a)) < 1e-12) return null
    if ((b > lat) !== (d > lat) && lng < (c - a) * (lat - b) / (d - b) + a) inside = !inside
  }
  return inside
}

function provinceIndex(geojson) {
  if (!Array.isArray(geojson?.features)) return null
  if (indexes.has(geojson)) return indexes.get(geojson)
  const cells = new Map()
  for (const { properties, geometry } of geojson.features) {
    const code = properties?.pro_code
    if (!code) continue
    const shapes = geometry?.type === 'Polygon' ? [geometry.coordinates]
      : geometry?.type === 'MultiPolygon' ? geometry.coordinates : []
    const province = { code: String(code), name: { th: properties.pro_th, en: properties.pro_en } }
    for (const rings of shapes) {
      if (rings?.[0]?.length < 4 || !rings?.[0]) continue
      const extent = bounds(rings[0]), shape = { province, rings, extent }
      for (let x = Math.floor(extent[0]); x <= Math.floor(extent[2]); x++) {
        for (let y = Math.floor(extent[1]); y <= Math.floor(extent[3]); y++) {
          const cell = x * 181 + y
          if (!cells.has(cell)) cells.set(cell, [])
          cells.get(cell).push(shape)
        }
      }
    }
  }
  indexes.set(geojson, cells)
  return cells
}

export function hazeProvince(geojson, lat, lng) {
  const shapes = provinceIndex(geojson)?.get(Math.floor(lng) * 181 + Math.floor(lat)) ?? []
  let match = null
  for (const { province, rings, extent } of shapes) {
    if (!contains(extent, lng, lat)) continue
    const outer = inRing(lng, lat, rings[0])
    if (outer === null) return null
    if (!outer) continue
    const holes = rings.slice(1).map(ring => inRing(lng, lat, ring))
    if (holes.includes(null)) return null
    if (holes.includes(true)) continue
    if (match && match.code !== province.code) return null
    match = province
  }
  return match
}
