# AirDash review and next release plan

**13 December 2026 · Bangkok · Proposed for approval**

Strategy and planning by GPT-6.3 Astra. Execution after approval by GPT-6.2 Sol.

## Decision for the owner

**Keep the release on hold. Approve A–C below for an isolated candidate and a release decision.** First establish what the operator can recover. Then make sure a reader and a subscriber can tell which reading is current, where it came from and whether a warning was actually issued. Finish the December 6 audit's missing checks on the resulting revision. The highest-value new work is to follow the same observation through the whole system. The existing audit tested many of these parts separately.

| Batch | Deliverable | Estimated Sol sessions | Approval boundary |
|---|---|---:|---|
| A · Establish the baseline | Operator incident brief, branch map, runnable offline tests, review register | 1 | Read-only operational inspection and test-only changes in isolation |
| B · Correct the evidence | Reproductions and narrow fixes for ingest, reporting, alerts and the public view | 2–3 | Preserve scoring, health policy, retention, subscriber state and historical records |
| C · Prove the candidate | Independent watchdog patch assessment, exact-revision suite, bilingual browser evidence and go/hold report | 1–2 | Prepare for review only. No rollout |
| D · Separate decisions | Branding integration, recovery operations, durable messaging, forecast research, privacy policy | Deferred | Each requires its own decision |

Estimate assumes working local browser dependencies and usable fixtures. A review-only approval covers A's read-only steps and B/C inspection and reproductions without repository edits. A–C approval also permits isolated local commits, test fixtures and minimal repairs in the named paths. No change to the live checkout, deployment, push, merge to main, restart, job scheduling, mounting, backup restoration, data deletion, provider calls or real notifications. Do not run a production watchdog as a test. Report a newly observed outage or credible loss of data immediately and continue independent offline work.

## Evidence already available

### Operational priority

At 00:21 on December 13 the configured `/Volumes/Data` was absent. The last local AirDash receipt was ID **31063989**, written December 9 at **11:28:53 ICT**, about **84 h 52 min** earlier. The server logged an unavailable archive with `ENOENT` at 00:16. Its stale threshold is 48 h. The December 11 monitoring note also recorded a missing shared scheduler entry while the volume was available. Verify both conditions separately. The cause and any replacement schedule remain unknown.

The December 12 backup log records internal mode, SQLite `quick_check` success and a 284,459,096-byte gzip. The offsite log records an encrypted 284,528,736-byte upload at 03:50. This says nothing about restoring that object or recovering the long-term archive. At midnight the watchdog logged responsive local, tunnel and public checks alongside a **141,270-second** snapshot mirror age, degraded backup coverage and unavailable free-text chat. Its final count was zero unresolved problems. The reported USB age of 9,999 h is a missing-file sentinel in `ops/health-watchdog.sh`, not an elapsed time. Local logs describe samples. Current service version, actual archive contents, cause of the missing mount and device delivery were not checked.

### Source and release inventory

| Local ref | What is there | Disposition |
|---|---|---|
| `main` and local `origin/main` at `be10d0e` | 2.4.140, worker cache v157. The local deploy receipt agrees. | Baseline for comparisons. Recheck refs and runtime independently. |
| `audit/six-month-2026-12-06` at `d592eda` | 82 changed files against main, 2.4.141, v158. Includes notification, interpretation, manuscript, operations and ticker fixes. | Start here after confirming ancestry. Preserve the full chain, including the final ticker commit. |
| `fix/depa-audit` at `7767ddf` | Direct child of main, 71 changed files, 2.4.142, v159. Its changelog also assigns 2.4.141 to branding. Removes some exposure analogies and changes credits and visual identity. | Review differences now. Keep the branch intact and obtain a product decision before incorporating those edits. |
| `codex/watchdog-snapshot-refresh` at `bca9db0` | Direct child of main, six added lines in the watchdog. | Test as a separately reversible operations change. |
| `cdc1277` and `0aba89b` | December 7 backup snapshots. The latter has the same tree as the audit candidate. | Historical evidence. Preserve the existing modified monitoring file and untracked audit folder and plan on main. |

The two frontend branches touch 66 common files. Comparing each to main after normalizing 2.4.140–142 leaves changes on **both** sides in `CHANGELOG.md`, `public/css/components.css`, `public/index.html`, `public/js/boot.js`, `public/js/story.js` and `public/sw.js`. This is a review shortcut. It cannot predict merge conflicts or account for one-sided changes such as the manifest, ops page and translations. Review the actual diffs before applying anything.

