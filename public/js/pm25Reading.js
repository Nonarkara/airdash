import { tr } from './i18n.js?v=2.4.144'

const CURRENT_MS = 90 * 60_000
const FUTURE_SLACK_MS = 5 * 60_000

export function currentPmReading(row, now = Date.now()) {
  const reading = row?.pm25_current
  const age = now - Date.parse(reading?.observed_at ?? '')
  return Number.isFinite(reading?.value) && reading.value >= 0 && reading.averaging_hours !== 24 && age >= -FUTURE_SLACK_MS && age <= CURRENT_MS
    ? { ...reading, current: true } : null
}

/** Old responses can show a reported value with unknown age. */
export function displayPmReading(row, now = Date.now()) {
  const current = currentPmReading(row, now)
  if (current) return current
  const observed_at = row?.pm25_observed_at ?? null
  const age = now - Date.parse(observed_at ?? '')
  if (!Number.isFinite(row?.pm25) || row.pm25 < 0 || age < -FUTURE_SLACK_MS) return null
  return { value: row.pm25, observed_at, source: row.pm25_source,
    averaging_hours: row.pm25_averaging_hours, current: false }
}

export function pmReadingLabel(reading, now = Date.now()) {
  if (!reading) return tr('ไม่มีค่าฝุ่น PM2.5', 'PM2.5 unavailable')
  const time = Date.parse(reading.observed_at ?? '')
  const mins = Math.max(0, Math.floor((now - time) / 60_000))
  const age = !Number.isFinite(time) ? tr('ไม่ทราบเวลาที่วัด', 'reading time unknown')
    : mins < 1 ? tr('ไม่ถึง 1 นาที', '<1 min ago')
    : mins < 60 ? tr(`${mins} นาทีที่แล้ว`, `${mins} min ago`)
    : tr(`${Math.floor(mins / 60)} ชม.ที่แล้ว`, `${Math.floor(mins / 60)} h ago`)
  const source = reading.source === 'air4thai' ? 'Air4Thai'
    : reading.source === 'aggregate' ? tr('เฉลี่ยพื้นที่ที่มีรายงาน', 'mean of reporting areas')
    : /gistda/.test(reading.source ?? '') ? tr('ค่าประมาณ GISTDA', 'GISTDA estimate') : null
  return [reading.current ? null : tr('ค่าที่รายงานล่าสุด', 'Last reported'), source,
    reading.averaging_hours ? tr(`${reading.averaging_hours} ชม.`, `${reading.averaging_hours} h`) : null,
    reading.source === 'aggregate' ? tr('ข้อมูลเก่าสุด', 'oldest reading') + ' ' + age : age]
    .filter(Boolean).join(' · ')
}

function stationObservation(station) {
  const raw = station?.pm25_time
  const local = typeof raw === 'string' ? raw.replace(' ', 'T') : null
  const observed_at = local && (/(?:Z|[+-]\d{2}:\d{2})$/i.test(local) ? local : local + '+07:00')
  return { value: station?.pm25, observed_at, source: 'air4thai' }
}

/** Station snapshots also carry a separate time for their AQI and other metrics. */
export function currentStationPmReading(station, now = Date.now()) {
  return currentPmReading({ pm25_current: stationObservation(station) }, now)
}

export function displayStationPmReading(station, now = Date.now()) {
  const reading = stationObservation(station)
  return displayPmReading({
    pm25: reading.value, pm25_observed_at: reading.observed_at, pm25_source: reading.source, pm25_current: reading,
  }, now)
}
