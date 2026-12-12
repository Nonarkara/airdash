// Coalesce refreshes and retain the generation and transport of the accepted body.
export function createLiveReader({ url, timeout, generation, accepts, paint, status = () => {} }) {
  let inFlight
  let accepted
  let acceptedTime = -Infinity
  let mode
  function refresh() {
    if (inFlight) return inFlight
    inFlight = read().finally(() => { inFlight = null })
    return inFlight
  }
  async function read() {
    try {
      const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(timeout) })
      if (!response.ok) throw new Error(`${url} returned HTTP ${response.status}`)
      const body = await response.json()
      const time = Date.parse(generation(body))
      if (!accepts(body) || !Number.isFinite(time)) throw new Error(`Invalid response from ${url}`)
      const nextMode = response.headers.get('x-airdash-data-mode') === 'edge-cache' ? 'mirror' : 'origin'
      if (time < acceptedTime || (time === acceptedTime && mode === 'origin' && nextMode === 'mirror')) {
        status('retained')
        return { time: acceptedTime, mode: 'retained' }
      }
      mode = nextMode
      status(mode)
      if (time > acceptedTime) {
        accepted = body
        acceptedTime = time
        paint(accepted)
      }
      return { time: acceptedTime, mode }
    } catch (error) {
      status(accepted ? 'retained' : 'unavailable')
      throw error
    }
  }
  return { refresh }
}

export function snapshotResponse(body) {
  return Array.isArray(body?.risk?.provinces)
}