Read the [December decision](2026-12-06-six-month/README.md), [backend findings](2026-12-06-six-month/backend.md), [independent review](2026-12-06-six-month/independent-review.md) and [interface gaps](2026-12-06-six-month/interface.md) from the original checkout if absent from the worktree. Earlier checks stopped during archive smoke on `66d8850`. The later 19/19 headline checks on `d592eda` cover a narrower path. Neither supplies a complete run on the next revision.

### New planning probes

Node 22.22.2, synthetic records, in-memory SQLite, mocked HTTP and inert push transports. Loaded candidate server modules from Git and called the GISTDA collector, alert engine and, in a separate run, risk and science calculators. Ticker checks used the existing test's minimal DOM approach. These are reproducible examples, with no estimate of frequency in production. Sol should turn them into durable regression tests.

| ID | Candidate input | Observed result | Priority |
|---|---|---|---|
| E1 | GISTDA province 10, valid names, PM 52, missing `dt` | Collection time became observation time and generated a level-2 alert. A separate row missing both names caused a SQLite binding exception in the fixture. | High |
| E2 | Province 13, PM 20 dated 30 minutes ahead, then PM 52 dated now | Both rows were added. The future 20 stayed in `latest` and the 52 produced no threshold alert. | High |
| E3 | One batch with PM 99 three hours old and PM 15 now in different provinces | The bus published 99 as the highest reading with severity 2. This was a `datum` event, distinct from an alert or send. | High |
| E4 | No ground reading. Province 10 has only a 12-hour-old 24 h average of 82. Province 50 has 12-hour-old hourly PM 85. | For 10, risk returned PM 82 and a danger card while science returned null PM. For 50 both returned 85 and the risk card was danger. Browser impact still needs verification. | High |
| E5 | Recent `pm25_spike_suppressed` severity 0 alongside a valid warning | Both received ⚠ in Thai and English on main and the candidate. The snapshot includes the most recent ten alerts of any severity. | High |
| E6 | Fresh PM 37.5 and 75 at distinct stations | Alerts fired at severity 2 and 3 respectively. The UI level function includes equality in the lower band and the story uses strict greater-than. Alert text rounded 37.5 to 38. | Policy review |

## Execution instructions for Sol

Work serially. Reuse this file and one short findings register across sessions. Each row needs ID, revision, fixture or observation time, expected and actual behavior, user impact, status, command and exit code, evidence path, remaining limit and owner. Use pass, fail, unverified or inapplicable. Keep private data, destinations, keys and raw logs out of the report. Save large artifacts in a private temporary directory on a verified available volume. Keep the small redacted report under `docs/audits/<execution-date>-candidate/` in the isolated checkout. At each boundary record what passed, what remains open, where the evidence lives and the next command. Do not reload the full audit, generated assets or six months of logs.

### A1 · Triage storage and service continuity first

1. Check time, actual configured DB and archive locations without printing secrets, volume identity, free space and recent pressure. Compare `data/.archive-receipt.json`, `logs/archive.out.log`, `logs/err.log`, `logs/backup.log`, `logs/offsite.log` and `logs/watchdog.log`. Check loaded status and last exit of the shared archive job in the appropriate launchd domain. A plist on disk alone proves little. Inspect the latest available records, including any recovery after this plan.
2. Use bounded serial health reads at localhost:28341, canonical Pages and custom domain if available. Confirm `x-service`, version, disk, archive age and availability, PM observation coverage, source cooldowns and degraded dependencies. Read `/api/__edge/mirror` before any snapshot GET that might warm it. Record host, location if visible, mirror age, response mode and elapsed time. Avoid repeated warming, probes under pressure and any full live DB scan.
3. Trace `ops/archive-longterm.mjs` → `server/retention.js` → `server/opsSentinel.js`. Verify receipt advancement and protected trim separately. In fixtures cover absent volume, same-device directory, receipt ahead of live IDs, unavailable archive and excessive backlog. The two-day live trim limit applies to eligible backlog age. Receipt age alone cannot establish that backlog. Never advance receipts by hand.
4. Return four independent statuses for live collection, internal snapshot, encrypted offsite recovery and historical archive. Escalate missing volume or scheduler to the shared host operator with the last good time, current evidence and next verification. Recovery requires the intended device, successful scheduled copy, advancing watermark, sampled continuity and protected trim evidence. An overdue archive blocks recovery sign-off. Work on offline correctness can proceed.

