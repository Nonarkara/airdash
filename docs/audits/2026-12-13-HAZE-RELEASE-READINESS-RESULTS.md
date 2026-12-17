# AirDash haze release readiness · 13 December 2026

Sol 6.2 implemented the three approved local work items from the [release-readiness plan](HAZE-RELEASE-READINESS-PLAN-2026-12-13.md). The [attached worktree](/Users/axiom/.codex/worktrees/airdash-haze/AirDash) is on `codex/haze-planning` at `ae9af1509fe9835dbbdd1702a400b7df85697346`, version 2.4.147 with worker cache v164. Parent candidate `d3c115d` remains available for comparison and rollback.

| Work | Commit | Disposition |
|---|---|---|
| Regional delivery and rain-gauge evidence | `ede7b30`, `ae9af15` | Review locally. The archived and seeded response size gates passed. See browser and latency evidence below. |
| Offline provider contracts and quota worksheet | `8a3586a` | Offline checks passed. Live access, request weights, burst headroom and exact response shape remain pending for each provider feed. |
| Private archive and offline replay | `bb24f2c`, `1427035` | Prototype passed on disposable data. The proposed 400-day archive exceeds the storage budget in simulation. Forecast accuracy remains unmeasured. |

The changes are local. The provider checker ran against injected responses. The archive accepts an explicitly injected test sink and opens its own disposable SQLite database. Both pilot feeds default off.

## Regional delivery

The regional haze page requests `/api/region?view=haze-v1`. PM2.5 values, source times, winds, the forecast rain rows, daily rain context and station history arrive with the first response. The separate gauge dataset loads on opening “Why this outlook?” and stays in memory for that overview generation. The request carries the generation token alone. Existing API clients and `?haze=0` use the full response.

The server projects the same dated cache entry, retains distinct expiry states, and reuses encoded bytes within each equivalent summary state. The detail route never initiates a rebuild. It returns HTTP 409 when the requested generation has rotated or expired. The browser rejects a late response from an earlier generation and keeps the selected point and time. Valid zero rainfall remains visible when there is an eligible gauge. Clock and gauge pairing criteria are unchanged.

### Payload measurements

Local HTTP gzip and identity bodies from the read-only 12 December 03:17 ICT database backup. That snapshot includes 186 reports, 2,107 rain gauges and 77 Thai forecast samples. The seed for the additional wind and pilot cases is fixed in the benchmark. The 31,514-byte figure for the earlier pre-haze `88df268` code comes from the [earlier report](2026-12-13-HAZE-RESULTS.md), which used an offline gzip projection. The new paired comparison below uses live loopback HTTP with a simulated provider.

| Fixture | Classic gzip | Haze first gzip | First raw | First + opened detail gzip |
|---|---:|---:|---:|---:|
| Archived snapshot, both pilots off | 135,287 B | 49,697 B | 476,220 B | 117,692 B |
| Seeded current wind, both pilots off | 163,950 B | 78,388 B | 627,126 B | 146,383 B |
| Seeded wind and border AQ | 176,140 B | 90,700 B | 659,325 B | 158,695 B |
| Seeded wind and provincial hourly weather | 220,514 B | 134,958 B | 772,793 B | 202,953 B |
| Seeded wind and both pilots | 231,970 B | 146,667 B | 804,992 B | 214,662 B |

The archived first response fell by **63%**, with 52% reduction when current wind is seeded and both pilots are off. All five fixtures also preserve the full route's other data in the summary. Both pilots together fit the proposed first-response limit on the seeded stress case. Each optional feed requires its own release decision. [HTTP benchmark](/Users/axiom/.codex/visualizations/2026/12/12/01a26b45-0da5-7622-885d-98c95e633766/airdash-haze-readiness/transport.json)

### Local HTTP and browser checks

The archived pair ran at concurrency 1 and 8 with 20 cold batches and 100 warm calls per mode. Warm gzip p95 went from 88.6 to 1.3 ms at concurrency 1 and from 481.6 to 2.0 ms at concurrency 8 after caching the encoded summary. Identity warm p95 went from 19.2 to 3.4 ms and from 126.3 to 11.8 ms respectively. Eleven direct reads per cold rebuild, one rebuild per group and zero warm non-cache reads. Cold times varied by mode and host load. These are loopback process measurements with fake transports and exclude public network delivery. [Latency, CPU, event loop and RSS](/Users/axiom/.codex/visualizations/2026/12/12/01a26b45-0da5-7622-885d-98c95e633766/airdash-haze-readiness/transport.json) · [Backup fingerprint](/Users/axiom/.codex/visualizations/2026/12/12/01a26b45-0da5-7622-885d-98c95e633766/airdash-haze-readiness/snapshot.sha256)

