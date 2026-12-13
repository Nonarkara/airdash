function decode(body, receipt) {
  if (body?.schema_version !== 1 || body.generation !== receipt.generation
    || body.interval_hours !== 1 || body.fresh_ms !== 90 * 60_000
    || !Array.isArray(body.points) || !body.points.length) throw Error('Invalid gauge detail')
  const points = body.points.map(row => {
    if (!Array.isArray(row) || row.length !== 7) throw Error('Invalid gauge row')
    const [id, nameTh, nameEn, lat, lng, seconds, mm] = row
    if (typeof id !== 'string' || ![nameTh, nameEn].every(name => name === null || typeof name === 'string')
      || ![lat, lng, seconds, mm].every(Number.isFinite) || Math.abs(lat) > 90 || Math.abs(lng) > 180
      || mm < 0 || mm > 500) throw Error('Invalid gauge values')
    const at = Math.round(seconds * 1000)
    const iso = ms => new Date(ms).toISOString()
    return { id, name: nameEn ?? nameTh ?? id, name_th: nameTh, name_en: nameEn, lat, lng,
      observed_at: iso(at), start_at: iso(at - 3_600_000), expires_at: iso(at + body.fresh_ms),
      interval_hours: body.interval_hours, precipitation_mm: mm }
  })
  return { ...receipt, status: 'available', available: true, points }
}

export function createGaugeDetailLoader({ fetcher = fetch, onChange, onRotation }) {
  let source, generation, receipt, pending, status = null

  function update(next) {
    const token = next?.status === 'deferred' && /^[a-f0-9]{32}$/.test(next.generation) ? next.generation : null
    if (token && token === generation) return
    pending?.abort()
    pending = null
    source = next
    generation = token
    receipt = null
    status = token ? 'deferred' : null
  }

  async function open(retry = false) {
    if (!generation || pending || receipt || (status !== 'deferred' && !retry)) return
    const controller = new AbortController()
    const expected = generation
    pending = controller
    status = 'loading'
    onChange()
    try {
      const res = await fetcher('/api/region/gauges?generation=' + expected, {
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]), cache: 'no-store',
      })
      if (pending !== controller) return
      if (res.status === 409) {
        status = 'rotated'
        if (!retry) onRotation()
        return
      }
      if (!res.ok) throw Error('Gauge detail unavailable')
      const body = await res.json()
      if (pending !== controller) return
      receipt = decode(body, source)
      status = 'ready'
    } catch {
      if (pending === controller) status = 'error'
    } finally {
      if (pending === controller) {
        pending = null
        onChange()
      }
    }
  }

  return { update, open, receipt: () => receipt, status: () => status }
}