### A2 · Establish a reproducible baseline

```sh
git status --short --branch
git worktree list
git branch -avv
git rev-parse HEAD origin/main audit/six-month-2026-12-06 fix/depa-audit codex/watchdog-snapshot-refresh
git merge-base be10d0e d592eda
git diff --check be10d0e d592eda
node --version
python3 --version
```

If refs moved, record the new delta and preserve later fixes. Resolve incompatible ancestry before integrating. Use a new `codex/` branch and attached Git worktree under `/Users/axiom/.codex/worktrees/<name>/AirDash` from the verified audit tip. Leave the prunable depa worktree registration alone. Confirm working directory before every write. Use `:memory:` or disposable SQLite files, mock outbound calls and keep the normal scheduler off. Inspect scripts for side effects. Never bind the live port.

The suite has 98 chained commands at planning time. Five top-level tests are outside the direct chain. The Python methods suite is invoked indirectly by preprint. That test hardcodes `/Volumes/Data/agent-scratch` in `scripts/test-paper-methods.py`, and `scripts/test-preprint.mjs` defaults there too. Setting `AIRDASH_PAPER_BUILD_DIR` only addresses the latter. Reproduce once, then use system temporary directories with existing explicit overrides preserved and clean up only self-created fixtures. Keep the frozen inputs and assertions intact. Verify with the volume absent. Check the absolute Playwright import in `scripts/test-camera-copy-live.mjs` and the fallback in `scripts/test-story-outage-live.mjs`. Prefer the existing environment override pattern. Verify ignored Leaflet assets and fonts in the isolated preview before diagnosing a blank route.

**Exit A** — report host limitations and all candidate refs, run the focused tests below once to record existing failures, and identify any remaining environment dependency. No broad refactor or test suppression.

### B1 · Repair observation eligibility before presentation

Read `server/sources/{gistda-pm25,air4thai,thaiwater-common}.js`, `server/db.js` around `insertReading`, `server/observationCoverage.js` and `server/alerts.js`. Start with E1–E3 as failing fixtures through the actual source runners. Use the patterns in `scripts/test-alerts-fixes.mjs` and `scripts/test-observation-reliability.mjs`. Freeze the clock, mock fetch, capture bus events and stub all channels. Run in UTC and Asia/Bangkok.

1. Define validity, storage eligibility and live eligibility independently. Preserve GISTDA's documented Bangkok wall-clock convention for its mislabeled Z suffix. Validate the source format before truncation. Reject undated or malformed observation times from the current path. Count rejected rows without raw payloads. Test missing names, incomplete province metadata and a valid sibling in the same batch. One malformed row must not lose valid peers.
2. Address the gap between the DB's two-hour future tolerance and the PM live gate's five minutes. Prefer a narrow source-specific guard before a bad time can occupy `latest`. Keep valid late history and deduplication. Avoid a global DB tolerance change affecting unrelated feeds. Cover an already-present future row, expiry and normal recovery. If existing rows would need repair, document the exposure window and return that decision separately.
3. Use the same eligible observations for source-level “highest” events and their counts. Trace Air4Thai's corresponding aggregation, actual SSE consumers and the distinction between a stored historical batch and a current event. Confirm stale or rejected peers cannot corroborate a spike, fire an alert or win a current superlative. Check duplicate batches and a high stale reading followed by a high current reading. Document crossing policy before changing re-alert behavior.
4. Test exact boundaries at 90 minutes old and five minutes ahead, just outside each, invalid dates, local midnight, zero, missing values and out-of-order arrival. Verify DB history, latest, coverage, alert ledger, cooldown, bus and mock sends separately. Bump the affected collector's source version for parser changes per `server/scheduler.js`. Record first-boot fetch implications.

### B2 · Carry measurement evidence through to the reader

Trace `server/risk.js` and `server/science.js` through `server/verdict.js`, `server/api.js`, `public/js/headline.js`, `public/js/story.js`, `public/js/main.js` and `public/js/panels/{header,citizen,ranking}.js`. Reproduce E4 with real calculators and serialized API fixtures before changing behavior.

