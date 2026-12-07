# AirDash six-month audit · release decision

**Hold candidate 2.4.141.** Candidate `d592edaa84078b01408377b574fc1b891084411f` addresses confirmed defects in alerts, public interpretation and manuscript reproducibility. Production remains on 2.4.140. The final suite and populated candidate route checks need completed receipts before a production decision.

The scope was 6 June–5 December 2026 Bangkok time, with a separate December 6 service sample. The retained ingest record starts July 16 and the public watchdog record starts September 28. No availability or observation coverage is imputed before either record.

| Capability | Decision | Evidence and release condition |
|---|---|---|
| Thailand current readings | Ready with limits on deployed service | Air4Thai and GISTDA both supplied recent observations in the sampled health response. Coverage and averaging periods differ. The candidate qualifies recent values and 24-hour reference thresholds. Status at any later time requires a fresh check. |
| Myanmar and Indonesia regional watch | Ready as an evidence browser | Fire and wind were available from partial feeds. Neither country had an integrated official PM measurement feed. Trajectories support wind direction and speed at named hours and levels. Arrival, attribution and arriving AQI are unverified. |
| Forecast warnings | Blocked for launch clearance | Matched lead-zero replay favoured persistence over bias-corrected CAMS. The candidate fixes day and severity labelling. Burning-season warning skill remains unverified. |
| Live alerts and notifications | Candidate repairs verified on fixtures | Stale alerts, stale corroboration, broad station all-clears, fabricated immediate scores, batched AQI units and forecast day omission reproduced. Corrected paths exercised without real sends. Provider acceptance and device delivery require different evidence. Telegram transient errors now preserve subscriptions. |
| Regional flood context | Ready with coverage limits | Live regional feed present in sample. Outage, stale-data and deduplication behaviour exercised by existing fixtures. Report markers document events with source dates. They do not certify street-level conditions. |
| Ask | Degraded | LLM provider unavailable in audited state. Structured response fallback remains available. Privacy review found old chat records in the backup. Owner needs an explicit retention decision. |
| Hot database recovery | Latest offsite copy verified readable | R2 download, local decryption and SQLite read succeeded. Restored gzip matched verified nightly output byte for byte. Older USB snapshot opened. The new independent full integrity scan was suspended after service latency increased. |
| Long-term archive recovery | Unverified | Receipt and archive/hot match checked on samples. Additional offsite archive copy and clean-machine recovery require their own proof. |
| Frontend and research | Ready with named limitations for current reading | Real production renders and scoped before/after MSH review were completed. Full candidate route, selected error states and mobile/Thai preprint checks remain open. Published preprint layout and all seven figures reproduced. Statistical claims recorded for author review. |

## Priority findings

| Priority | Verified evidence | Candidate or next gate |
|---|---|---|
| High | Old sensor readings created fresh warnings and could corroborate a suspicious spike. A station improvement could imply the province was safe while a fresh neighbour remained high. | 801cb4a adds freshness and station scope. d592eda filters retained all-clear advice and stale events from the live ticker. The historical ledger remains available. |
| High | Immediate Telegram reported fabricated scores. Batched forecasts omitted forecast days. AQI batches printed mass units. Five mocked transient failure ticks deleted an eligible subscriber. | 801cb4a and b5e8e2a preserve trigger and forecast evidence, AQI units and subscriptions. Durable provider-wide cooldown and delivery tracking remain open. |
| High | The landing story/header implied compliance for short-window readings. A high composite or missing measured PM could claim current critical dust. Story claimed personal life lost and My Area implied smoke arrival from upwind fires alone. | 834e8ec, 8fb2d5b, 0d07ffa and 66d8850 qualify scope and source, preserve concrete precautions and separate forecast timing. |
| High | Shared host showed pressure and later a local health timeout. Cold region depends on the live origin. | Watchdog and offsite work on existing schedules. Shared-host fault ownership stays with existing operators. Candidate final verification is held rather than adding production load. |
| Medium | Published preprint's data rebuild expected statistics withdrawn from v2. Figure 2b clips two high pairs. Collecting process run starts do not establish HTTP uptime. | ec69627 fixes reproducibility. Paper publication edits and authorship statements require author review. |
| Medium | My Area location button used column width and put the help text up to 151px from its action. | 0e51eb0 fits the control to content. Independent TH/EN before/after geometry at three widths retains 44px target and visible focus. |

## Verification status

The complete command was started on candidate 66d8850 using Node v22.22.2. It emitted 301 PASS lines with zero explicit test failure diagnostics before the host safety stop in the archive smoke fixture. The suite did not complete. Syntax, consistency, passed suites and focused results have their narrower meanings. On final d592eda the change parsed, headline/ticker passed 19/19, the asset bump gate accepted token 2.4.141 and the diff whitespace gate passed. The earlier affected checks include 30 alert, 28 reliability, 27 verdict, 15 Telegram bind, 13 LINE quota, 4 paper methods and 24 preprint passes. Exact-candidate full suite, cold live-cache test and bilingual browser task matrix are still required. Resume them when audited host headroom allows. Current observations may remain available during a feed or archive warning.

## Candidate and rollback

Isolated local branch `audit/six-month-2026-12-06`, based on `be10d0e`. No schema changes. Backend and frontend deploy independently. Rollback uses the previous verified AirDash server revision and Pages deployment. Confirm canonical HTML/token and actual bytes before requesting new assets through the custom domain. Test current ingest through its next scheduled cycle and restore the prior alert copy/behaviour only via the reviewed rollback commits. Unchanged production remains the current reference. Resolve remaining gates with enough host headroom and explicit production shipping approval.

## Evidence index

- [Operations, archive and historical coverage](operations.md), [retained runs by source and month](ingestion.csv), [read-only aggregate script](history.py)
- [Science and alert validity](science.md), [backend and communications](backend.md)
- [Rendered interface and capture limits](interface.md), [independent review](independent-review.md)
- [Published preprint reproducibility](research.md), [approved audit plan](../SIX-MONTH-AUDIT-PLAN-2026-12-06.md)
