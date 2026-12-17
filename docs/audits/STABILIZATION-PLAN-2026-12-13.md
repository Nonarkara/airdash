# AirDash stabilization plan · second Astra review

13 December 2026 · Asia/Bangkok · **Proposed for approval** · execution handoff for Sol 6.2

## Decision

I recommend approving plans 1–4 together for an isolated candidate, in that order. Keep the release on hold. Authorize the operational work in plan 5 separately if desired. No new dashboard functions, data feeds, scoring models, alert channels or infrastructure are proposed.

| Plan | What the reader or operator gains | Effort and dependency |
|---|---|---|
| 1. Current readings and recovery | An open dashboard stops calling expired evidence live and cannot move backwards after a slow response. | High. Foundation for 2–4. |
| 2. Forecast dates and gaps | A forecast for Thursday stays on Thursday after midnight. Missing forecasts stop looking like stable conditions. | High. Can develop against the fixed clock from 1. |
| 3. Analytical accuracy | Counts describe what was counted. Every comparison uses a defined area, period and denominator. | Medium. Uses 1 and the Bangkok calendar from 2. |
| 4. Reading order and final verification | PM2.5, location, age and existing guidance are readable together in Thai and English. Refresh preserves the reader’s place. | Medium. Finish after 1–3. Always run final verification for any approved subset. |
| 5. Operational recovery | Evidence that the fallback copy is advancing and history is recoverable. | Separate operator decision. Start the diagnostic review promptly. |

If budget is tight, prioritize 1 and 2 plus the station-count and missing-day corrections in 3. Do the verification for that scope. A partial pass leaves the other findings open.

## Evidence and limits

Reviewed the clean [candidate checkout](/Users/axiom/.codex/worktrees/airdash-dec13-review/AirDash) at `906204749e4301ec6101abb264bff60dd6ad5845` (2.4.143, worker v160). Source paths below are relative to that checkout. Main remains `be10d0e`. The separate watchdog proposal is `f1f8261`. See the [first execution report](2026-12-13-candidate/README.md) for prior fixes, excluded work and the full browser evidence. Do not redo its six-month review.

At 01:25–01:26 ICT the **local 2.4.140 service** reported 156/186 Air4Thai locations and 77/77 GISTDA provinces current. The latest observations were 01:00 and 00:00 respectively. GISTDA had been 0/77 at 00:34. This is a change in coverage between samples. Successful polling alone cannot establish continuous coverage. The health summary separately flagged burn-area data. Archive storage returned `ENOENT` and the receipt was 85.9 hours old. The 01:00 watchdog log recorded a snapshot mirror age of 144,875 seconds (40 h 14 min 35 s) despite successful endpoint checks. This describes one fallback copy, not the age of every public response.

I used in-memory SQLite, fixed clocks, the candidate's real route handlers and frontend functions with stubbed network/DOM dependencies. No production records were changed. The six targeted scripts listed below passed while the following cases still failed. These are reproducible candidate examples, not observations of individual public users.

| ID | Reproduction and result | Relevant code |
|---|---|---|
| R1 | At 01:25, a station carried PM from 22:00 and another metric from 01:20. The PM helper rejected it as current. The feed indicator returned **5 min, OK**. Rain alone produced 4 min, OK. A clock 35 min ahead produced 0 min, OK. | `server/api.js:243–275`, `public/js/feedAge.js:45–100`, `dataFreshness.js` |
| R2 | Started two operations snapshot requests. Returned a 01:25 live body first and a 01:18 edge fallback second. Both emitted, leaving **01:18** on screen. A failed Story refetch returned the identical cached object as a success. | `public/js/main.js:57–61,555–572`, `cache.js:8–33`, `story.js:765–807`, `functions/api/[[path]].js:114–126` |
| R3 | Province 52 had a current ground value of 76 at 01:00 and a different station at 101 at 23:00. Story selected **76** for its hero and **101** for Sky “now”. Passing a snapshot cause with `label_th/label_en` to the Story reader returned null. | `public/js/story.js:445–535`, `server/api.js:542–553`, `server/risk.js:244–264` |
| R4 | Model rows stamped Dec 12 at 20:00 held 10, 20, 30 for Dec 12–14. At Dec 13 at 01:25 the risk and forecast routes still gave **10, 20, 30** for today through the following day. Correct alignment is **20, 30, unavailable**. With no model rows a current score of 47 became 47 in all three future slots. An empty escalators list yields “No provinces trending worse”. | `server/sources/openmeteo-aq.js:52–124`, `server/risk.js:316–334`, `server/api.js:873–983`, `public/js/panels/forecast.js:43–94` |
| R5 | One Air4Thai station reported 41 then 76. One GISTDA estimate was 47. The daily API returned **3** readings above the first line and **1** above the second. Overview labels those counts as stations. The distinct ground-station result is **1 and 1**. | `server/api.js:797–838`, `public/js/panels/analytics.js:81–100,300–314`, `public/js/chart.js:294–303` |

