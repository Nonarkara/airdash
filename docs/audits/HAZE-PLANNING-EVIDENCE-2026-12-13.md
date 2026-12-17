# What the haze planner has to explain

These are historical examples for [the proposed work](HAZE-PLANNING-2026-12-13.md). They use the read-only AirDash backup `data/backups/airdash-20261212-0317.db` and a reference clock of **12 December 2026, 03:17 ICT**. They are neither current conditions nor a test of forecast accuracy. Use synthetic equivalents in public test fixtures. Keep the database private.

## A person at the border

The first screen should answer a question a resident can act on. Here is the proposed reading order when wind has expired.

> **Mae Sai Health Office · 03:00 ICT**
>
> **35.1 µg/m³ PM2.5** · Air4Thai station 73t
>
> Little change since midnight. The Chiang Rai forecast covers a wider area. Check this station again before going out.
>
> **Regional wind unavailable** · Last retrieved yesterday at 13:22 ICT. We can’t assess transport across the border from this forecast.

The last four PM readings were 35.2, 35.0, 35.0 and 35.1. Chiang Rai station 57t read 29.6 and Wiang station o68 read 25.1 at 03:00. Their approximate distances from 73t were 58 and 57 km. Selecting any of these stations must show its own reading. The Chiang Rai CAMS sample is approximately 65 km from 73t. Connecting the station and model with one continuous line would imply an abrupt local fall that neither series established.

**Switch to Mae Sot.** Station 76t last reported 33.7 at 17:00 the previous day. The nearest time-eligible Air4Thai reading in this backup was over 100 km away. Show a gap in the observed layer, an optional last report with its date, and a separately labelled model view when supported. Selecting a point just over the border must never inherit a Thai station as its local reading.

**Switch to central Bangkok.** Samyan Mitrtown reported 63.2 and Bangrak Lovely Plaza reported 48.3 at 03:00, less than a kilometre apart. A map tap between them should reveal which values support an estimate. A regional model pixel cannot resolve that difference.

## When a lower period is followed by a rebound

The table sketches what the time control should communicate. This is the **raw Bangkok province CAMS sample**, retrieved at 02:24 ICT, in µg/m³. Each bar represents the arithmetic mean of three complete hourly slots, rounded for display. These are model values for a broad area. Their scale is about 2.5 µg/m³ per bar character. The example runs from the first full block after the snapshot through the next morning.

| ICT, start inclusive | Model mean | Relative concentration |
|---|---:|:---|
| 12 Dec 04:00–07:00 | 35.3 | `██████████████` |
| 07:00–10:00 | 43.3 | `█████████████████` |
| 10:00–13:00 | 27.1 | `███████████` |
| 13:00–16:00 | 17.2 | `███████` |
| 16:00–19:00 | 22.1 | `█████████` |
| 19:00–22:00 | 39.4 | `████████████████` |
| 22:00–01:00 next day | 46.2 | `██████████████████` |
| 13 Dec 01:00–04:00 | 51.1 | `████████████████████` |
| 04:00–07:00 | 48.9 | `████████████████████` |
| 07:00–10:00 | 34.4 | `██████████████` |

**A useful reading of the model**

“The model shows lower PM this afternoon, then a rise from around 19:00 through the night. If your plans are flexible, compare the afternoon with the evening and recheck nearby monitors before leaving.”

This comparison describes the shape of one raw model series. A station-adjusted series must calculate its own windows. Show the rebound even if the person initially asks only for the lowest period. For one missing block, break the graph and stop any continuous duration at the gap. For a high final block, explicitly say when the forecast ends.

## Why coverage changes the design

| Check on the backup | Finding | What Sol should test |
|---|---|---|
| Air4Thai PM timestamps, valid coordinates and values, last 90 minutes | 155 rows. Only 113 of those station positions had at least three eligible readings within 60 km, counting the station itself. | Keep the other 42 pins selectable even when the surrounding surface is blank. This count describes station locations only. |
| Regional wind retrieval | 11 Dec 13:22 ICT, about 14 hours old at the snapshot, beyond the nine-hour limit | Suppress stale arrows and transport conclusions independently of PM availability. |
| Ingest runs in the preceding seven days | 19 of 23 regional wind jobs, 21 of 25 provincial weather jobs and 29 of 29 air quality forecast jobs succeeded. All eight failed weather jobs recorded quota exhaustion. | Exercise provider cooldown, cached expiry and recovery. A batched request may still consume quota for multiple locations. Job success rates do not measure service uptime. |
| Forecast storage | One latest hourly CAMS receipt with 77 arrays of 72 slots. Chiang Rai had 380 distinct issue-hour labels for the daily mean metric in raw readings. | Use the latest series for the display. Daily aggregates cannot reconstruct the historical hourly forecasts people actually saw. Preserve future forecast versions for verification. |

To reproduce the spatial count, join `latest` to `stations` on source and station key, filter Air4Thai PM2.5 timestamped 01:47–03:17 ICT with coordinates and values in 0–1500, and apply the distance calculation in `public/js/layers/pollution-field.js` at each station. This is a coverage diagnostic before additional quality screening. For the chart, read `kv.cams_hourly_v1` → `byCode["10"]` starting at index 4. The first mean uses 31.8, 35.3 and 38.9. The seven-day jobs window begins 4 December at 20:17 UTC and ends 11 December at 20:17 UTC, end excluded.

## Interpretation checks

- [Open-Meteo’s CAMS documentation](https://open-meteo.com/en/docs/air-quality-api) lists a roughly 45 km global model and three-hour native time step. A 1° pilot would sample it more sparsely. Show the coarser support and avoid street-level predictions. A fresh retrieval does not establish the model’s actual run time.
- [Open-Meteo’s weather definitions](https://open-meteo.com/en/docs) describe accumulation during the preceding hour. Align a 15:00 precipitation total with the interval ending at 15:00. Retain daily maxima as daily statistics.
- [NOAA’s trajectory guidance](https://hysplit2.arl.noaa.gov/hysplitusersguide/S441.htm) explains why one path cannot represent the full spread of pollution. Keep the path, fire detections and ground-level PM evidence distinct.
- [A Bangkok study of clearing indicators](https://link.springer.com/article/10.1007/s11869-026-02018-0) found limited ability to identify rapid clearing from favorable weather alone. Use rain to prompt a later measurement check. Never turn rain probability into the probability that haze will clear.
