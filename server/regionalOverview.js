import { airStationsNow } from './airStationsNow.js'
import { forecastBias } from './forecastBias.js'
import { evidence, PM_UNIT, timeRange } from './hazeEvidence.js'
import { pollutionOutlook } from './pollutionOutlook.js'
import { COUNTRIES, REGIONAL_RESOURCES, observationStatus, readSingapore, thailandRows } from './region.js'
import { regionalFires } from './regionalFires.js'
import { regionalFlood } from './regionalFlood.js'
import { dailyProvinceWeather, observedRainGauges, provinceCurrent, stationHistory } from './regionalHazeContext.js'
import { createRegionalOverviewReader } from './regionalOverviewCache.js'
import { provinceHourlyWeather, provinceHourlyWeatherEnabled } from './sources/province-hourly-weather.js'
import { regionalAQ, regionalAQEnabled } from './sources/regional-aq.js'
import { regionalWind } from './sources/regional-wind.js'
import { offerHazeCapture } from './hazeArchiveHooks.js'

function expireFeed(feed, now, dropped, reason) {
  if (!feed?.available || !(Date.parse(feed.expires_at) < now)) return feed
  return { ...feed, ...dropped, available: false, status: 'stale', reason }
}

export function createRegionalHazeOverviewReader(db, {
  singapore = readSingapore, clock = Date.now,
  border = regionalAQEnabled(), hourlyWeather = provinceHourlyWeatherEnabled(),
  hazeArchive,
} = {}) {
  const read = createRegionalOverviewReader(db, async () => {
    const sg = await singapore()
    const now = clock()
    const stations = thailandRows(airStationsNow(db), now)
    const observations = [...stations, ...sg.readings.map(row => ({
      ...row, status: observationStatus(row.observed_at, now), fetched_at: sg.fetched_at,
    }))]
    const regionalPM = regionalAQ(db, now, border)
    const { frames, points, ...regional_pm_status } = regionalPM
    const outlook = pollutionOutlook(db, forecastBias(db, { cachedOnly: true }), now)
    return {
      haze_schema_version: 1,
      generated_at: new Date(now).toISOString(), countries: COUNTRIES, resources: REGIONAL_RESOURCES,
      pollution_outlook: outlook,
      observations,
      observation_evidence: evidence({
        source_id: 'regional_reports',
        scope: 'Air4Thai station reports and Singapore NEA reporting areas',
        units: { pm25: PM_UNIT }, spatial_support: { kind: 'station-or-reporting-area', fresh_minutes: 90 },
        valid_times: timeRange(observations.map(row => new Date(row.observed_at).toISOString()).sort()),
        status: observations.some(row => row.status === 'current') ? 'available' : 'unavailable',
      }),
      singapore: { available: sg.available, fetched_at: sg.fetched_at, error: sg.error },
      regional_wind: regionalWind(db, now),
      regional_pm_status,
      ...(border && { regional_pm: regionalPM }),
      province_weather: provinceHourlyWeather(db, now, null, hourlyWeather),
      daily_weather: dailyProvinceWeather(db, now),
      province_current: provinceCurrent(db),
      rain_gauges: observedRainGauges(db, now),
      station_history: stationHistory(db, stations, now),
      fires: regionalFires(db, now),
      flood: regionalFlood(db, now),
      method: 'Partial regional overview. Native averaging periods differ. Missing data is unknown. Stale means older than 90 minutes for PM reports. No national indices are converted or blended.',
    }
  }, clock, value => value.haze_schema_version === 1
    && border === Boolean(value.regional_pm)
    && hourlyWeather === (value.province_weather?.status !== 'disabled'), hazeArchive ? overview => {
      if (overview.pollution_outlook.available) offerHazeCapture(hazeArchive, 'regional_basis', {
        receipt: overview.pollution_outlook, available_at: overview.generated_at,
      })
    } : undefined)

  async function readOverview() {
    const overview = await read()
    const now = clock()
    const { regional_pm, regional_pm_status, regional_wind, pollution_outlook, province_weather } = overview
    const observations = overview.observations.map(row => ({ ...row, status: observationStatus(row.observed_at, now) }))
    const currentReports = observations.some(row => row.status === 'current')
    return {
      ...overview, retained: Boolean(overview.overview_status), observations,
      observation_evidence: { ...overview.observation_evidence, available: currentReports,
        status: currentReports ? 'available' : 'unavailable', reason: currentReports ? null : 'no_current_reports' },
      regional_pm_status: expireFeed(regional_pm_status, now, {}, 'regional_aq_stale'),
      ...(border && { regional_pm: expireFeed(regional_pm, now, { frames: [], points: [] }, 'regional_aq_stale') }),
      regional_wind: expireFeed(regional_wind, now, { points: [] }, 'Regional hourly winds unavailable or stale'),
      pollution_outlook: expireFeed(pollution_outlook, now, { frames: [], points: [], reason_code: 'thailand_aq_stale' },
        'Hourly CAMS unavailable or older than 13 hours'),
      province_weather: expireFeed(province_weather, now, { frames: [], byCode: {} }, 'province_hourly_weather_stale'),
    }
  }
  readOverview.peek = read.peek
  return readOverview
}