Additional findings from code inspection and saved renders are called out below. I did not rerun the full suite, launch a new browser session, check public deployment identity or attempt recovery during this planning round.

## Execution setup for Sol

1. Read this plan from the original checkout. Recheck `git worktree list`, `git status --short --branch` and `git rev-parse HEAD` in the candidate. Preserve main, pending audit edits, the held candidate, branding and watchdog branches. Create a new isolated `codex/` worktree from the verified candidate under the desktop worktree root and attach it to the thread. If the candidate has advanced, identify which cases still fail before applying changes.
2. Keep one small findings table with ID, test, before, after, commit and remaining limit. Work serially. Read only the named files and their direct callers for each plan. Use separate reversible commits for the numbered changes. No new runtime dependency, database migration, history rewrite, provider polling increase, live send, deployment or service restart.
3. Turn R1–R5 into failing tests before their respective fixes. Follow `scripts/test-pm-public-evidence.mjs` for `openDb(':memory:')`, mock Date and station inserts, `test-ship-audit.mjs` for `buildRoutes`, and `test-snapshot-deadline.mjs` for controlled fetch ordering. Keep API fixtures from the candidate. Use old payloads only for compatibility checks. SQLite's own clock is independent of mocked JS Date. Bind explicit Bangkok date bounds for deterministic SQL tests.
4. Add the new offline regressions to the existing package test chain. Keep synthetic fixtures out of the product. Record aggregate timings and failure categories without tokens, chat records, locations of individual users or raw payloads.

## 1 · Make current readings consistent and refresh reliably

**1A. Keep the observation attached to the number.** Use `server/observationCoverage.js` and `public/js/pm25Reading.js` as the reference. Keep the current rule inclusive through 90 minutes with at most five minutes of clock lead. Require valid times and finite, nonnegative values. Preserve zero. Honor current ground first and then eligible hourly fusion. A 24-hour mean stays separate. Keep legitimate older readings with age and source in historical contexts.

- In Story, use the same eligible province evidence for hero and Sky “now”. National Story is a population-weighted mean of covered provinces. Sky currently selects the highest watch score in national mode. Name that province in the existing outlook caption and scope every cell to it. When the province differs or the two APIs disagree, never splice a national mean into a provincial forecast. Use the fresher eligible evidence for like-for-like readings and distinguish calculation time from observation time.
- Fix the cause reader for both bilingual field shapes. Keep causes qualified as hypotheses. Empty causes currently return early before updating the outlook. Clear that section independently and repaint the forecast when changing province or losing a cause. Keep national reasons explicitly national. Remove the hard-coded Jan–Apr claim and use the existing season flag and configured window.
- Trace `panels/citizen.js` picker, nearby stations and share text, `detail.js`, `city-dashboard.js`, `search.js`, `split.js`, `header.js` rain hint and `burnBriefing.js` including its CSV. Fix places that present raw `pm25` or `worstPm25` as current. Use station PM time for a station. Match a province by code and evidence by source and time. Equal values cannot identify a station. For city data, inspect the unbounded latest maxima in `server/api.js:1294–1349`. Preserve historical data and use the existing dated evidence for any current claim. Keep the research index and existing watch formula intact.
- Treat the existing Telegram reminder projection as a separate regression check. `server/risk.js:523–539` writes an undated array. `server/telegramPush.js:224–258` reads an elevated band before claiming a send. With stubbed transport, test stale persisted data after a failed warmup. If reproduced, document a proposed freshness cutoff and missed-reminder tradeoff for separate approval. Preserve current delivery policy, subscriptions, cooldowns and disabled LINE setting.

**1B. Separate source time, connection and fallback.** Keep PM age based on `pm25_time` or a validated provincial observation. Never infer it from station-wide `obs_time`, rain, a heartbeat, a successful request or page build time. Keep independent feed-delay diagnostics. A recent PM reading can coexist with a delayed secondary feed. Explain which is delayed. Align ticker, menu, Overview and the static ranking LIVE label in `ops.html`. Preserve Thai/English state across language changes.

