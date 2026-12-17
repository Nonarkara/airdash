# AirDash 2.4.143 release review

13 December 2026 · Asia/Bangkok · Sol 6.2 execution of [the approved plan](../REVIEW-AND-NEXT-SCOPE-2026-12-13.md).

**Decision · Hold promotion.** The candidate addresses the reproduced observation and presentation defects. Public rollout and storage recovery still require separate decisions. Production health, provider acknowledgment, delivery to a device and recoverability are distinct observations.

| Component | Revision and disposition |
|---|---|
| Application | `906204749e4301ec6101abb264bff60dd6ad5845` on `codex/dec13-audit-candidate`. Candidate token 2.4.143 and worker cache v160. Based on `d592eda`, which incorporates the December 6 corrections. |
| Watchdog | `f1f8261df639661476a1c3c3f5aa896931285cdc` on `codex/dec13-watchdog-review`, based on `bca9db0`. Separately reversible and ready for operator review. |
| Production reference | Local listener returned AirDash 2.4.140. The local asset deployment receipt records token 2.4.140. Git main and its local tracking ref were both `be10d0e`. The canonical and custom health and mirror requests each returned HTTP 403 from this execution environment. Public deployment identity and fresh edge headroom remain unverified. |
| Branding | `7767ddf` remains separate. Token 2.4.142 and cache v159 belong to that branch’s candidate. No depa or Mobile AI branding or further analogy changes were incorporated. |

## Storage and production evidence

At 00:34 Bangkok, localhost health returned HTTP 200 with `x-service: airdash`. Air4Thai had 154/186 current locations and GISTDA 0/77 under the 90-minute rule. The latest sample times were 00:00 and 23:00 Bangkok respectively. Disk guard reported 58.4 GiB free. The configured `/Volumes/Data` path was absent, health returned archive storage `ENOENT` and receipt 31063989 was 85.1 hours old. The launchd query did not list `com.dash.archive`. The cause and replacement schedule remain unknown.

| Capability | Status and evidence |
|---|---|
| Local collection | Responding with incomplete current PM coverage in the sample above. Public reachability from this environment is unverified. |
| Internal snapshot | December 12 log records an internal snapshot, SQLite quick check and 284,459,096-byte gzip. |
| Encrypted offsite recovery | December 12 upload log records 284,528,736 bytes. Recovery of that object was outside this approval and remains unverified. |
| Historical archive | Unavailable at the configured path. The last receipt was written December 9 at 11:28:53. Existing protected trim tests passed. An old receipt alone establishes neither eligible backlog size nor loss of observations. |

The midnight watchdog logged a 141,270-second-old snapshot mirror and a missing off-device snapshot in its sample. Its overall count was zero. The proposed watchdog check distinguishes a missing file from an aged one and logs whether a successful refresh response was served from the stale mirror. Mocked shell verification passed all 11 cases, covering ages 0, 3,599, 3,600 and 3,601, missing or unreadable entries, timeout, failure and stale HTTP 200. Scheduled execution and edge convergence need operator verification. Recover the archive with its intended device and schedule, then establish an advancing watermark, sampled continuity and protected trim before declaring it recovered.

## Findings and repairs

