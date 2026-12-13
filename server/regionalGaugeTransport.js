import { createHash } from 'node:crypto'
import { prebuild } from './http.js'
import { AIR_OBSERVATION_WINDOW_MS } from './observationCoverage.js'

export const HAZE_REGION_VIEW = 'haze-v1'
export const validGaugeGeneration = token => typeof token === 'string' && /^[a-f0-9]{32}$/.test(token)

export function createRegionalGaugeTransport(peek) {
  let cached
  let cachedSummary

  function entry(overview) {
    const gauge = overview?.rain_gauges
    if (!gauge?.available || !gauge.points?.length) return null
    if (cached?.gauge === gauge && cached.generated === overview.generated_at) return cached
    const { points, ...metadata } = gauge
    const rows = points.map(row => [row.id, row.name_th, row.name_en, row.lat, row.lng,
      Date.parse(row.observed_at) / 1000, row.precipitation_mm])
    const generation = createHash('sha256').update(JSON.stringify([1, overview.generated_at, rows]))
      .digest('hex').slice(0, 32)
    cached = { gauge, generated: overview.generated_at, generation, rows, metadata }
    return cached
  }

  function summary(overview) {
    const current = entry(overview)
    if (!current) return overview
    return { ...overview, rain_gauges: { ...current.metadata, status: 'deferred',
      available: false, generation: current.generation } }
  }

  return {
    summary,
    encodedSummary(overview) {
      // The raw overview's fire object stays shared within a generation.
      // Only retained status, reports and the independently expiring feeds
      // are recalculated by the reader between cache rebuilds.
      const lifecycle = JSON.stringify([
        overview.overview_status, overview.regional_pm_status?.status, overview.regional_pm?.status,
        overview.regional_wind?.status, overview.pollution_outlook?.status, overview.province_weather?.status,
        overview.observations.map(row => row.status),
      ])
      if (cachedSummary?.source === overview.fires && cachedSummary.generated === overview.generated_at
        && cachedSummary.gauge === overview.rain_gauges && cachedSummary.lifecycle === lifecycle) {
        return cachedSummary.body
      }
      const body = prebuild(summary(overview))
      cachedSummary = { source: overview.fires, generated: overview.generated_at, gauge: overview.rain_gauges, lifecycle, body }
      return body
    },
    detail(generation) {
      const current = entry(peek())
      if (!current || current.generation !== generation) return null
      current.body ??= prebuild({ schema_version: 1, generation, points: current.rows,
        interval_hours: 1, fresh_ms: AIR_OBSERVATION_WINDOW_MS })
      return current.body
    },
  }
}
