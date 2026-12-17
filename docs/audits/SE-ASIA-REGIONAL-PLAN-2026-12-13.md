# AirDash · A regional watch for Southeast Asia

13 December 2026 · Astra 6.3 · Proposed for owner review before Sol 6.2 implements regional expansion

**Approve phase 1 as a separate local candidate.** A reader in any of the eleven countries should be able to find a place, check what is measured there, see what the next few hours can support and reach a local authority, even if the map or the PM feed fails. Use the existing sources first. Reserve new data adapters, translations for public use, model coverage, live probes and release for separate decisions.

Reviewed the attached haze worktree through `ae9af15`, version 2.4.147, worker v164. Start from the final reviewed descendant after [release-readiness work](HAZE-RELEASE-READINESS-PLAN-2026-12-13.md), recording the exact base and changes since this review. Keep that work independently reviewable, both pilots off and archive operation disabled. Preserve Thai province links, current alerts, preparation policy and `?haze=0` classic controls. Keep the Thai 37.5 µg/m³ preparation screen separate from other countries’ AQI and health guidance. Avoid new dashboards, national rankings or a second flood product.

## What actually works today

`server/region.js` lists eleven countries. Only Thailand and Singapore have connected PM readings. The country buttons in `public/js/region.js` move the camera. The brief in `regional-haze-view.js` can still describe Mae Sai, with Thailand selected for PM and several clocks fixed to ICT. The table describes candidate capabilities. Actual readings depend on freshness and coverage.

| Evidence | What the regional brief may say |
|---|---|
| Measured PM2.5 | Thai stations have a source-reported value with averaging period unverified. Singapore has five NEA reporting areas with one-hour values. Check observation age separately from collection. Mark reports older than 90 minutes stale and reject times more than five minutes ahead. |
| PM outlook | Only supported Thai points or explicitly selected province samples get the Thai forecast. Up to 48 hours in complete three-hour blocks, 13-hour receipt limit. The disabled northern raw pilot spans 15–21° N, 96–104° E. Its geographic footprint alone confers no forecast. |
| Wind and forecast rain | All eleven can have broad context from 63 samples at 6° spacing, 24 fetched hours and 9-hour freshness. Show actual supported hours, 10 m or terrain-masked 850 hPa wind, a maximum six-hour air path and preceding-hour rain. Keep unsupported periods blank, including the second day where appropriate. Thai daily weather, optional provincial hours and observed Thai gauges have separate scopes. |
| Detections and imagery | `server/regionalFires.js` groups 48 hours of VIIRS detections into 0.25° cells over 11° S–29° N, 92–142° E. Mark incomplete satellites, 12-hour freshness failures and cloud or overpass gaps. Date yesterday’s imagery separately. Neither a path nor a cluster establishes smoke origin, national responsibility, arrival time or surface PM. |
| Flood reports | `server/sources/gdacs-flood.js` filters affected countries across all eleven, with a 14-day reporting window and 6-hour receipt limit. Event dots are reference locations. Show partial pagination, rejected reports and gaps. Only Thailand gets the FloodDash relay, with one-hour age checks. No report provides an all-clear. |

## Phase 1 · One useful entry point in every country

### Place and evidence first