| Evidence | Result in the candidate |
|---|---|
| E1 · A 52 µg/m³ GISTDA row with no reported time previously became a current observation and alert. Missing metadata could also abort storage. | Reject missing and malformed times. Resolve known province identities from the registry. One rejected row leaves valid siblings intact. Raw data is not printed in rejection logs. |
| E2 · A 30-minute future observation could occupy `latest` and prevent a valid crossing. | Air4Thai and GISTDA use the five-minute upper tolerance before storing rows. The old-row fixture demonstrates eligibility and progression after expiry. Existing future rows need no schema change. Repair of live stored history is a separate operator decision. |
| E3 · A stored three-hour-old high PM reading could win a source’s public “highest” event. | Source summaries use the new, advancing, eligible observation and publish its time. Late valid history, deduplication and real current alerts are independently verified. |
| E4 · A 24-hour average or older hourly estimate could support a current danger statement. | The 24-hour value stays in its own field. The watch calculation can still consider it. Current and last-reported values carry their own source, actual timestamp and known averaging period. Current ground takes priority over current fusion. Older data retains its context in the frontend. The public current window is the existing 90 minutes. |
| E5 · A suppressed spike appeared as a warning in both languages. | Severity-zero rows, station improvements and forecasts with previous-day relative wording stay out of the live ticker. The historical ledger stays available. The test checks more than six suppressed entries before a valid notice. |
| Browser review · Old Lampang PM and older Phayao GISTDA data contradicted the ranking in Overview. | The severe strip and ranking use measurement eligibility. Haze preparation labels the old Phayao value as last reported and selects preparation from eligible evidence. Map stations outside the current window have neutral markers, with the time and last-reported label in details. |
| E6 · Warning policy differs at exact 37.5 and 75. | The observed and forecast alert comparisons still include equality. Candidate changes preserve those trigger rules. Review the equality policy and legacy rounded message wording before broader alert promotion. |

### Threshold comparison

