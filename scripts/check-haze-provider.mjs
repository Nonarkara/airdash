import { createHash } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { allProvinces } from '../server/provinces.js'
import { matchesWeatherLocation, provinceWeatherUrl } from '../server/sources/openmeteo.js'
import { parseProvinceHourlyWeather } from '../server/sources/province-hourly-weather.js'
import { parseRegionalAQ, regionalAQUrl, REGIONAL_AQ_POINTS } from '../server/sources/regional-aq.js'

const provinces = allProvinces()
const feeds = {
  border: { url: regionalAQUrl, origin: 'https://air-quality-api.open-meteo.com',
    count: REGIONAL_AQ_POINTS.length, parse: (data, start, end) => parseRegionalAQ(data, new Date(end).toISOString()) },
  weather: { url: () => provinceWeatherUrl(provinces, true), origin: 'https://api.open-meteo.com',
    count: provinces.length, parse: (data, start, end) => {
      if (!Array.isArray(data) || data.length !== provinces.length
        || !data.every((row, i) => matchesWeatherLocation(row, provinces[i], i)
          && Array.isArray(row.daily?.time) && row.current)) throw Error('Unexpected daily or location contract')
      return parseProvinceHourlyWeather(data, provinces, start, end)
    } },
}

export function providerContract(feed) {
  if (!Object.hasOwn(feeds, feed)) throw Error('Select border or weather')
  const { url, origin, count } = feeds[feed]
  const request = url()
  if (request.origin !== origin || request.username || request.password || request.searchParams.has('apikey')) {
    throw Error('Unexpected provider destination')
  }
  return { origin, path: request.pathname, count,
    schema_hash: createHash('sha256').update(request.href).digest('hex') }
}

// Inject exactly one transport. The CLI describes contracts without doing I/O to providers.
export async function probeHazeProvider(feed, {
  transport, clock = Date.now, approvedHash, fixture = true,
} = {}) {
  const contract = providerContract(feed)
  if (typeof transport !== 'function' || approvedHash !== contract.schema_hash) throw Error('Probe contract approval required')
  const requested = clock()
  const summary = { ...contract, evidence: fixture ? 'synthetic' : 'provider', requested_at: new Date(requested).toISOString() }
  try {
    const res = await transport(feeds[feed].url().href, {
      method: 'GET', redirect: 'error', signal: AbortSignal.timeout(65_000),
      headers: { accept: 'application/json' },
    })
    summary.http_status = res.status
    summary.retry_after = /^\d{1,6}$/.test(res.headers?.get('retry-after') ?? '') ? Number(res.headers.get('retry-after')) : null
    if (!res.ok) return { ...summary, elapsed_ms: clock() - requested, status: 'http_error' }
    const body = await res.text()
    const ended = clock()
    summary.elapsed_ms = ended - requested
    summary.bytes = Buffer.byteLength(body)
    if (summary.bytes > 4 * 1024 * 1024) return { ...summary, status: 'response_too_large' }
    const data = JSON.parse(body)
    if (data?.error) return { ...summary, status: 'provider_error' }
    const receipt = feeds[feed].parse(data, requested, ended)
    if (!receipt) return { ...summary, status: 'contract_failed' }
    return { ...summary, status: receipt.partial ? 'partial' : 'shape_pass',
      received_at: new Date(ended).toISOString(), frames: receipt.frames.length,
      from: receipt.frames[0]?.time, through: receipt.frames.at(-1)?.time,
      points: receipt.points?.length ?? Object.keys(receipt.byCode).length,
      utc_offset_seconds: data[0].utc_offset_seconds,
      max_coordinate_offset: Math.max(...data.map((row, i) => {
        const point = feed === 'border' ? REGIONAL_AQ_POINTS[i] : provinces[i]
        return Math.max(Math.abs(row.latitude - point.lat), Math.abs(row.longitude - point.lng))
      })),
      units: Object.fromEntries(Object.entries(data[0].hourly_units ?? {})
        .filter(([, unit]) => ['unixtime', 'iso8601', 'µg/m³', 'μg/m³', 'mm', '%', 'km/h', '°'].includes(unit))),
    }
  } catch {
    return { ...summary, elapsed_ms: clock() - requested, status: 'transport_or_contract_error' }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify({ status: 'offline', contracts: Object.keys(feeds).map(feed => ({ feed, ...providerContract(feed) })) }, null, 2))
}