1. Replace the implicit Mae Sai landing state on bare `/region.html` with the regional extent, a country or place search and the compact text list. Keep valid `?place=` and `?province=` links. Add stable, allowlisted country and place IDs for shareable public places. A country choice fits its bounds and displays its own coverage and destinations. A named place moves the pin, brief, clock and map together. Panning alone leaves a visibly named pin unchanged. Never use a country centre as a reading. Include both parts of Malaysia and separate Indonesian island groups.
2. Add a small local place registry with IDs, ISO-2/ISO-3 mapping, reviewed coordinates, native names, romanizations, aliases, IANA zone, country extent and agency links. Use one reviewed source for server and static fallback tables. Keep search offline and keyboard accessible. Offer a place, reporting area, station, coordinate entry or map pin. Preserve explicit comparison origin, selection, absolute block and language across updates. No forced geolocation, geocoder or precision location logging. Leave coastal and disputed boundary assignments unconfirmed. Keep coordinates out of analytics, query parameters and provider requests. Disclose that third-party map tiles reveal the viewed area.
3. Refactor `public/js/region.js` so country search, reports, evidence and links render without Leaflet, tiles, Thai boundary files or a working API. A text-only choice must skip tile and imagery requests. Load the Thai polygon only when required for support. A failed boundary check leaves membership unknown. Retain a static list of official links for JavaScript failure. Reuse the summary API and deferred gauge path. Opening foreign evidence should never download all Thai gauges automatically.
4. Replace hardcoded TH/SG counts with current, stale, disconnected and failed states by source. Lead with a local report or a precise gap, then the next supported weather interval, dated nearby evidence and an official link. Never silently substitute the closest foreign report. When a station across a border is relevant, name the country, distance and clock separately. A pin with unknown jurisdiction gets manual country context and time zone options. Manual context cannot confer eligibility for interpolation.
5. In `hazeBrief.js`, `hazePm.js` and `hazeBriefView.js`, separate area labels from monitoring sites. List Singapore’s named areas or accept an explicit choice. Never assign an area by distance to its label coordinate, give a monitor distance for it or use it in station shading. Show real measurements independently from forecast selection. Offer only supported model choices, explaining disabled or out-of-range feeds. Keep explicit model selection through pans. Without PM, hide unsupported duration claims and keep usable wind, rain and flood context.
6. Convert one UTC instant to the chosen place’s local clock in the brief, slider, evidence, wind path, markers and flood reports. Show date, local zone and offset. Show both clocks for comparison and retain UTC in receipts. Keep Thai daily aggregates on the Bangkok calendar. Test Yangon’s half hour and Indonesian western, central and eastern zones. Do not guess the zone of a sea pin. For unknown locations show UTC with an override.

**Example when a Dili reader has no local PM feed**

