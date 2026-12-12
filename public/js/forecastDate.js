export function bangkokDate(now = Date.now()) {
  return new Date(now + 7 * 3_600_000).toISOString().slice(0, 10)
}

export function forecastValue(row, key, now = Date.now()) {
  return row?.forecast_base_day === bangkokDate(now) && Number.isFinite(row[key]) ? row[key] : null
}


export function availableForecastDays(forecast, targetDates, now = Date.now()) {
  return [0, 1, 2].map(index => {
    const date = bangkokDate(now + index * 86_400_000)
    return targetDates?.[index] === date && forecast?.available?.[index] === true
  })
}
