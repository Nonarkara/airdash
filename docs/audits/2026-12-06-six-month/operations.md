# Historical and operational audit · 6 December 2026

Baseline be10d0ec8dd89c375e77eb9fdd36e41dfdc9f151. Node v22.22.2. Scope is 6 June 00:00 to 6 December 00:00 Bangkok, exclusive end. The first git commit is 16 July. The archived collector history and the HTTP watchdog have different starting dates. The audit samples on 6 December after the boundary are current checks.

```mermaid
flowchart LR
  S[Ground observations, satellite, forecast, flood and context feeds] --> J[Quota-aware scheduler]
  J --> H[SQLite hot tier and latest values]
  H --> T[Scores, forecast and regional evidence]
  T --> N[Local API and SSE]
  N --> C[Cloudflare tunnel and Pages proxy]
  C --> D[Thailand, regional and research interfaces]
  H --> A[Archive by AirDash row ID]
  H --> B[USB snapshot and encrypted R2 daily copy]
  T --> W[Alert qualification and batching]
  W --> P[LINE and Telegram provider acceptance]
  W --> N
```

## Live service and active jobs

Local, tunnel, canonical Pages, then custom domain returned AirDash 2.4.140 at approximately 18:28 ICT. One health read per origin, canonical 0.146s and custom 0.108s. Local 2.68s in that sample. Later canonical snapshot had 174 air readings, 77 province records, and generation at 18:33:20. Regional overview generated 18:28:25 had 191 observations, 11 country entries and available wind/fire/flood products. Only two countries had current PM reporting locations. Fires reported partial recent satellite acquisition (2/3 of feeds in the 390px capture). An available regional product does not establish native coverage for each country.

Health showed 21/21 configured source cadence, no error/cooldown flags, unconfigured IMERG and DustBoy. Air4Thai 174/186 within 90 minutes (newest 18:00), GISTDA 77/77 (newest 17:00). This is presence, not validity verification across the observation set. See scientific sample limits in [science.md](science.md).

Local launchd retained server and tunnel, watchdog minute 00, backup 03:17, offsite 03:50 and shared archive 02:00/05:00/11:00/15:00. Archive health watermark 30,414,986 with receipt age 3 hours and external device present. Observed disk usage fluctuated around the 92% warning boundary. The 18:00 watchdog saw zero unresolved problems and host page-in/swap pressure. At 18:28 the disk guard warned at 92.0% / 18.3 GiB free. Ask's LLM status remained unavailable with structured fallback. Changes to shared storage, load or service schedules require their existing owners.

## Public reachability record

Per Bangkok hour, classify a retained watchdog public check as success or failure. A duplicate in the same hour contributes one status only. HTTP Layer success does not establish fresh data, alert delivery or functioning browser controls.

| Bin beginning ICT | Calendar hours | Hours with pass | Hours with fail | Unknown |
|---|---:|---:|---:|---:|
| Jun 6 | 720 | 0 | 0 | 720 |
| Jul 6 | 744 | 0 | 0 | 744 |
| Aug 6 | 744 | 0 | 0 | 744 |
| Sep 6 | 720 | 191 | 1 | 528 |
| Oct 6 | 744 | 703 | 0 | 41 |
| Nov 6 | 720 | 719 | 1 | 0 |

There were 1,613 passes across 1,615 observed hour bins (99.88% of sampled bins), from 28 Sep 00:00 to 5 Dec 23:00. This is a monitor result with gaps. It gives no continuous uptime guarantee. The unknown October hours include the interrupted-host period described below. Missing monitoring during a host outage can bias the observed fraction upward.

| Incident | Evidence and duration bounds |
|---|---|
| 4 Oct, 20:00 ICT | Public unreachable recorded at 20:02, 20:07 and 20:10 in one hour bucket. At least 8 minutes between failure observations. See watchdog.log for original markers. |
| 24–25 Oct | Recovery record shows host reboot 24 Oct 16:25 and 25 Oct 23:13, absent archive after boot, disrupted backup and offsite, and a populated public UI at recovery. The 29.1s regional response under load survived the request. Continuous public outage and root cause remain unknown. |
| 25 Nov, 04:00 ICT | Two public checks failed within the hour, with offsite DNS trouble documented in contemporaneous monitoring. The following observed checks recovered. |
| 5–6 Dec | Disk warning recurred, cleared, then returned near threshold. No confirmed loss of service at audit checks. Host pressure remains a shared-machine risk. |

Prior paper reliability uses time between retained ingestion runs. It cannot substitute for these HTTP observations. An outage entirely between checks may be absent here.

## Recovery drill

The 6 December 03:17 hot database snapshot completed with SQLite quick_check and USB byte verification. Restored the matching 03:50 encrypted R2 object into protected scratch using the existing age identity. Downloaded 274,132,558 bytes and decrypted 274,065,462 gzip bytes, both match receipts. Decompressed 1,621,258,240 bytes, opened SQLite read-only and queried 31 table definitions and indexed observation timestamps. The broad reading range in the backup was 6 September 04:00 to 6 December 03:00 in database timestamps and includes heterogeneous model/observation times. It is not an exact loss window. Download started 18:28:02 ICT, database bytes were present at 18:30, schema and date query receipt by 18:40:01.