Fresh threshold-crossing fixture with ground PM and no unrelated risk drivers. PM2.5 values and message values in µg/m³. Thai AQI labels in the UI are screening references. The PCD reference table uses 24-hour means and starts the two higher concentration ranges at 37.6 and 75.1. [Pollution Control Department reference table](https://www.pcd.go.th/wp-content/uploads/2025/08/pcdnew-2025-08-01_07-12-19_226372.pdf#page=48)

| Input | UI category | Story watch or severe | Observed and forecast severity | Province verdict | Rounded warning value |
|---:|---:|---|---:|---|---:|
| 37.4 | 3 | No | — | Watch | — |
| 37.5 | 3 | No | 2 | Prepare | 38 |
| 37.6 | 4 | Watch | 2 | Prepare | 38 |
| 74.9 | 4 | Watch | 2 | Prepare | 75 |
| 75.0 | 4 | Watch | 3 | Danger | 75 |
| 75.1 | 5 | Severe | 3 | Danger | 75 |

The earlier alert and quota regressions pass with synthetic transports. The broad Telegram fixture under 429 made two attempts per subscriber, preserved both subscriptions, drained the queue and did not replay from a new broadcaster instance. Treat broad notifications as best effort. Provider acknowledgment and device receipt remain unverified. Forecast day labels passed the controlled fixtures and winter monitoring skill remains unverified. The frozen manuscript methods test passed. Ask retains the structured fallback and the existing chat-retention decision is open.

## Verification and release conditions

| Gate | Receipt on this revision |
|---|---|
| Full regression | **Pass**. All 100 chained commands completed on Node 22.22.2 with `TMPDIR=/private/tmp`. The separate same-device backup fallback test also passed. The archive smoke test used temporary fixture databases. The initial stopped suite exposed a live paging test that inferred two windows from the last window alone. Controlled cases still verify both windows and the incorrect inference was removed. |
| Asset identity | **Pass**. Syntax, consistency, versioned URLs, worker cache v160 and whitespace checks. The 2.4.140 deploy receipt stayed read-only. |
| Thai and English browser matrix | **Pass on local fixtures**. 15 scenario results and 46 populated captures. Landing, operations and regional views at 390, 1024 and 1440 px. Expanded and collapsed ranking at five widths by keyboard. My Area permission denial and province selection. Current and stale markers. Overview and haze preparation. Regional region, hour and level controls, warm failure and cold failure. Visible PDF canvas, zoom, failure recovery and download integrity. Prior-worker upgrade, offline reload, no API entries in the worker cache and recovery. |
| Independent visual review | **Scoped pass after correction**. The reviewer confirmed stale values were removed from the severe strip and labelled separately in haze preparation. My Area shows the PM2.5 figure, Air4Thai and age together. The Thai 390 px paper capture shows the actual PDF and a focused close button. |
| External and recovery gates | **Unverified**. Public-origin browser behavior and edge refresh on schedule. Full base-map imagery, real camera availability, offsite restore and historical archive recovery. |

[Regression output](/Users/axiom/.codex/visualizations/2026/12/12/01a26b45-0da5-7622-885d-98c95e633766/airdash-dec13/regression-suite.log) · [Browser checks](/Users/axiom/.codex/visualizations/2026/12/12/01a26b45-0da5-7622-885d-98c95e633766/airdash-dec13/browser-receipt.txt) · [Viewport measurements](/Users/axiom/.codex/visualizations/2026/12/12/01a26b45-0da5-7622-885d-98c95e633766/airdash-dec13/browser-geometry.json) · [Thai header widths](/Users/axiom/.codex/visualizations/2026/12/12/01a26b45-0da5-7622-885d-98c95e633766/airdash-dec13/header-widths-th.log) · [English header widths](/Users/axiom/.codex/visualizations/2026/12/12/01a26b45-0da5-7622-885d-98c95e633766/airdash-dec13/header-widths-en.log)

[English Overview with stale estimate](/Users/axiom/.codex/visualizations/2026/12/12/01a26b45-0da5-7622-885d-98c95e633766/airdash-dec13/final/overview-older-en-1440.jpg) · [English My Area on mobile](/Users/axiom/.codex/visualizations/2026/12/12/01a26b45-0da5-7622-885d-98c95e633766/airdash-dec13/final/my-area-en-390.jpg) · [Thai preprint on mobile](/Users/axiom/.codex/visualizations/2026/12/12/01a26b45-0da5-7622-885d-98c95e633766/airdash-dec13/final/paper-th-390.jpg) · [Thai regional view](/Users/axiom/.codex/visualizations/2026/12/12/01a26b45-0da5-7622-885d-98c95e633766/airdash-dec13/final/region-th-390.jpg)

Standalone checks passed for landing-page outage and recovery and all 19 Thai and 19 English header widths. The first header sweep exposed an integer-only readiness check. The final sweep accepts the displayed 73.8 reading and still rejects skeleton data. The 77-province wind integration fixture passed both wind checks. The optional camera browser script timed out against the limited camera fixture. Camera behavior remains unverified.

The 46 browser captures used revision `4d7f9ac`. The sole difference between that revision and the attached revision is the readiness check in `scripts/header-width-gate.mjs`. The complete regression chain and both header sweeps ran on `9062047`.

### Found, changed, verified, remaining

The review found two Overview surfaces and a map marker that could present old PM as current. The corrected captures preserve the reading and its age in the appropriate detail views. The rank rows retain the current value, source and age, keyboard expansion and focus. The desktop operations header and ticker take about 9.1% of a 900 px viewport. At 390×844 the 52 px header plus 82 px bottom navigation and ticker take 15.9%. At 1024×900 the same combined height takes 14.9%. Regional controls and source text precede the map, which starts at y243 on the English mobile view. The browser captures found no page-wide horizontal overflow.

The existing mobile story gives its cigarette analogy greater visual prominence than PM2.5. The measured headline value began at y747 in the English 390×844 capture and y770 at 1440×900. Some expanded ranking text wraps awkwardly and the desktop station link can require a scroll. The zoomed mobile PDF has a local horizontal scroll area. External base-map requests were blocked by the fixture. These are remaining visual limitations.

Rollback after any later approved promotion uses separately verified last-good backend and Pages deployment IDs. Recheck both before rollout. The candidate adds no DB migration. The previous backend would restore its earlier warning behavior. The new client can show old response values with unknown age and can withhold current claims when timestamp metadata is missing. Verify canonical asset bytes and worker convergence before promoting the custom domain. On the backend confirm service identity, the next scheduled observation run and normal alert eligibility. Next-boot fetches for Air4Thai and GISTDA are expected from the parser version changes.