* Document the existing windows. Coverage and candidate live alerts use 90 minutes, ground aggregation and nearby evidence allow about six hours, and GISTDA fallback allows 26 hours. Avoid applying a single cutoff to historical calculations, forecasts and live warnings.
* Preserve the winning value's source, metric, averaging period where known, and actual observation time together. Keep hourly and 24-hour timestamps independent. For mixed stations, use the chosen station's clock. Distinguish response time, model time and observation time. Use additive fields if needed and test both old and new response shapes. Preserve historical scoring and existing API consumers.
* Proposed public rule for approval with B — reserve “current” wording for observations inside the existing coverage window. Label older evidence with its age, fusion estimates with their source, and averages with their period. With no comparable reading show unavailable or last known. Never silently substitute a daily average into an hourly comparison. Keep unrelated research computations unchanged. Where a policy or API change is required, present options and hold only the affected change.
* Exercise current ground plus newer fusion, stale ground plus fresh fusion, average-only, older hourly plus newer average, no PM plus high composite, and a stale cached payload after refresh failure. Compare selected province, national worst, story, My Area, rankings and alert evidence in both languages. Explain legitimate scope differences. Verify the old client with the new API and the new client with missing metadata.
* For E6 build a table at 37.4, 37.5, 37.6, 74.9, 75 and 75.1 across display, direct warning, forecast, verdict and rounding. Check the project's intended alert policy and original authoritative references for any public interpretation. Retain full precision for decisions. Do not silently change trigger thresholds or clinical guidance. Flag unresolved policy choices with the affected example.

### B3 · Keep the ledger, ticker and notifications consistent

Extend `scripts/test-headline.mjs` with E5, more than six suppressed rows before a genuine event, a valid severity-1 notice, old and future dates, a station improvement and a forecast crossing Bangkok midnight. Filter ineligible rows before limiting ticker items. Preserve audit rows and the historical Alerts pane. Check that yesterday's relative forecast wording cannot imply a new forecast day. Keep a dated context or withhold ambiguous live text.

Replay [B1–B7 and B11](2026-12-06-six-month/backend.md) through `server/forecastAlerts.js`, `server/telegramPush.js`, `server/linePush.js` and `server/line.js`. Include immediate, scheduled and broad broadcasts, mixed AQI/PM, 38 tomorrow and 76 the next day, same-province duplicates, escaping, stale neighbours, sustained improvement and escalation. Mock success, concurrent attempts, 429, 5xx, timeout and permanent rejection. Check reservation release and subscriber counts. Independently test broad-batch behavior after 429 and restart. Report event recorded, queued and provider acknowledgment separately. Device receipt remains unverified. Defer a durable outbox or schema change.

**Exit B** — each confirmed defect has a failing baseline case, minimal change, passing regression and unaffected neighbour case. Include remaining disagreements and the smallest rollback unit. One isolated commit per coherent fix. No new measurement policy by accident.

### C1 · Review the remaining system and isolate the watchdog change

Maintain a coverage table by subsystem. For each row link the prior evidence, files changed since that evidence, test run on this candidate, result and gap. Review every changed source file and classify generated version-only edits separately. Treat untouched areas as inherited evidence until retested. Limit new repairs to A–C. Record other findings by impact and reproduction.

| Area | Read and exercise | Acceptance |
|---|---|---|
| Persistence and collection | `server/{db,scheduler,retention,diskGuard,opsSentinel}.js`, `ops/{archive-longterm.mjs,backup-db.sh,offsite-r2.sh}` | Failed transaction preserves original error. Source cooldown survives restart. Missing external storage cannot authorize trimming. Backup fallback is labelled. |
| Public API and privacy | `server/{api,http}.js`, webhook and export guards, `functions/api/[[path]].js`, `public/sw.js` | Existing defensive fixtures pass. Private responses stay out of public caches and exports. No real subscription or user data in fixtures. Inspect Ask fallback and document retention gap. |
| Regional and visual evidence | `server/{regionalOverviewCache,regionalFires,wind,region}.js`, `server/vision/`, `public/js/region.js` | Warm, cold, stale and missing states are distinguishable. Wind time, level and direction agree after country change. Camera evidence cannot become measured PM. |
| Research and forecasts | `paper/analysis/derived.py`, `paper/data/`, `server/{forecastBias,forecastAlerts}.js`, [science](2026-12-06-six-month/science.md), [research](2026-12-06-six-month/research.md) | Frozen derived values rebuild with stated exclusions. Check calendar day versus rolling window, missing hours and dated messages. No publication changes or claim of winter skill from the earlier lead-zero sample. |

