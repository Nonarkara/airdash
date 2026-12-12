export function bangkokDate(now = Date.now()) {
  return new Date(now + 7 * 3_600_000).toISOString().slice(0, 10)
}

export function forecastValue(row, key, now = Date.now()) {
  return row?.forecast_base_day === bangkokDate(now) && Number.isFinite(row[key]) ? row[key] : null
}