- Read `x-airdash-data-mode` and `x-airdash-stale-seconds` when present. Preserve the existing public JSON contract. Give freshness-sensitive callers a way to distinguish success, retained data and edge fallback without changing every `getJson` consumer. Show the age of the retained observation. A failed refresh cannot reset its age. An older fallback must never replace newer accepted data. Keep an informative cold-start state if there is no last good payload.
- Serialize or coalesce boot, timer, alert, reconnect and visibility refreshes. Validate shape and generation time before commit. Reject older generations, allow a genuine newer correction with a lower PM value, and avoid out-of-order paints after awaiting secondary data. Handle equal generations without rebuilding the DOM. Preserve the current client deadline and early escape.

**1C. Improve time to screen within the existing system.** Air4Thai polls every 15 minutes and GISTDA hourly. Operations currently polls every five minutes and refreshes on serious alerts and resync. The bus already carries ordinary source batches. Story refreshes every minute. Do not promise continuous sensor data.

- Use the existing Operations SSE `batch` events from Air4Thai and GISTDA to request one coalesced refresh per burst. Keep the five-minute fallback. On foreground return, first expire old evidence, then refresh if due. Keep Story's timer, make science and snapshot independently recoverable and avoid unnecessary requests in hidden tabs. Preserve the regional page's explicit refresh and existing age updates.
- Account for the 60-second risk/science caches, six-second snapshot cache and edge caching. Measure from a committed synthetic batch to an updated browser. If the first response predates the batch, allow at most one delayed recheck after the known cache window, with jitter. Test a burst of 20 events, a missed event, a dead stream, duplicate resync and a suspended tab. No retry loop, request per station or raw-history scan on the event path.
- Re-evaluate expiry locally even during a permanent outage. Patch changed labels, rows and markers without re-emitting a full snapshot every tick. Test 89:59, 90:00 and 90:01, +5:00 and +5:01 clock lead, missing time, fresh fusion with old ground, and no valid PM. When the highest value expires, recompute the next eligible maximum and current denominators. Keep the selected city, expanded row, keyboard focus, map view and scroll position.

**Pass** when R1–R3 are fixed, expired claims disappear within 30 seconds in a visible tab and immediately on resume, and recovery needs no reload. Proposed local target with healthy origin and SSE is an eligible batch visible within 90 seconds, at most one active snapshot fetch and one follow-up per burst. Report observed median, worst, sample size and request count. Measure edge behavior independently. If this fails, identify the limiting cache before changing any TTL.

## 2 · Anchor forecasts to their Bangkok calendar dates

1. Start with R4 at 23:59 and 00:01. Trace `server/sources/openmeteo-aq.js` and `openmeteo.js`. Validate provider `hourly.time` and `daily.time` against the requested Bangkok day before assigning windows. A fetch across midnight must retain its actual dates. Preserve raw stored series, bias training and research inputs. Avoid assigning a new issue time from API response generation.
2. Use one calendar conversion for daily PM, rain amount, rain probability and day-specific wind fields. For existing valid rows use the original Bangkok base day plus metric offset. Resolve each row to its target day **before** grouping, with the newest valid run winning per target. Keep the existing 13-hour forecast bound. Reject invalid/future runs and omit expired targets. If dates cannot be established, show unavailable. Do not shift current weather or the already time-indexed hourly map a second time.
3. Apply the same resolution to risk, `/api/forecast`, snapshot forecast arrays, city, washout and their direct consumers. Check `server/verdict.js`, `public/js/panels/{forecast,hazePlan,city-dashboard,ranking,citizen}.js` and Story. Distinguish calendar means from elapsed-hour map frames and real measurements. Keep raw and corrected values labelled. Match rain and PM on target day. Invalidate relative-day views across midnight even when old data remain cached.
4. Missing forecast fields must render as gaps. Suppress comparisons without both endpoints. Keep compatibility for existing API clients using additive availability/date metadata where necessary. Suppress unverified future scores from the existing comparison and explain insufficient coverage when the list is empty. For genuine comparisons describe the actual endpoint and covered provinces. The current “trending worse” filter compares the final score against now and can miss an intermediate peak. The projected formula omits the trend term. Make the explanation match the calculation and preserve weights, alert thresholds and cooldowns.

**Pass** with R4 corrected, no false reassurance during model outage, same-day results unchanged and no double bias adjustment. Cover month/year rollover, different browser time zones, exact expiry, missing middle day, incomplete provider arrays, a newer partial run, mixed rain and CAMS runs and a recovery after midnight. Compare warning eligibility using fake transports. Any policy change beyond fixing the target date goes back for approval.