Backup covers the hot tier. The shared long-term archive has distinct retention and recovery requirements. Only mount, receipt and indexed content were checked here. Neither archive replication nor full-archive restoration has been established. Preserve a separate replicated-archive recovery decision. The existing deployment documentation incorrectly said offsite sync was absent and the archive documentation gave outdated schedules. Candidate 5e0b9ec corrects both.

## Handoff

- Baseline identity, loaded schedules, public reachability and decrypt/open drill recorded.
- Archive replication, older restore and full query coverage require explicit results below. A read-only health probe is not content integrity.
- Source records, receipts and screenshot evidence are separated from private payloads in the audit folder.
- Finish historical source matrix and restore integrity checks from existing scratch jobs. Do not substitute latest run counts or source uptime for observation coverage.

## Historical source matrix

[ingestion.csv](ingestion.csv) merges retained collector receipts by source database row ID with the verified snapshot. All 88,591 in-window runs were present in the archive for this extract. Earliest recorded run 16 July 23:46:02 ICT. June's empty bin and the first days of the July bin are lack of observed-live evidence. The CSV includes the first/last recording, daily coverage, longest gap between retained run starts, attempted runs, outcome and successful empty payload counts for each of 23 sources.

| Bin beginning ICT | Recorded runs | Marked successful | Success with zero rows seen |
|---|---:|---:|---:|
| Jun 6 | 0 | 0 | 0 |
| Jul 6 | 7,267 | 7,197 | 1,970 |
| Aug 6 | 10,059 | 9,947 | 2,812 |
| Sep 6 | 16,678 | 16,374 | 3,257 |
| Oct 6 | 26,201 | 25,932 | 3,555 |
| Nov 6 | 28,386 | 28,241 | 3,637 |

87,691/88,591 were marked successful (98.98%). 15,231 of the successful runs saw zero rows. Both template token-gated feeds had zero rows on every historical run, including 1,440 IMERG and 720 DustBoy runs in the final bin. Empty feeds can also be legitimate, so report empty success independently. Current health marks those two feeds unconfigured. Historical changes to cadence, scheduler restarts, and activation state invalidate a constant expected interval denominator across all feeds. Air4Thai's documented 60→15 minute cadence change is in ff44f96. For the stable 30-day November bin, the nominal checks were 2,880 Air4Thai and 720 GISTDA scheduled opportunities. Retained attempts were 2,866 and 718, with 2,856 and 716 successes. The largest between-attempt gaps in that bin were 56.9 and 128.2 minutes. Those counts describe execution, not fresh station or province records.

Regional wind first appears in the Oct 6 bin. FIRMS first appears in the Sep 6 bin. Their largest between-attempt gaps in the final bin were 24.1h and 13.0h. Myanmar and Indonesia have reference-only monitor entries in the live payload. Current regional observations can be used where supported and their age is known. Scenario wind, fire detection coverage and native PM measurement coverage remain distinct.

Retained receipt dates through 5 December include 128 completed nightly backups since 22 July and 54 acknowledged encrypted uploads since 11 October. Receipt absence earlier in the window is unknown. The scratch-decrypted gzip matched the verified nightly compressed output byte-for-byte at 18:46:41. This independently establishes readable recovery of the latest offsite hot snapshot and preserves its nightly integrity evidence. A host-loss rehearsal including new-machine credentials, service configuration and long-term archive remains unverified.

The older 30 November USB snapshot opened read-only with 31 tables and an Air4Thai reading at 03:00 Bangkok. Its 1,559,539,712 bytes match the original quick_check and copy-verification receipt. This was a secondary read drill on the retained verified object. In the archive/hot spot check, Air4Thai station 02t held 21 archived PM2.5 values on 15 August with zero present in the hot snapshot. On 4 December all 24 values matched on ID, timestamp and value. Air4Thai and GISTDA observation timestamps are Bangkok wall time in storage. Source-run timestamps are UTC. The time bounds match those distinct contracts.

Frozen preprint station daily inputs contain 14,357 unique station-days, spanning 17 July to 3 November. In the six audit bins there are 0, 2,657, 4,019, 3,820, 3,861 and 0 supported station-days in that frozen artifact. The last zero reflects the frozen input's endpoint. It is not a November–December outage. It gives no eligible hourly station denominator or satellite/province coverage on its own.

## Closeout pulse and halted checks

At about 19:01 the local health request timed out after 10s. After stopping the competing audit jobs, local, canonical and custom health answered in 5.66s / 6.08s / 5.88s with package identity 2.4.140, stale source cadence and disk warning at 93.7% / 14.3 GiB free. Watchdog independently reached public origin at 19:01 and found a 71-second-old edge snapshot. At 19:05 local health improved to cadence warning with 19/21 current on configured cadence, Air4Thai 157/186 and GISTDA 77/77 within 90 minutes, and no quota parks. News run reset, METAR timeout and GDACS timeout remained recorded. The 19:00 watchdog completion was not yet observed. The lag reflects sampled behaviour under host pressure. Cause and subsequent recovery remain unverified. No production or shared job was changed.

Under the approved load rule, stopped only audit-owned readers and test workers. Independent quick_check on the restored offsite file did not complete, and the full monthly PM observation sweep was interrupted. Keep the verified byte match, successful SQLite open, direct two-day reconciliation and frozen paper station-day evidence separate from a full archive audit. Historical site-hour validity, monthly eligible observation counts, latency percentiles and complete event/rollup reconciliation are unverified. The read-only replay script documents the intended PM station-hour and overlap query. Repeat on a verified archive copy when I/O headroom permits.