The first interaction run with gauge evidence loaded measured 72.4 ms p95, above the 60 ms goal. The follow-up preserves the nearest-gauge order for each receipt and place, rechecks expiry and defers rendering the closed evidence drawer. The isolated rerun at 390 px with the border model active measured **37.7 ms p95** across 30 steps through two animation frames. The browser issued one summary request and one gauge request for the entire run. [Slider timing](/Users/axiom/.codex/visualizations/2026/12/12/01a26b45-0da5-7622-885d-98c95e633766/airdash-haze-readiness/slider-final.json)

Ten measured warm-asset loads per response at 390 × 844 used 1.6 Mbps downstream, 150 ms RTT and 4× CPU slowdown. Median time to a usable brief went from **6.54 to 5.65 seconds**. The sample p95 went from 6.77 to 6.05 seconds. This fixture uses simulated data, including both pilots, and has less varied gauge names than the historical backup. It tells us about local browser behavior under a shaped connection. [Browser measurements](/Users/axiom/.codex/visualizations/2026/12/12/01a26b45-0da5-7622-885d-98c95e633766/airdash-haze-readiness/browser.json)

The English and Thai checks at 390, 1024 and 1440 px passed with zero page overflow. The six views covered light or dark mode, reduced motion, keyboard disclosure, visible 0 mm, and one gauge fetch with the panel open. Ten pin changes, five scrub moves and reopening the evidence required no additional regional requests per view. External map tiles were blocked. [Thai desktop preview](/Users/axiom/.codex/visualizations/2026/12/12/01a26b45-0da5-7622-885d-98c95e633766/airdash-haze-readiness/summary-th-1440.jpg) · [Mobile gauge evidence](/Users/axiom/.codex/visualizations/2026/12/12/01a26b45-0da5-7622-885d-98c95e633766/airdash-haze-readiness/gauge-mobile-en.jpg)

The final worktree passed all **109 regression commands** with `TMPDIR=/private/tmp` and `QA_URL` pointed at the temporary loopback fixture. `git diff --check d3c115d` passed. Separate Chrome checks verified the v163-to-v164 worker upgrade and old-cache removal, offline recovery, the old client's full route, the new client's inline-gauge compatibility and classic controls. Both test previews have stopped. [Regression log](/Users/axiom/.codex/visualizations/2026/12/12/01a26b45-0da5-7622-885d-98c95e633766/airdash-haze-readiness/regression-final.log) · [Compatibility checks](/Users/axiom/.codex/visualizations/2026/12/12/01a26b45-0da5-7622-885d-98c95e633766/airdash-haze-readiness/compatibility-final.log)

## Provider decisions

| Feed | Local evidence | Live decision |
|---|---|---|
| Border air quality | Fixed 63-point URL, common UTC axis, point order, coverage and units verified in fixtures, including both micro symbol spellings. The shared quota breaker and 12-hour attempt gate were exercised. | Hold pending endpoint entitlement, exact weighted batch cost and one explicitly approved real contract receipt. |
| Provincial hourly weather | Fixed 77-point combined URL, Thai local hour and daily fields, missing hourly fallback, malformed location rejection and next-poll base recovery tested. | Hold pending real multi-point ordering, field combinations and base-service continuity. |

Run [the offline contract script](/Users/axiom/.codex/worktrees/airdash-haze/AirDash/scripts/check-haze-provider.mjs) to print approved-origin request fingerprints and [the quota worksheet](/Users/axiom/.codex/worktrees/airdash-haze/AirDash/scripts/haze-provider-budget.mjs) to vary the assumptions with supplied costs. The current verdict is `unknown`. Routine volume is 868 nominal location requests per day, 994 with border AQ. An illustrative simultaneous retry case with provisional one-unit-per-location inputs reaches 868 requests in the minute window before shared traffic and backfill. This is a conservative scenario, separate from measured quota usage. It exceeds the proposed 420-unit headroom target for eligible free access and shows why the burst needs explicit accounting. [Contract fingerprints](/Users/axiom/.codex/visualizations/2026/12/12/01a26b45-0da5-7622-885d-98c95e633766/airdash-haze-readiness/provider-contracts.json) · [Quota worksheet output](/Users/axiom/.codex/visualizations/2026/12/12/01a26b45-0da5-7622-885d-98c95e633766/airdash-haze-readiness/provider-budget.json)