## 3 · Make existing analysis interpretable

- **Daily totals.** Preserve the public reading counts and mixed-source series for compatibility. For the existing “stations” line use distinct Air4Thai station keys per Bangkok date at each existing inclusive threshold. Add separate fields in the same response if needed. The higher count is a subset. Include the reporting station denominator in the existing caption. Keep an explicit distinction between no ground coverage and zero stations over a line. Label the daily maximum's source population, or compute a ground-only maximum alongside the count and label it consistently. Recommended default is ground-only for this chart.
- **Dates and gaps.** Query exactly the requested Bangkok calendar window and exclude future observations outside tolerance. Roll the 30-minute cache across date changes. Replace `unhealthy[0]` and last-bar highlighting with date matching. Keep a missing day as a gap and mark today as partial. Preserve real zeros for both PM and rain. In the rain caption identify a rolling 24-hour gauge maximum. Make chart dates and units readable in both languages.
- **What changed.** Keep Watch points, PM concentration and forecast change distinct. The ranking arrow uses a stored reference refreshed about every 30 minutes. Show the actual comparison interval from the reference timestamp, otherwise omit the unsupported interval. Avoid implying that a score increase equals a measured PM rise. Preserve the required methodology sentence. Use reporting provinces as the denominator for dust load. Zero reporting provinces must produce an unavailable state. Keep the regional donut labelled as a sum with province counts.
- **Keep the server responsive.** The daily route uses synchronous SQLite. Combine compatible aggregates, bound indexed reads and avoid extra full-history passes. Compare `EXPLAIN QUERY PLAN`, cold and warm timings for 1, 14 and 90 days on the same isolated synthetic dataset. Verify repeated warm requests avoid the scan. Keep existing serialized cache warming and prevent stale client cache hits from resetting freshness.

**Pass** when R5 reports 1 of 1 at both thresholds, two distinct stations count twice, repeated readings count once, fusion-only coverage yields no station statistic, missing today never inherits yesterday, and the chart and caption agree. Check 37.4/37.5/37.6 and 74.9/75.0/75.1. Preserve the existing distinction between screening categories and inclusive alert triggers pending a policy decision. No change to scientific constants or frozen paper methods.

## 4 · Refine the current screens and prove the result

I reviewed saved candidate renders from the previous browser run. [English phone](/Users/axiom/.codex/visualizations/2026/12/12/01a26b45-0da5-7622-885d-98c95e633766/airdash-dec13/final/story-en-390.jpg), [Thai tablet](/Users/axiom/.codex/visualizations/2026/12/12/01a26b45-0da5-7622-885d-98c95e633766/airdash-dec13/final/story-th-1024.jpg) and [English desktop](/Users/axiom/.codex/visualizations/2026/12/12/01a26b45-0da5-7622-885d-98c95e633766/airdash-dec13/final/story-en-1440.jpg) all give the largest number to the analogy. In English the actual PM figure starts at y747 of 844 and y770 of 900. The [expanded phone ranking](/Users/axiom/.codex/visualizations/2026/12/12/01a26b45-0da5-7622-885d-98c95e633766/airdash-dec13/final/rank-expanded-en-390.jpg) displays 73.8, 74 and 73.8 for the same reading, with “Watch” separated from its value. The [desktop Overview](/Users/axiom/.codex/visualizations/2026/12/12/01a26b45-0da5-7622-885d-98c95e633766/airdash-dec13/final/overview-older-en-1440.jpg) also illustrates repeated place names. External map tiles were blocked in that fixture.

1. Reorder existing Story elements in `public/index.html`, `public/js/story.js` and `public/css/story.css`. Lead with place and PM2.5 in µg/m³, then source, age and reporting scope, then the existing persona guidance. Keep the analogy lower with its all-day condition and the separate 24-hour reference. Preserve the selector, language control, Dashboard and regional links. When stale, lead with last reported or unavailable, clear unsupported current advice and check that derived comparisons clear on data loss.
2. In Operations, align visible and spoken PM precision across header, ranking, expanded evidence and station details. Keep one decimal where supplied. Retain compact map symbols with precise detail. Keep score labels beside values, remove repeated location text when identical and place the station link beside its evidence. Preserve both ranking modes, official-source qualification, actions and keyboard disclosure. Edit only the relevant selectors in `public/css/{layout,components,instrument-header,city-dashboard}.css`. Replace static claims that all values are real-time with accurate existing-source wording.
3. Render before and after with the same local fixtures at 390×844, 1024×900 and 1440×900 in Thai and English. Add 320 and 770 px for rankings, long names, text enlargement, keyboard navigation, reduced motion, permission denial and an expanded row during refresh. Record first/second/third reading priorities, top and bottom occupied pixels and percentage, focus, clipping, overlaps and scroll position. Keep PM, place, age and action visible together on the standard first screens. Target PM in the upper half without shrinking type, clipping or hiding functionality. Follow the MSH law and obtain an independent visual check before claiming a pass.