For `bca9db0`, inspect the mirror report, cache key, stale headers and `ops/health-watchdog.sh` section 3b. Syntax-check the candidate with zsh. Exercise just that section using a mocked curl and captured arguments. Retain the fixture. Expect exactly one query-free snapshot GET when missing or older than 3,600 s, none at 0, 3,599, 3,600, invalid or unreadable age. Test 3,601, request timeout, origin failure and HTTP 200 served from stale cache. A successful GET alone cannot prove mirror refresh. Keep warnings meaningful and preserve the existing schedule and time budget. Assess the missing USB sentinel and the misleading overall summary separately. Propose wording that distinguishes a missing device, a stale observed file and a recent encrypted upload. Keep activation and post-schedule verification for the operator. Do not couple this patch to the application release.

### C2 · Verify the revision Sol proposes to ship

**Focused commands for A and B.** Run relevant groups during repair and record individual results. On an inherited failure retain the pre-fix output and continue independent groups. Register new deterministic regression tests in `package.json` if they are separate files.

```sh
node scripts/test-observation-reliability.mjs
node scripts/test-alerts-fixes.mjs
TZ=UTC node scripts/test-alerts-fixes.mjs
TZ=Asia/Bangkok node scripts/test-alerts-fixes.mjs
node scripts/test-audit-reliability.mjs
node scripts/test-verdict-explain.mjs
node scripts/test-headline.mjs
node scripts/test-telegram-bind.mjs
node scripts/test-line-quota.mjs
node scripts/test-ops-sentinel.mjs
node scripts/test-hot-tier.mjs
node scripts/test-backup-storage.mjs
python3 scripts/test-paper-methods.py
node scripts/test-preprint.mjs
```

**Asset identity.** Freeze the reviewed content first. If frontend assets changed, check all current refs and deployment evidence. Reserve a token and worker cache unique to this build. With today's refs, target **2.4.143 and airdash-v160**. The bump tool increments the cache by one even with an explicit token. From v158, one bump alone produces the depa branch's v159. Dry-run the bump, use `npm run bump -- 2.4.143` if still free, then advance both `public/sw.js` CACHE and `public/js/boot.js` shell together to the unused value. Verify no mixed imports, stale precache references or conflicting changelog entries. Document the held candidate accurately. A fresh checkout may lack the ignored deploy receipt. Compare against the original read-only receipt and actual release evidence separately. Never use `--record` during review.

**Final commands.** Pin the candidate commit, inspect the complete diff against the verified baseline and run once with adequate host headroom. The archive smoke fixture creates 600,000 rows for its interruption case. Use isolated writable temp space, one heavy job at a time. Move the suite to an isolated runner if shared-host pressure recurs. Keep all checks intact.

```sh
git rev-parse HEAD
git status --short
git diff --check be10d0e HEAD
git diff --check
node scripts/test-frontend-syntax.mjs
node scripts/check-consistency.mjs
node scripts/check-bump.mjs
npm test
node scripts/test-backup-storage.mjs
git status --short
```

Record exit status, first failure, elapsed time, runtime versions and final script reached. An interrupted chain is incomplete. Review the exact final diff and rerun affected checks after each correction. Repeat the complete gate if the tested release content changes. Store receipts outside the tested revision.

### C3 · Demonstrate the public tasks

Use an isolated loopback preview with a free checked port, real candidate assets, fixture-backed API and no external writes. Never start `server/index.js` for the preview. Use candidate-generated responses for changed APIs. Label saved production payloads as compatibility fixtures. Check bundle and font requests, blocked dependencies, console errors and dimensions. Set `QA_URL` explicitly for browser scripts so a default cannot hit the live service. Use the project MSH law, `STYLE.md` and `anti-slop-design` when reviewing the rendered interface.