Free API access is subject to eligible noncommercial use. Different variables, duration, models and locations affect the weight of a request. Entitlement, provider weights, other traffic and permitted reuse remain to be confirmed. Added public evidence links credit Open-Meteo and the CAMS global product. Candidate copy covers data licensing and the display already identifies hourly interpolation and local adjustment. [Terms](https://open-meteo.com/en/terms) · [Call weights](https://open-meteo.com/en/pricing) · [Air quality attribution](https://open-meteo.com/en/docs/air-quality-api) · [CAMS data catalogue](https://ads.atmosphere.copernicus.eu/datasets/cams-global-atmospheric-composition-forecasts)

## Archive and evaluation

- The prototype stores dated forecast series, source and version metadata, requested and model coordinates where provided, nulls, materialized raw and adjusted basis, station receipt times, and correction histories. A separate worker owns its bounded queue and disk writes. Tests exercised duplicate ingestion, late corrections, clock-based pruning, dry gauges, private restore and held-out matching. The existing export tests passed with the full regression suite. The archive sits outside the public export path.
- The seven-day seeded run stored 15,414 records with zero dropped or rejected captures. This simulation assumed four Thai forecast, four regional basis and four weather captures per day, two border runs, and hourly readings for 24 station–gauge pairs. At that rate **400 days projects to 839 MiB**, above the proposed 512 MiB total and the writer's 333 MiB main file allocation. **120 days projects to 252 MiB** before backups, higher-frequency basis changes and corrections. A trial needs a coverage check and an observed disk-growth checkpoint before a longer capture. One short trial cannot establish year-round performance. [Capacity simulation](/Users/axiom/.codex/visualizations/2026/12/12/01a26b45-0da5-7622-885d-98c95e633766/airdash-haze-readiness/archive-capacity.json)
- The replay exporter works over bounded study windows with a source manifest, samples the fixed location from the recorded model geometry and uses consecutive hourly model samples for a labeled interval-mean approximation. The scores use matched observations available at the appropriate time, expiry-filtered persistence, and comparisons on identical eligible pairs. Dry, wet and unknown rain are separate. The archive keeps existing adjustments for provenance. The current AirDash calibration has no independent cluster holdouts, so the exporter withholds adjusted skill scores. Scientific work remaining includes an approved reference cohort, representative coverage, interval matching validation, and full episode stratification and clustered uncertainty before public reporting. [Manifest template](/Users/axiom/.codex/worktrees/airdash-haze/AirDash/docs/HAZE-STUDY-MANIFEST.example.json) · [Empty replay result](/Users/axiom/.codex/visualizations/2026/12/12/01a26b45-0da5-7622-885d-98c95e633766/airdash-haze-readiness/replay-empty.json)
- Air4Thai stores a report timestamp with an unverified averaging window for the exact ingested field. PCD documents a 24-hour headline updated hourly alongside distinct hourly chart values. Confirm the field and rights or use a documented hourly source before scoring. The separate catalogue listing leaves the licence unspecified. Forecast availability, measured label times and training data lineage need independent records. [PCD guidance](https://epo08.pcd.go.th/th/news/detail/180206) · [Hourly data catalogue](https://envilink.go.th/en/dataset/air-quality-pm2point5)

## Reproduce and review

```bash
TMPDIR=/private/tmp node scripts/bench-haze-transport.mjs /Users/axiom/AirDash/data/backups/airdash-20261212-0317.db
TMPDIR=/private/tmp node scripts/bench-haze-archive.mjs 7
node scripts/check-haze-provider.mjs
node scripts/haze-provider-budget.mjs
node scripts/replay-haze.mjs
git diff --check d3c115d
```

**Release decisions.** Keep both live pilots on hold until permitted use, real payloads and burst headroom are confirmed. Review a shorter archive trial once the reference cohort and rights are clear. A later public release review still needs physical-device and accessibility checks plus basemap attribution with external tiles loaded.

For the follow-up requested during execution, see [Astra’s plan for all eleven Southeast Asian countries](/Users/axiom/AirDash/docs/audits/SE-ASIA-REGIONAL-PLAN-2026-12-13.md).