> Dili · UTC+09:00
>
> AirDash has no local PM2.5 report or forecast here.
>
> Regional wind and rain are available through [local date and time]. These samples cover a broad area.
>
> Check [DNMG public warnings](https://dnmg.gov.tl/tet/weather/public-warnings/) before travel.

Render the weather sentence only with matching evidence. During an outage show the last supported time or a specific unavailable state. Never display a speculative refresh time for a disconnected feed.

### Country checklist and official handoffs

Ship all rows together. Each row gets at least the named choices and its own fallback. The shared weather, fire and flood limits above apply everywhere. Links are leads for readers and verification. They grant no permission to collect, archive or republish values.

| Country and initial places | Connected PM today | Useful next check and limit |
|---|---|---|
| Thailand · Bangkok, Chiang Rai, Mae Sai, Mae Sot | Station reports and supported Thai model | [Air4Thai](https://air4thai.pcd.go.th/) and [FloodDash](https://flood.nonarkara.org/). Verify the exact averaging field before matching hours. Preserve the province alternative where local support fails. |
| Singapore · Singapore and five named NEA regions | Hourly area observations only | [NEA PM2.5 dataset](https://data.gov.sg/datasets/d_e1058d6974c877257e32048ab128ad83/view) and [API guide](https://guide.data.gov.sg/developer-guide/real-time-apis). Test all five areas and independent failure of the 15-minute demand cache. |
| Indonesia · Pekanbaru, Palembang, Pontianak, Jakarta, Makassar, Jayapura | None | [BMKG PM2.5](https://www.bmkg.go.id/kualitas-udara/pm25) and [air products](https://iklim.bmkg.go.id/id/kualitas-udara-indonesia/). Prioritize documented observations and distinguish forecasts and ISPU. |
| Malaysia · Kuala Lumpur, Johor Bahru, Kuching, Kota Kinabalu | None | [DOE APIMS](https://eqms.doe.gov.my/apims/main/) reports the [Air Pollutant Index](https://eqms.doe.gov.my/Documents/APIMS/API_Calculation.pdf). Keep this index separate. [Monthly concentrations](https://data.gov.my/data-catalogue/air_pollution) cannot support a current pin. Include [METMalaysia](https://www.met.gov.my/en/) for weather. |
| Philippines · Manila, Cebu, Davao | None | [DENR EMB monitoring](https://air.emb.gov.ph/ambient-air-quality-monitoring/), [Metro Manila](https://ncr.emb.gov.ph/realtimeairmonitoring/) and [PAGASA flood bulletins](https://bagong.pagasa.dost.gov.ph/index.php/flood). Keep NCR coverage local and separate manual and sensor-based series. |
| Vietnam · Hanoi, Da Nang, Ho Chi Minh City | None | [CEM’s VN Air guide](https://cem.gov.vn/tin-lien-quan/vn-air-ung-dung-cung-cap-thong-tin-chat-luong-moi-truong-khong-khi-tren-smartphone). Treat [CEM hourly VN_AQI](https://cem.gov.vn/) as an index. Confirm station values, periods and reuse rights before ingestion. |
| Laos · Vientiane, Pakse | None | [MONRE portal](https://aqm-monre.gov.la/monre/Home?lang=en) needs reachability and timestamp checks. Check mixed-age 24-hour PM separately. Offer [Mekong station reports](https://ffw.mrcmekong.org/reportflood.php). |
| Cambodia · Phnom Penh, Siem Reap | None | [NCSD monitoring directory](https://ncsd.moe.gov.kh/dcc/data-portal) and [Mekong river stations](https://ffw.mrcmekong.org/reportflood.php). Identify each river station and report date. |
| Myanmar · Tachileik, Yangon, Mandalay | None | [Department of Meteorology and Hydrology](https://www.moezala.gov.mm/en). Keep Mae Sai readings across the border clearly labelled. The northern pilot cannot describe Yangon. |
| Brunei Darussalam · Bandar Seri Begawan, Kuala Belait | None | [JASTRe PSI update](https://www.env.gov.bn/). Link the dated original and give a text description of the source. Avoid extracting image values or converting PSI. |
| Timor-Leste · Dili, Baucau | None | [DNMG forecasts](https://dnmg.gov.tl/en/weather/official-forecasts/) and [Tetum warnings](https://dnmg.gov.tl/tet/weather/public-warnings/). Label these weather products explicitly. |

Use the affected ISO-3 list for country flood results, including multi-country events once per country. Keep [ASMC](https://asmc.asean.org/asmc-gis-portal/) and [ADINet](https://adinet.ahacentre.org/) as separate regional references. Present the source and reporting date before every event link. Never use the nearest event centroid to estimate street flooding. Record last link checks and language. If an official page fails, keep its status visible and offer a working regional alternative.

### Two practical journeys

- **Sumatra, Johor and Singapore.** Select Pekanbaru and compare one Singapore reporting area. Change the destination to Johor Bahru. Keep western Indonesian and Singapore or Malaysian times aligned. A dated Sumatra detection can anchor the wind scenario without replacing the home pin. Show the Singapore area measurement only on its own side. Offer BMKG and DOE checks where coverage ends. Never calculate a PM difference across an index and a concentration. Link a [dated ASMC event bulletin](https://asmc.asean.org/?p=10687) as historical context only.
- **Northern mainland and Lower Mekong.** Compare Mae Sai with Tachileik, then inspect Vientiane, Phnom Penh and Hanoi. Keep the pilot disabled in normal tests. A separate fixture may show shared coarse support and missing corners. Preserve measured and modeled distinctions, dates at midnight, and country-specific river and agency links.

### Language and access

Use existing English and Thai throughout phase 1, plus reviewed local-script place names and aliases. Move regional strings into keyed messages, including units, errors, accessible labels, legends and empty states. Keep a visible language choice independent of country. Use a labelled English fallback for untranslated strings. In the next review prioritize Indonesian and Malay for the maritime journey, then Vietnamese, Filipino, Burmese, Lao, Khmer and Tetum with local reviewers. Check additional language needs with readers in each area. Do not present an untranslated or unreviewed safety message as localized guidance.

Link the regional evidence panel to Research and About through the existing navigation. In `public/js/panels/research.js` reuse the same source and place coverage, observation age, gaps and method links. Maintain a dated change log of source, boundary and sampling changes. Publish a regional event review only when comparable archived records, timestamps, attribution and uncertainty can be reproduced.

## Phase 2 · Add verifiable reports one source at a time

Seek approval for offline adapter design first for Indonesia BMKG, then Philippine EMB NCR. Check Malaysia and Lao PDR in parallel for documented concentration access. Use the other portals as references until evidence permits more. For each source require a documented interface or licensed sample, operator, permitted caching, attribution, redistribution and retention terms, budget, cadence, timezone, quality flags, stable IDs and geographic scope. A web chart alone is insufficient. If direct access fails, evaluate [OpenAQ metadata](https://docs.openaq.org/) with original agency identity and terms intact. Never count a syndicated duplicate twice.

Adopt a versioned observation record with source and native ID, country, geometry type, coordinates and precision, pollutant, original and normalized units, original averaging period, interval boundaries, observed, published and retrieved times, QC, expiry and licence. Accept verified PM2.5 mass concentration in µg/m³ with documented conversions only. Preserve valid zero, flag missing values and quarantine conflicting duplicates. Keep AQI, API, ISPU and PSI in their native context. Require compatible intervals and methods for comparisons. Unknown periods remain labelled. Begin with points only. New interpolation needs approved boundaries, compatible distinct monitors and independent support tests. Preserve existing Thai clipping.

Use per-source disabled switches, bounded receipt caches, retry limits and independent expiry. Test a slow or malformed source without delaying existing sources. Before activation require separate approval for a bounded probe and then a monitored trial. Report availability, lag, missing hours, location counts and cost by source. No single trial authorizes national coverage.

## Phase 3 · Consider a bounded model extension

Only after real provider shape, rights, attribution, outage behavior and weighted quota have passed the [release plan](HAZE-RELEASE-READINESS-PLAN-2026-12-13.md), compare one maritime tile with a mainland alternative. A first **offline** maritime fixture could sample 1° S–3° N, 101–105° E at 1° spacing, 25 points or 50 location requests per day at 12-hour cadence before provider weights. This tests Pekanbaru, Johor and Singapore. It leaves much of Indonesia and Malaysia outside coverage. Compare useful supported places per weighted call, transfer bytes and missingness before requesting a trial.

Keep raw model estimates distinct from reported data and Thai adjustments. Require all four corners, shared time axes, no extrapolation or hidden fallbacks, original resolution labels and an explicit end of support. Preserve gaps on islands and outside the tile. No map-driven provider calls. A separate approved archive with independent paired evidence is necessary for any skill claim.

## Acceptance and review

| Check | Evidence required from Sol |
|---|---|
| Every country | Table-driven fixtures for all eleven and every listed place. Each has an identified clock, source status, official handoff and supported weather or explicit gap. No foreign selection retains an unrelated Thai brief. Verify both comparison journeys. |
| Failure and correctness | Test empty, expired, future, mixed-window, zero, foreign-neighbor, area-label, duplicate and malformed records. Check 90-minute, 6-, 9-, 12- and 13-hour boundaries by layer, midnight, island edge, no-map and no-API modes. No unsupported ranking, forecast or all-clear. |
| Usability | Keyboard-only and screen-reader paths through place, comparison, evidence and return. Check 320 and 390 px phones, 1024 and 1440 px, 200% zoom, reduced motion and both languages. No page overflow or color-only state. Verify local names and aliases. Document device and native-reader checks still pending. |
| Delivery | Preserve the approved summary and gauge budgets on the same fixture. Target ≤15 KB additional gzip for regional place data and text UI. Measure first usable text on the same throttled profile. No tile requests in text mode, no provider fan-out and no data requests per scrub. Preserve classic and installed-worker compatibility. |

Add focused Node suites for country selection, local clocks, disconnected evidence, source contracts and map-free rendering alongside existing regional, haze, flood and gauge tests. Run the full loopback regression and diff checks. Deliver a dated eleven-country matrix, screenshots and text transcripts, network counts, unresolved link and language checks, and independent rollback instructions. Return for owner review after phase 1. No provider requests, release, increased spending, operational archive or policy change are authorized by this plan.