| Task | Required evidence |
|---|---|
| Landing → local PM → action | TH and EN at 390×844, 1024×900 and 1440×900. Fresh, older estimate, unavailable and recovery states. Confirm source and age stay next to the right value. |
| Operations → My Area → ranking → Alerts | Same six main views. Select a province, deny geolocation, expand and collapse a long name, change language, refresh and revisit. Verify keyboard focus and dismissal, ticker versus ledger, and no old all-clear. Add 320 and 770 widths for expanded and collapsed ranking in both languages. |
| Region → Myanmar and Indonesia | Same three main widths and both languages. Change country, hour and altitude. Check wind direction, fire time and rain or flood source. Exercise warm refresh failure and cold origin outage. Record the limitation that the regional route lacks a cold edge mirror. |
| Research → preprint | Include the missing Thai 390 and 1024 states, PDF render, zoom, keyboard and failure recovery. Smoke-test install, download, Ask fallback and More. |
| Returning visitor | Separate browser context with service worker enabled. Load the prior shell, upgrade, reload and simulate offline. Confirm consistent assets, labelled stale data, recovery and no unintended API caching. |

Run the browser tests against the isolated preview. Set `PREVIEW` to the origin without a trailing slash and verify it before running. Check Chrome and Playwright resolution first.

```sh
node scripts/test-header-gate-live.mjs
QA_URL="${PREVIEW:?set isolated preview origin}" node scripts/test-story-outage-live.mjs
QA_URL="${PREVIEW:?set isolated preview origin}" node scripts/test-camera-copy-live.mjs
QA_LANG=th QA_URL="${PREVIEW:?set isolated preview origin}/ops.html" node scripts/header-width-gate.mjs
QA_LANG=en QA_URL="${PREVIEW:?set isolated preview origin}/ops.html" node scripts/header-width-gate.mjs
```

Capture populated screens and paired before/after evidence for changed layouts. Record chrome height and percentage, first useful result, hierarchy, scrolling, clipping, focus, readable type, 44 px targets and preserved functionality. Report **Found · Changed · Verified · Remaining**. A missing route, skeleton or failed browser launch stays unverified.

### C4 · Owner decision and rollback

Return a one-page recommendation with candidate SHA, changes by finding, before/after evidence, full suite receipt, browser coverage, operational risks, remaining decisions and the separate watchdog verdict. Rate each capability ready, limited, blocked or unverified. Block promotion for misleading active warnings, lost valid evidence, a broken core task, an unresolved material privacy or data-loss risk, or missing exact-candidate proof. Explain which release components each blocker affects. A working dashboard cannot certify archive recovery.

Identify the last verified backend revision and Pages deployment separately. Document compatibility in both directions, including cached clients. Proposed rollback must preserve the hot DB, receipts and subscriber history. Call out any return to known old alert behavior. For a later approved rollout verify service identity, next scheduled ingest and alert eligibility without test sends, canonical asset bytes before the custom domain, cache convergence and the next scheduled watchdog receipt. **Stop at the recommendation.**

## D · Subsequent work in priority order

1. **Operator recovery** is urgent and independent of coding. Decide who restores the shared volume and scheduler. Then separately authorize a scratch-only restore of the newest encrypted backup and proof of historical archive recovery. Report recoverable timestamp, integrity result, elapsed time and gaps.
2. **Public identity and exposure language.** Decide whether to adopt depa/Mobile AI branding and whether to remove the remaining cigarette analogy. Review each independently against the bilingual task evidence. Port selected edits onto the verified candidate, retain source and time qualifiers, regenerate asset identity and repeat affected gates.
3. **Notification resilience and Ask privacy.** Define acceptable retry delay, duplicate behavior and provider cooldown across restarts before designing durable delivery. Separately decide chat collection, retention, deletion and backup treatment. No subscriber migration or deletion under this plan.
4. **Seasonal validation.** Compare forecasts to persistence on identical issue-time, lead, place and averaging-window pairs. Include misses, false alarms, missing outcomes and uncertainty. Keep model scenarios, observed smoke and attribution distinct. Return manuscript changes to the authors for review.

## Handoff to paste into Sol 6.2 after approval

> Execute approved batches A–C of `docs/audits/REVIEW-AND-NEXT-SCOPE-2026-12-13.md` in AirDash. Read the plan from the original checkout before creating an isolated worktree. Start with the archive incident and verify current refs. Preserve all prior work. Reproduce E1–E6, make only the approved narrow fixes and record what still needs a policy decision. Reuse earlier evidence, keep a compact register and continue independent work if one check is blocked. Return the exact candidate, evidence and go/hold recommendation. Leave D, deployment, production operations and external communications for separate approval.