### Verification for any approved subset

Run from the isolated candidate. The first six checks passed individually during this review. Run them alongside each relevant new regression, then run the complete suite once on the final revision.

```sh
node scripts/test-feed-age.mjs
node scripts/test-pm-public-evidence.mjs
node scripts/test-snapshot-deadline.mjs
node scripts/test-pm-observation-ingest.mjs
node scripts/test-ranking-comparison.mjs
node scripts/test-haze-plan.mjs
node scripts/test-cache-warmer.mjs
node scripts/test-audit-reliability.mjs
node scripts/test-regional-refresh.mjs
node scripts/test-backup-storage.mjs
node scripts/test-frontend-syntax.mjs
node scripts/check-consistency.mjs
TMPDIR=/private/tmp npm test
git diff --check 9062047..HEAD
git status --short --branch
```

- If assets change, verify the next free asset token and worker cache against all candidates, then dry-run `node scripts/bump-version.mjs --dry-run`. Expected next pair is 2.4.144 and v161 if still free. Bump once after content is stable. Verify imports, worker shell and offline upgrade. Keep the deployment receipt untouched.
- Use an isolated loopback preview on a free port with real assets, in-memory route fixtures and blocked external writes. Avoid starting the production scheduler. Set `QA_URL` explicitly to the preview base for `scripts/test-story-outage-live.mjs` and the preview's `/ops.html` for `scripts/header-width-gate.mjs` with `QA_LANG=th` and `en`. Test cold failure, warm fallback, HTTP 200 mirror, hung science, invalid JSON, lost SSE, delayed response, foreground return, offline shell, no worker-cached API entries and recovery. Verify old client/new API and new client/old API combinations.
- Recheck My Area, station details, Overview, forecast, ranking, regional controls and the camera panel with a deterministic local fixture. Record external camera feeds and tiles as unverified unless directly observed. Capture exact SHA, commands, exit codes, traces, screenshots and a short **Found / Changed / Verified / Remaining** report. Include request counts, timings, compatibility risks and a hold or release recommendation. Reject regression in valid alerts, dates, current claims, accessibility or foreground stability. Leave each change reversible by commit. Stop before pushing or publishing.

## 5 · Separate operational decision

**5A. Read-only diagnosis and rehearsal.** Recheck local service identity, coverage at two points spanning an expected provider update, archive receipt age and movement, expected volume identity, launchd job status and recent backup logs. Compare the existing watchdog proposal against the running configuration. Check the mirror report by hostname and data center where accessible. Distinguish a successful live response from a fallback HTTP 200. Look for age progression after a scheduled run. Rehearse the missing-volume, missing-file, timeout and stale-response cases with mocked commands. Report every degraded component separately even if the current watchdog summary says zero unresolved problems. This approval alone permits no operational changes.

**5B. Recovery and activation require a later decision with verified targets.** Establish the intended archive device and job, safe free space and rollback. Verify latest encrypted backup recovery into a disposable isolated location, SQLite integrity and sampled continuity. Never restore over the hot database. Require an advancing archive receipt and protected trim checks before calling history recovered. If the watchdog is separately activated, verify an actual scheduled run and a fresh mirror in the tested location. Preserve the prior job configuration for rollback. Deployment needs its own decision and verified last-good backend and Pages identifiers.

## Approval and handoff

- **Approve 1–4** authorizes isolated implementation and verification only. This is the recommended default for an unqualified approval.
- **Add 5A** authorizes the separate operational review and rehearsal.
- **5B and publication remain held.** No alert-policy, clinical-guidance, branding, data-retention, infrastructure or durable-messaging change is included.

> Sol 6.2, read the approved sections of `/Users/axiom/AirDash/docs/audits/STABILIZATION-PLAN-2026-12-13.md`. Start from the held 9062047 candidate in a new isolated worktree. Reproduce the relevant R cases before fixes. Keep each plan independently reversible, record evidence as you finish it and run final verification on the exact resulting revision. Stop with a concise recommendation and unresolved decisions. No production changes or external sends.
