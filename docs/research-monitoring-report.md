# AirDash monitoring report

The December 2026 edition covers **16 July through 11 December 2026** in Bangkok time. It uses the local SQLite backup completed on 12 December. The report includes measured Air4Thai PM2.5 and recorded ingestion outcomes for five feeds. It publishes aggregate counts and distributions.

## What the charts mean

- **Air quality** compares the same 103 stations in each of six displayed periods. Four periods are full calendar months. July and December are partial. The median of each station's period mean rose from 10.31 µg/m³ in August to 18.00 µg/m³ in November. The range shows the middle half of station means. It describes variation between stations.
- **Network coverage** counts Air4Thai sites with at least one valid hourly value that day and highlights those with 18 or more. Each station-hour contributes once. The chart includes all reporting stations, including stations outside the matched group.
- **Ingestion** counts recorded successful runs, failures and successful runs with new rows from September 13 onward. It describes logged collection attempts and has no denominator for unrecorded runs. The counts cannot establish uninterrupted operation or current provider freshness.
- **Geographic limits.** Central and West contribute 74 of the 103 stations in the comparison. East contributes one. These are equally weighted station summaries, with no adjustment for population or station siting. The window covers part of one year and supports no long-term trend or source attribution.

## Reproducing the edition

Run the builder against the corresponding dated backup or a separately verified copy. It opens SQLite read-only, writes only the two specified aggregate files, and queries no subscriber, chat or account tables. Inputs are dates in YYYY-MM-DD format, with an exclusive end date.

```sh
node scripts/build-research-report.mjs /path/to/airdash-20261212-0317.db 2026-07-16 2026-12-12 2026-09-13 2026-12-12 public/reports/operations-2026-12
node scripts/test-research-report.mjs
```

The builder averages valid raw values within each station-hour and prefers that result if an hourly rollup also exists. It uses the rollup otherwise. It averages hours into a station-day if 18 hours are present, then averages those station-days into a station-period mean. A station must qualify on at least 75% of days in **each** displayed period. Percentiles are interpolated across the resulting station means. Regions follow AirDash's existing province-code groupings.

The JSON preserves daily network coverage and monthly ingestion totals. The CSV contains monthly observation aggregates and the regional percentile series. To publish a new edition, give it a new dated basename and update the report link in the Research UI. This design keeps historical summaries off the request-time database path and preserves a record of each edition.
