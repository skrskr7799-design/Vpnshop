# RM-03 · Data growth and operational observability

Baseline `fca8faf8dcc98627bf7b08e84c0da4e7c559a645` on PR 31. Candidate for independent review alongside [RM-02](V2_RM02_WORKER_SCHEDULING.md). Measurements below are synthetic. They do not qualify a production host or its backup repository.

## Operating model and growth drivers

Single and Split keep authoritative data on Core (Single collocates it with ingress). Edge has no database collector. Worker schedules sequential panel work, using transactional wakes, deadlines and reconciliation. Notifications leases encrypted outbox items. The existing optional Prometheus reads private process endpoints and the existing exporter under mzt_monitor. Alertmanager remains the only alert router. All new runtime counters are disposable. No decisions depend on a metric.

Append volume depends on successful reconciliations even with zero purchases. In contrast, simultaneous customers bound many live state tables, but leave their update churn unbounded. The [schema inventory](#schema-inventory) combines Prisma FK targets with example application sites and a mixed-load snapshot. Use these rates and constraints with each row in that inventory.

| Family | Events and history readers | Cost, failure mode and retention proposal |
|---|---|---|
| ledger | Subscription projection changes on grant, reversal, hold or boundary. Payment events, captures, corrections and allocations follow provider deliveries and ledger transitions. PeriodGrant records ordered entitlement, including adoption. Read for accounting, reconciliation, dispute and replay. | Immutable history indefinitely. Preserve provider keys, even for duplicate or declined events. Subscription is mutable current state. Replaying money to recreate history is unsafe. |
| authority | Each command, confirmation, policy/price change or privileged event. Read by command replay, forensic audit and admission. | Immutable command results and audit indefinitely. Mutable policy and active holds until explicit supersession. Keep price references and command keys. Age alone never frees a key. |
| panel | DesiredAssignment per projection, observation per applicable read-back, binding per subscription, findings per inventory/candidate, action per explicit operation. ContactTransition lives in binding JSON. | Evidence indefinitely pending review. Discovery runs may fan out across the entire panel even without a local match. No dropping closed findings or quarantines. Changes to indexed attributes and large JSON can force new index entries and TOAST writes. |
| runtime | Job per assignment, attempts and periodic sync update it. Lease per owner is repeatedly fenced. Heartbeat per worker instance. Cooldown keyed by instance on rate limit. | Operational with evidence exceptions. Retain jobs, epochs, generation counters and cooldowns. Never reset dispatch history. Investigate archival of terminal, superseded jobs after 180 days only with proven absence of recovery, FK, audit and dedup readers. Preserve existing one-day heartbeat cleanup. |
| identity | Account, names and factor enrollment change on registration and security events. Read by auth, recovery, ownership, staff security. | Keep live identity, security history and reserved names. Never recycle from an expiry inference. |
| temporary | Login, refresh, logout, challenge, OAuth, invite, proof and preview lifetimes follow user activity. | Ephemeral eligibility begins after protocol TTL **and** end of replay/revocation and forensic windows. Proposal for independent expired challenges only is TTL + 30 days. Retain linked family chains, consumed proof references, pending registration/name reservations and rate windows until dependencies are checked. |
| delivery | Enqueue per notice, update on lease/retry, delete on success or expiry. | Ephemeral under existing expiry only. mail/outbox.ts removes at most 256 expired rows per cleanup using SKIP LOCKED. Two-minute lease, six attempts and FIFO among available messages. Retrying an uncertain SMTP result can duplicate mail. |
| audience | Publication per offer change, campaign and recipient per selection/delivery, notice per eligible customer. | Preserve audience snapshots, deduplication and unread history. Investigate archive of completed transport metadata after 180 days only after proving replay independence. |
| support | Case, message and event per interaction. Cursor and read markers updated on views. | Case/audit history retained. Cursors are operational state, retained while targets exist. Body size and TOAST require workload-specific sizing. |

No new purge, retention policy, index, fillfactor or partitioning. Expiry checks and revocation invalidate access without guaranteeing physical cleanup. No general session/proof sweeper was established. A future approved cleanup would first enumerate incoming FKs, JSON/protocol references, legal holds and time bounds, then lock 100 eligible keys in deadline/key order with FOR UPDATE SKIP LOCKED, recheck eligibility, commit one short transaction and yield. Revisit skipped keys, stop on lock/replica pressure. Each removal produces heap WAL, dead rows and deferred index vacuum cost. Measure bytes/key, lock wait and recovery under replay first. No such rights granted to monitor or Worker. Use an explicitly authorized maintenance role, audited preview and verified isolated restore. Recover from backups into isolation and reconcile before using recovered data. Restoring expired credentials or replaying dispatches is prohibited.

## Observation evidence

`revision.queue.ts` settles a current revision with its own observed result and lease generation. `revision.processor.ts` consults prior remote identity, status and comparison for reconciliation and extension import. `subscriptions/store.ts` uses observations for adopted groups and prior matched state. `panel-adoption.ts` and PeriodGrant retain the source observation. Admin read routes show recent history by receipt, operational freshness uses max observedAt. Managed/Legacy trust, commercial issuance, contact transition and Verify-first require current remote proof, binding, identity and reservation checks. A history row cannot authorize the next write. Identical payloads can have distinct revision, time, epoch, provenance and ownership context.

PostgreSQL 17 control, progressively populated, one synthetic assignment. Total includes indexes. WAL and seconds describe the added block. Median SQL execution from four EXPLAINs, no client round-trip.

| Rows | Total bytes | Index bytes | Block WAL bytes | Insert s | Operational view ms |
|---:|---:|---:|---:|---:|---:|
|250k|91160576|30883840|137322100|3.193|0.771|
|1M|366264320|124026880|451093228|10.33|1.728|
|5M|1825636352|618151936|3104566594|61.64|1.093|
|10M|3648962560|1235255296|30230983285|96.65|1.112|

10M was a separate constrained run with max_wal_size 128 MB and 4,676,899 full-page images in the final block. WAL amplification there is a stress result. Do not extrapolate it as steady state. The existing latest-observation index covers the global maximum. An extra index would tax each insert.

### Lab-only alternatives

The capacity test used like-for-like indexed copies, 240k rows across 1k identifiers, one retained row per 24 for the checkpoint sample. It did not prove any event dispensable.

| Model | Measured cost or conditional estimate | History, recovery, latest read and migration |
|---|---|---|
| Full | 92,995,584 B, 133,526,290 WAL B, 2.854 s. Append and analyze, no freshness update. | Full lineage, indexed latest, no migration. Recommended. |
| Changes only | Best-case stable state one per 240, roughly 0.42% append volume before mandatory evidence and index floor. No additional updates. | Latest change cannot date the last successful verification. Loses stable observations. Requires new consumer contract. |
| Changes + checkpoints | 10k sample 3,956,736 B, 5,534,852 WAL B, 83.85 ms including selection. About 96% smaller in this synthetic case. | Indexed but gaps remain. Checkpoint is not the latest proof. Needs separate mandatory evidence rules and cadence. |
| Compact freshness | Separate 1k-key test, 24k updates, 114,688 to 1,032,192 B, 4,593,133 WAL B. | Key lookup plus evidence lookup. Extra update, lock and vacuum per probe. Cannot reconstruct intermediate facts. Requires a new derived table and recovery rules. |
| Separate operational and mandatory | If mandatory fraction p, retained full volume at least p times the original plus operational rows, indexes and WAL. No measured p. | Must classify before commit and preserve FKs across all readers. Two latest sources and ambiguous recovery during migration. Highest risk. |

No deduplication or rewriting. Only reconsider after owner approval of the exact evidence contract and an independently tested restore path.

## Maintenance and forecast assumptions

The update control produced 4,363 HOT of 24,000 updates. Stats estimated 20,744 dead versus pgstattuple 1,874 dead (8.17%) and 76.37% free space immediately after pruning. Free space can be reused. This is not a steady bloat estimate. The capacity database reported 3,360,000 temp bytes, two requested checkpoints, 10 ms write and 2 ms sync on tmpfs. Disk timings disabled or zero are not evidence of free I/O.

Mixed backup sample 2 reported Job 212 updates/1 HOT/211 estimated dead, Lease 105/0/110, Binding 306/103/9 and one autovacuum and analyze on Binding. Recipient 201 updates, one autovacuum and analyze. DB age 20,486 transactions, 5,116 reads, 184,084 hits, zero temp bytes or deadlocks. Checkpointer is cluster-wide across template clones. Keep defaults. For sustained upward dead/live ratio compare per-table vacuum duration, oldest snapshot and WAL per completed claim before testing lower scale factors. Low HOT on indexed deadlines alone does not justify lowering fillfactor. Track long transactions privately via pg_stat_activity xact_start and backend_xmin without exporting SQL. No long-term wraparound, physical-device amplification or sustainable vacuum-rate conclusion from these short runs.

Forecast table at end is a **scenario**, not measured production usage. 80% eligible every minute, one observation per completed sync, 100 ms fixture, RM-02 isolated sync 147 ms or 408/min. Reserve 25% of that rate for other work, yielding 306/min. Actual 10/500 ms fixtures allowed 1154/107 per minute before headroom. The cap means increased lag, not adequate sync capacity for every population. At 10k customers and 306/min, one sweep of 8k takes at least 26 minutes. Additional reviews, initial writes, adoption and retries can both consume capacity and add evidence.

Use 234.39 heap and 151.49 index bytes per row from mixed history, 556.36 WAL B from the full model. Add 8 KiB initial state per client, 0.1 sessions/day at 2 KiB, one renewal/month at 8 KiB, two notices/month at 1.5 KiB and one support interaction/100 days at 4 KiB. These non-observation sizes are assumptions including indexes. Add measured installation floor, large bodies, campaigns, inventories and actual audit volume separately. Cumulative insert WAL is not retained WAL. At capacity allow about 234 MiB/day of observation WAL before checkpoint, retry and update overhead. For a 730-day saturated case allow at least 115.6 GiB of observations plus other data. Budget a separate full copy plus another restore workspace, live and archived WAL for the retention window, temporary sort space and the largest index rebuild. A logical dump at the synthetic 7.3% ratio would be about 8.4 GiB for observations alone. Do not size real repositories from repetitive-fixture compression.

## Metric contract

Forward migration `20261225000100_runtime_metrics` creates only three owner-executed security-barrier views. Deploy via the standard migrator and grants.sql. Existing mzt_operational_metrics is unchanged. mzt_monitor has aggregate SELECT, no business-table read or cooldown mutation. Logical restores must replay grants as migrator. The deployment migration gate requires verified backup and confirmation, and disallows ordinary rollback across different histories. Recover via the tested matching backup/release procedure. Never delete migration records. Check free 172.30.78.0/27 and 172.30.79.0/27 private Compose ranges before upgrading. Recreate affected application and Prometheus containers with matching configs. No public ports, database pool changes, new secrets, services or mandatory runtime dependencies. Label instance now uses static job names, so prior numeric instance time series end at update.

All series below use prefix `mzt_`. Values in seconds are nonnegative unless explicitly unknown. Snapshots have separate SQL statement times. They are diagnostic aggregates, not an admission transaction.

| Collection | Semantics |
|---|---|
| Worker 10 s | worker_progress_ready from scheduler progress, worker_listener_fallback from LISTEN state. panel_admitted is time-sensitive current permission, panel_route_current is the route precondition (also true when proof is unnecessary), panel_check_ok is last report including invalidation, -1 before report. panel_last_success_timestamp_seconds is process-local, -1 if unknown. Distinguish up, progress, SQL heartbeat, successful probe and authorization. No extra check or panel request. |
| Process counters 10 s Worker, 30 s APIs and Notifications | panel_http_total by ok/auth/limited/rejected/server/transport (limited = HTTP 429). panel_http_seconds histogram through response headers or fetch failure. Body validation and later read-back failures are separate. smtp_seconds covers sendMail, smtp_total counts relay acceptance or failed attempts, smtp_retries_total counts reclaims after the first attempt. Fixed buckets 50 ms to 30 s plus infinity. Use rate over 5 min and histogram_quantile grouped by le and job. Process resets are expected. SMTP acceptance cannot guarantee recipient delivery. A disabled mail profile has no reachable target. |
| Exporter regular 30 s | Original queue_depth, oldest_ready_seconds, expired_leases, worker_heartbeat_age_seconds, panel_observation_age_seconds, connection counts and archive age/failures. wal_bytes_total is cluster-wide. lock_waiters counts ungranted database locks at sample time, excluding waits without a database OID. Divide postgres_connections by postgres_max_connections for DB share of cluster capacity. |
| mzt_runtime_metrics regular | Current revision only via indexed assignment/job lookups. jobs_ready includes due eligible unlocked retries/confirmed drift and reclaimable RUNNING with the configured-squad guard. jobs_delayed is future scheduled work. jobs_running includes abandoned RUNNING, jobs_abandoned has missing/expired lease, jobs_retry and jobs_review overlap other dimensions. No additive total. ready_lag_seconds, drift_lag_seconds and paid_ready_lag_seconds measure oldest due deadline, paid restricted to incomplete jobs with allocation-backed current grant. Not time since capture or a count of every future payment. assignments_paused and paused_age_seconds indicate unissued empty-squad demand since projection, not elapsed panel availability. Exclude intentional adopted empty groups and prior create dispatch. calendar_lag_seconds and publication_lag_seconds track overdue minima. |
| Other runtime aggregates | access_backlog and adoption_backlog count active/queued work. *_due checks action deadline or available adoption lease. contact_reviews counts open REVIEW. contact_review_age_seconds uses the oldest recorded reviewSinceMs set on entry within the existing guarded update. Historical rows without a timestamp contribute to contact_review_age_unknown. Zero age with unknown count is inconclusive. Stable REVIEW is not touched. panel_cooldowns_active counts all instances, panel_cooldown_seconds is the maximum remaining interval including old routes/instances. |
| mzt_mail_metrics regular | mail_available, mail_delayed and mail_exhausted exclude expired rows. Availability uses the later of due and lease expiry, ignoring null lease. Delayed includes leased messages. Exhausted means attempts >= 6 and can include an in-flight final attempt. mail_ready_seconds counts oldest overdue availability, not time since creation. |
| Slow 300 s | payment_backlog, unallocated_captures and panel_drift retain prior definitions, now sampled less frequently. mzt_routine_metrics gives discovery_lag_seconds and inventory_lag_seconds from due and lease clocks of queued/running scans. No inferred due date for an absent scan. campaign_recipients and campaign_pending cover incomplete campaigns. database_bytes, temp_bytes_total and deadlocks_total are database scope. |
| Growth 900 s | Static relation allowlist in operational-metrics.ts, table_bytes includes TOAST, index_bytes separate. live_tuples_estimate and dead_tuples_estimate are collector estimates subject to lag and resets. HOT and update counters cumulative. autovacuum_age_seconds and autoanalyze_age_seconds are -1 without a sample. Database growth is the slope of size over one hour, including vacuum and truncation effects. |
| Existing proof files, filesystem and TLS 30 s | backup_age_seconds, logical_backup_age_seconds and restore_verification_age_seconds measure age of success proof, -1 for missing evidence. A failed latest attempt cannot be inferred from the prior successful timestamp. No invented success boolean. |

Fast probes read memory. Exporter groups refresh on demand, single-flight with 5 s regular debounce and 300/900 s slow/growth minima after completion. Allow an extra scrape of jitter. A failed query clears that group's values and marks snapshot_up=0 with last successful timestamp retained (initial -1). Retries wait at most 30 s before becoming eligible again. Check Prometheus up separately for endpoint failure. No historical observation count on scrape. The exact regular snapshot still scales with current customers and live mail. Older paid history joins and campaign aggregates are slow-path only. No alert is an instruction to dispatch work. Rules include snapshot loss, mail delay/exhaustion, SMTP rates and long cooldown. A change to cadence also changes detection latency, especially payment/drift alerts by up to one slow refresh.

### Cooldown

On PanelLongCooldown inspect remaining seconds and active count against the intended panel instance, time synchronization, panel admission, probe success and rate of limited responses. Check the operator's sanitized 429 time and upstream policy. Do not paste headers, URLs or tokens into tickets. An old instance can dominate the global maximum. Stop additional manual probes, allow the durable interval to elapse, then confirm fresh route and readiness checks and backlog decline. Restart does not cancel the interval. For a suspicious distant deadline, keep external writes paused and escalate with a verified backup to the panel owner and DBA for upstream correction and separately authorized recovery. No automatic reset, direct app UPDATE, forced re-dispatch or use of cached ownership.

### Future Admin API

Proposed private GET /api/operations/snapshot on Admin API only, OWNER or a separately approved operational read capability, live staff session and rate limits, Cache-Control no-store. No generic query, arbitrary labels, credentials or monitoring endpoint passthrough. Return a versioned allowlisted snapshot, for example

```json
{"version":1,"groups":{"worker":{"asOf":null,"maxAgeSeconds":30,"state":"unavailable","values":null},"queue":{"asOf":"2026-12-01T00:00:00Z","maxAgeSeconds":90,"state":"stale","values":{"jobs_ready":2}}}}
```

Use fresh/stale/unavailable per source and timestamp. Missing data is never zero. Show prior values only marked stale. Reuse the frontend data layer to refresh visible panels at their cadence, back off on failure, pause hidden tabs and refetch on visibility. No route, UI or stream added.

## Reproduction

Use a disposable Linux checkout, Docker cgroup v2, PostgreSQL image pinned by ops/research/rm01/run.sh, repository toolchain, installed frozen dependencies and generated Prisma client. Allow at least 8 GiB lab RAM and enough Docker space for the engine's image driver. DB cap 1.5 CPUs, 5500 MiB including tmpfs. Normal PGDATA tmpfs 4400 MiB, 5200 for ten. Physical adds a 3300 MiB scratch mount. These are allocation ceilings. This environment does not certify the 4 GiB target. Use only loopback, no real credentials. Stack additionally requires local verified Prometheus 3.16.0 and Alertmanager 0.35.0 binaries on PATH. Sequential, outside normal CI

```bash
lab=ops/research/rm01/run.sh
bash "$lab" capacity full
bash "$lab" observations full
bash "$lab" ten full
bash "$lab" growth full
REVIEW_STRESS=1 bash "$lab" growth full
bash "$lab" physical full
bash "$lab" stack full
CYCLES=12 bash "$lab" hot full
```

Use quick for smoke. Keep each Results directory. capacity saves three independent EXPLAIN sessions and models. observations uses a single assignment, growth spreads history across 1000. growth writes runs.jsonl, per-trial stats, scrape ticks in milliseconds, logical verification records and optional statement aggregates. Run python3 ops/research/rm01/map.py with a backup trial .stats file to regenerate the appendix. physical writes time -v, du in KiB and PITR verification per round. stack writes stack.jsonl and logs with a discard receiver. See RM-01 laboratory for underlying hot-path control. Compare medians across independent trials. Do not pool percentiles as individual requests.

## Integrated comparison

18 independent application processes, three per variant in fixed groups. All include a paid creation, subsequent sync, paused/calendar recovery, access operation, discovery, adoption, inventory, publication, 201-recipient campaign, 100 stable reviews with 10 ms HTTP fixture, 16 successful stub mail sends and authenticated API reads. Empty means without accumulated history. Others add 250k observations and 51k assignments/jobs, including 49k superseded. Monitoring modes are database collector off, legacy, regular, forced 1 s calls with refresh debounce, and regular plus concurrent dump. CPU, memory and SQL below cover the application harness, not the entire deployment. SQL includes sampling and the two API clients. WAL is cluster LSN delta. Medians of three, time in ms unless stated.

| Variant | Drain s | CPU s | RSS MiB / PSS MiB | SQL | WAL B | Customer p95/p99 | Admin p95/p99 | REVIEW lag/service p99 | Throttled µs |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Empty |14.783|7.91|277/262|14040|714200|62/62|43/43|14167/168|0|
| Off |14.854|7.97|278/262|14035|888312|61/61|46/46|14112/206|0|
| Legacy |14.494|7.78|278/253|14030|894152|56/56|54/54|14000/135|25157|
| Regular |14.470|7.77|278/253|14018|897816|96/96|67/67|13915/147|54028|
| Fast |14.076|7.60|278/253|14014|885456|77/77|76/76|13616/133|56182|
| Backup |15.930|8.04|278/253|14046|904176|163/163|82/82|15417/194|956536|

No observed lock waiter in sampled intervals. Regular versus off publication lag median 73 vs 77 ms and paid start 250 vs 237 ms. Backup paid start 543 ms. REVIEW reads stayed at three requests per transition and binding re-writes at zero. Tail risk remains. Few API samples make p95 and p99 coincide with the maximum. Individual regular customer maxima 96/144/72 versus 58/61/68 off, backup 94/163/184. Cold collector startup and dump overlap the burst. This is not evidence of a CPU saving or API latency parity. Schedule backup outside peak, keep slow collection separated and require a longer warmed API distribution in RM-05 before accepting a resource envelope.

### Scrape budget

Median SQL ms, three sessions. Empty/10k subscriptions with future jobs, original 0.641/0.708, expanded regular 1.344/58.123 (about 60,836 shared hits loaded), slow 0.250/0.251, growth 19.28/19.515. These explain core projections, omitting some catalog counters and using all public relations for the size control. An estimated 58 ms every 30 s is 0.19% of a core if entirely CPU bound. Cold mixed-load collector median including connect 98 ms legacy, 176 ms regular, 270 ms during backup. Forced calls often reused the snapshot under 1 ms, subsequent SQL refreshes 13–35 ms. Retain 30 s DB cadence with the slow tiers above. Investigate sustained SQL above 100 ms regular, 500 ms slow/growth or cold collection above 1 s. These are proposed investigation thresholds, not CI relaxations.

### Backup and recovery

Three concurrent mzt_backup role custom dumps with RLS enabled. Median 10,037,321 bytes for roughly 137 MB database, 1.80 s, 0.94 CPU s, 7,136 KiB max RSS. Median pg_restore 2.65 s, 0.35 CPU s, 4,720 KiB. Restore without owner/ACL into clean database then reapply grants. Check schema history, capture/payment/allocation/grant linkage, binding and REVIEW state, pending work, cooldown, monitor views and negative privileges. Separate restricted integration covers migrator ownership. These checks do not certify every possible in-flight state.

PostgreSQL 17 physical control with local WAL archive, three full + incremental + combine + PITR cycles starting at 250k observations, adding 5k each round. Median full 164,408 KiB/0.69 s/0.66 CPU s, incremental 24,640 KiB/0.12 s/0.10 CPU s, combined 165,304 KiB/0.57 s/0.57 CPU s. Startup command 0.21 s excluding subsequent recovery checks. Archive 294,920 → 360,464 → 426,008 KiB including bootstrap, forced checkpoints and segment switches. Verify manifests and replay to named restore point, confirm pre-point cooldown present, later change absent, observation count, monitor access and restriction. Local tmpfs throughput is not a disk or RTO guarantee. Native incremental is a control only. The deployed pgBackRest differential, encryption, remote archive provider, effective device I/O and offsite recovery remain separate operator qualification. No retention change.

### Monitoring components

Separate rotating trial, three fresh processes per mode, four seconds warmup then 36 seconds, same populated DB. Real Prometheus evaluating deployed rules, local Alertmanager discard receiver, local Fastify collector with actual exporter database functions. OFF leaves monitoring binaries resident without scrape. TLS, filesystem proofs, other targets, container networking and TSDB compaction are outside this control. CPU s per window, collector/Prometheus/Alertmanager RSS and PSS KiB at end, database cgroup anonymous bytes. Median, not baseline-subtracted.

| Mode | DB CPU / anon B | Collector CPU / RSS / PSS | Prometheus CPU / RSS / PSS | Alertmanager CPU / RSS / PSS | Last scrape median ms |
|---|---|---|---|---|---:|
| Off |0.470 / 170086400|0.07 / 66656 / 65737|0.11 / 91372 / 91368|0.00 / 36352 / 36344|—|
| Old 30 s |0.484 / 183062528|0.10 / 76036 / 75107|0.11 / 92288 / 92284|0.00 / 36864 / 36856|71.5|
| New 30 s |0.869 / 177459200|0.12 / 76260 / 75329|0.13 / 92704 / 92700|0.00 / 36792 / 36784|111.7|
| New 2 s |0.664 / 180879360|0.16 / 78140 / 77198|0.13 / 93164 / 93160|0.00 / 37012 / 37004|3.5|

Last accelerated samples often hit the debounce cache. No inference that acceleration reduces DB cost. Median DB throttling zero. 0.00 is clock resolution. The short DB measurements include background activity and cold queries. Do not extrapolate total RAM from component medians.

### RM-01 gates and carry-over

Five SQL EXPLAIN samples at 50k, median 0.047 ms calendar selection and 0.027 ms paused recovery versus 5 ms target, claim 0.113 ms versus 3 ms. Legacy operational view 250k 0.771 ms versus 3 ms. These are SQL execution costs, not end-to-end deadlines. The expanded snapshot is separately measured above.

RM-02 reviewed → accepted at 1000 stable reviews, drain 135.38 → 150.20 s, CPU 62.46 → 69.63 s, REVIEW SQL 104914 → 108009, service p99 203 → 309 ms. Whole-run WAL 5368 → 5354 KiB and binding dead estimate delta -1892 → -1856. A negative delta reflects statistics and vacuum timing. It does not mean negative writes. Subsequent mixed trials add history, mail, monitoring and wait probes. They do not isolate a change in cooldown lookup cost.

### Local regression gate

954 unit, 66 contract and 574 PostgreSQL integration tests passed. Includes restricted roles, migration fixtures and ACL-free restore with grants applied twice and temporary current/expired/future rows under rollback. Typecheck, lint, production build, geometry, action, record, field, formatting, error classification and Atelier checks passed, including 31/31 protected originals. Entry gzip JS/CSS bytes Web 135584/19154, Admin 140012/25673. The CI and deployment result is recorded against the final commit on PR 31.

131 additional Python checks passed (30 Compose, 56 CLI, 28 V2 release, 1 bundle scanner, 7 rehearsal and 9 risk policy). No visual components changed.

### 1000 stable reviews with history and regular collection

Three trials. Median 112.461 s drain, 55.27 CPU s application, RSS/PSS 416/391 MiB, 121160 SQL including probes, 108151 during REVIEW, 3000 REVIEW HTTP of 3037 requests, 0 transition rewrites. Lag p50/p95/p99/max 58349/106916/110979/112033 ms. Service p99 129 ms, individual maximum up to 767 ms. Customer p95/p99 34/103 ms and admin 33/92 ms. Two fixture writes, peak one. WAL during drain 5,323,776 B median, binding dead delta -881, zero sampled lock waits. No claim of acceleration over the earlier host. Preserve per-request PostgreSQL cooldown consistency. RM-04 investigation only: split statement count by lease guard, identity lookup and cooldown read, record network RTT and pool wait under the same 1000-contact data. Do not cache evidence or grants.

The following workload attribution is from pg_stat_statements on trial 2 including fixture setup and top-level statements. First quoted DML target only, including index and trigger costs. Bulk writes count as one call. Nested writes, functions and unclassified statements make this a diagnostic sample, not a complete per-table WAL ledger. Missing rows are unmeasured. Do not sum these against the shorter drain window.

| Target | Calls | WAL B | FPI | Shared hits | Reads |
|---|---:|---:|---:|---:|---:|
|User|7|2993235|0|98133|15|
|PanelBinding|2014|2106222|0|43683|0|
|FulfillmentJob|3022|1980280|0|72515|0|
|PeriodGrant|3|1405085|0|30877|2|
|FulfillmentLease|2010|793370|0|31035|0|
|PanelObservation|1006|735712|0|14306|110|
|Subscription|9|692598|0|14306|0|
|DesiredAssignment|6|674920|0|16307|0|
|SessionFamily|2|567778|0|12859|0|
|AudienceCampaignRecipient|202|193434|0|3806|0|
|CustomerNotice|201|109692|0|2162|0|
|PanelInventory|47|22850|0|17378|1|
|NotificationOutbox|64|17603|0|1614|0|
|AdminRecoveryCode|2|5540|0|97|0|
|AuditLog|6|4608|0|161|0|
|PanelAccessAction|5|3611|0|70|0|
|PanelInventoryFinding|6|3077|0|46|0|
|Payment|2|2484|0|301|0|
|Order|1|1949|0|247|0|
|PaymentTransaction|1|1942|0|136|0|
|OfferPublication|2|1410|0|88|0|
|OfferVersion|3|1328|0|82|0|
|Plan|3|1323|0|56|0|
|Session|1|1180|0|70|1|
|PlanPrice|2|970|0|74|0|
|AudienceCampaign|2|875|0|43|0|
|AdminSession|2|855|0|13|0|
|OrderAllocation|1|787|0|408|0|
|AdminTotp|3|759|0|25|0|
|AdminOperationalSettings|1|749|0|2|0|
|StaffCredential|2|725|0|74|9|
|StaffChallenge|3|682|0|45|0|
|MerchantAccount|1|520|0|44|0|

## Decisions and remaining qualification

- Owner approval required before any loss of evidence, deduplication, checkpoint policy, archival, partitioning, new cleanup privilege or TTL. Recommend keeping all current observations and provisioning storage to observed insert rate.
- Validate network ranges and optional monitoring profile on both topologies. Check actual offsite repository and encryption, backup/restore RTO, and actual disk saturation before rollout. Keep existing limits, grants, financial guards, SMTP pacing, ownership, contact quarantine, verification epochs and release gates.
- RM-05 should run the six-hour 2 vCPU/4 GiB qualification with warm representative authorized traffic, accelerated arrivals, multiple backup windows and full monitoring targets. Compare high percentiles and idle cost, vacuum interruptions and old transactions against the same host with monitoring disabled. The present compressed-time fixture increases history and review volume but does not measure all steady arrival rates or a sustained multi-year installation.

## Schema inventory

One populated backup trial (round 2). Row byte sample is mean pg_column_size of up to 256 rows, blank where absent. Heap includes TOAST. I/U/HOT/D are PostgreSQL cumulative counters **since template cloning**, excluding seeded history and subject to delayed statistics. Example sites from a static Prisma and SQL scan are navigation aids, not exhaustive data lineage. Review nested mutations and SQL triggers before any maintenance. FK targets are outgoing declared relations, not all semantic dependencies. The second table is the capacity scenario described above.

| Relation | Class | FK targets | Sample B | Heap+TOAST / indexes KiB | I/U/HOT/D | Example application sites |
|---|---|---|---|---|---|---|
| User | identity | — | 78 | 184/440 | 308/202/0/0 | I oauth.service.ts, R oauth.service.ts, U oauth.routes.ts |
| AuthIdentity | identity | User | — | 8/32 | 0/0/0/0 | D oauth.routes.ts, I oauth.service.ts, IU auth.service.ts, R oauth.routes.ts, U oauth.routes.ts |
| Session | temporary | SessionFamily, User | 261 | 16/64 | 1/0/0/0 | I session.service.ts, R session.service.ts, U session.service.ts |
| PendingRegistration | temporary | — | — | 8/32 | 0/0/0/0 | D auth.service.ts, I auth.service.ts, R auth.service.ts, U auth.service.ts |
| VerificationToken | temporary | User | — | 8/24 | 0/0/0/0 | I auth.service.ts, R auth.service.ts, U identity-policy.ts |
| AdminTotp | identity | User | 208 | 16/32 | 1/2/2/0 | D admin-auth.service.ts, I admin-auth.service.ts, R staff.ts, U admin-auth.service.ts |
| AdminRecoveryCode | identity | User | 176 | 16/48 | 10/0/0/0 | D admin-auth.service.ts, I admin-auth.service.ts, R admin-auth.service.ts, U admin-auth.service.ts |
| AdminSession | temporary | User | 234 | 16/48 | 1/0/0/0 | I admin-session.service.ts, R staff.ts, U staff.ts |
| Plan | authority | — | 136 | 16/48 | 2/1/1/0 | I admin.fixtures.ts, R offers.ts, U offers.ts |
| OfferPublication | audience | Plan | 240 | 16/64 | 1/1/0/0 | I store-commands.ts, R offer-publications.ts, U offer-publications.ts |
| PlanPrice | authority | Plan | 112 | 16/32 | 2/0/0/0 | I admin.fixtures.ts, IU offers.ts, U store-commands.ts |
| OfferVersion | authority | PlanPrice | 148 | 16/48 | 2/0/0/0 | I offers.ts, R commerce.routes.ts, U offers.ts |
| Order | ledger | User, Plan, OfferVersion | 272 | 16/112 | 1/0/0/0 | I orders.ts, R allocation.ts, U fulfillment.queue.ts |
| MerchantAccount | ledger | — | 106 | 16/32 | 1/0/0/0 | I admin.fixtures.ts, R store.ts |
| Payment | ledger | Order, MerchantAccount | 320 | 16/152 | 1/1/1/0 | I admin.fixtures.ts, R allocation.ts, U allocation.ts |
| WebhookEvent | ledger | MerchantAccount | — | 8/32 | 0/0/0/0 | I inbox.ts, R inbox.ts, U inbox.ts |
| PaymentTransaction | ledger | MerchantAccount, Payment | 299 | 16/112 | 1/0/0/0 | I admin.fixtures.ts, R allocation.ts |
| PaymentCase | ledger | MerchantAccount | — | 8/24 | 0/0/0/0 | I store.ts, R reversals.ts, U store-commands.ts |
| FulfillmentJob | runtime | DesiredAssignment, Order | 78 | 5064/9632 | 107/212/1/0 | I store.ts, IU fulfillment.queue.ts, R initial-grant.ts, U fulfillment.queue.ts |
| AuditLog | authority | — | 273 | 16/64 | 6/0/0/0 | I admin.audit.ts, R audit.routes.ts |
| FulfillmentLease | runtime | User, FulfillmentJob | 72 | 56/48 | 105/105/0/0 | I fulfillment.queue.ts, R panel-access-actions.ts, U fulfillment.queue.ts |
| OrderAllocation | ledger | Order, PaymentTransaction | 144 | 16/48 | 1/0/0/0 | I allocation.ts, R allocation.ts |
| Subscription | ledger | User | 79 | 216/280 | 106/6/3/0 | I store.ts, R staging-panel.ts, U store.ts |
| PeriodGrant | ledger | Subscription, Order, OrderAllocation, PanelObservation, PeriodGrant | 181 | 56/160 | 106/0/0/0 | I allocation.ts, R store.ts, U store-commands.ts |
| Adjustment | ledger | PeriodGrant, PaymentTransaction | — | 8/24 | 0/0/0/0 | I reversals.ts, R reversals.ts |
| ServiceHold | authority | Subscription, PaymentTransaction, PaymentTransaction | — | 8/32 | 0/0/0/0 | I holds.ts, R store.ts, U holds.ts |
| DesiredAssignment | panel | Subscription, PeriodGrant | 90 | 5104/4616 | 109/0/0/0 | I store.ts, R store.ts |
| PanelBinding | panel | Subscription | 613 | 184/80 | 106/306/103/0 | I panel-adoption.ts, IU panel-adoption.ts, R staging-panel.ts, U store-commands.ts |
| PanelObservation | panel | DesiredAssignment | 224 | 57224/36984 | 106/0/0/0 | I panel-adoption.ts, R read.routes.ts |
| SessionFamily | temporary | User | 137 | 48/48 | 101/0/0/0 | I session.service.ts, R oauth.routes.ts, U session.service.ts |
| OAuthFlow | temporary | SessionFamily | — | 8/24 | 0/0/0/0 | D session.service.ts, I oauth.routes.ts, R oauth.routes.ts, U oauth.routes.ts |
| IdentityProof | temporary | SessionFamily | — | 8/16 | 0/0/0/0 | D session.service.ts, I oauth.routes.ts, R oauth.routes.ts, U oauth.service.ts |
| AuthMailWindow | temporary | — | — | 8/8 | 0/0/0/0 | I auth.service.ts |
| SupportCase | support | User, Order, User | — | 8/48 | 0/0/0/0 | I support.service.ts, R support.service.ts, U staff-authority.ts |
| SupportMessage | support | SupportCase | — | 8/24 | 0/0/0/0 | I support.service.ts, R support.service.ts |
| SupportEvent | support | SupportCase | — | 8/32 | 0/0/0/0 | I support.service.ts, R support.service.ts |
| SupportReadCursor | support | SupportCase, User | — | 8/16 | 0/0/0/0 | I support.service.ts |
| StaffCredential | identity | User | 216 | 16/32 | 1/1/1/0 | R staff.routes.ts, U staff.ts |
| StaffChallenge | temporary | User | 169 | 16/32 | 1/1/1/0 | I admin-auth.service.ts, R admin-auth.service.ts, U policy.ts |
| StaffInvite | temporary | — | — | 8/24 | 0/0/0/0 | I staff.ts, R staff.ts, U staff.ts |
| StaffReset | temporary | User | — | 8/16 | 0/0/0/0 | I staff.ts, R staff.ts, U staff.ts |
| AdminConfirmation | authority | AdminSession | — | 8/16 | 0/0/0/0 | I admin.test-helpers.ts, R commands.ts, U commands.ts |
| AdminCommand | authority | — | — | 8/32 | 0/0/0/0 | I commands.ts, R commands.ts |
| WorkerHeartbeat | runtime | — | — | 8/16 | 0/0/0/0 | D worker-heartbeat.ts, I worker-heartbeat.ts, R dashboard.routes.ts |
| RefundIntent | ledger | PaymentTransaction | — | 8/32 | 0/0/0/0 | I store-commands.ts, R store-commands.ts, U store-commands.ts |
| AdminOperationalSettings | authority | — | 564 | 16/16 | 1/0/0/0 | IU store-commands.ts, R allocation.ts |
| CustomerNotice | audience | User | 129 | 72/112 | 201/0/0/0 | I audience.ts, R customer-notices.ts, U customer-notices.ts |
| NotificationOutbox | delivery | — | 569 | 616/96 | 16/16/0/16 | D outbox.ts, I outbox.ts, U outbox.ts |
| PanelAccessAction | panel | User | 384 | 16/80 | 1/4/1/0 | I panel-access-actions.ts, R initial-authority.ts, U panel-access-actions.ts |
| CustomerSegment | audience | — | — | 8/24 | 0/0/0/0 | I audience.ts, R audience.ts, U audience.ts |
| AdminAudiencePreview | temporary | — | — | 8/16 | 0/0/0/0 | IU audience.ts, R audience.ts, U audience.ts |
| AudienceCampaign | audience | — | 144 | 16/32 | 1/1/0/0 | I audience.ts, R audience.ts, U audience-campaigns.ts |
| AudienceCampaignRecipient | audience | AudienceCampaign | 116 | 80/120 | 201/201/0/0 | I audience.ts, R audience.ts, U audience-campaigns.ts |
| PanelInventory | panel | — | 231 | 16/112 | 3/8/2/0 | I panel-inventory.routes.ts, R panel-inventory.routes.ts, U panel-inventory.routes.ts |
| PanelInventoryFinding | panel | PanelInventory | 441 | 16/80 | 1/3/1/0 | I contact-discovery.ts, R panel-inventory.routes.ts, U contact-discovery.ts |
| MztName | identity | User, PendingRegistration | — | 8/32 | 0/0/0/0 | D mzt-names.ts, I mzt-names.ts, R mzt-names.ts, U store-commands.ts |
| PasskeyCredential | identity | User | — | 8/24 | 0/0/0/0 | I passkey.service.ts, R passkey.service.ts, U passkey.service.ts |
| PasskeyChallenge | temporary | — | — | 8/16 | 0/0/0/0 | D identity-policy.ts, I passkey.service.ts, R passkey.service.ts |
| StaffOperationalRead | support | User | — | 8/16 | 0/0/0/0 | D operational-notifications.ts, I operational-notifications.ts |
| CustomerIdentityLimit | authority | User | — | 8/8 | 0/0/0/0 | IU store-commands.ts, R store-commands.ts |
| ContactQuarantine | panel | — | 89 | 48/32 | 100/0/0/0 | SQL / relations |
| PanelCooldown | runtime | — | 45 | 16/16 | 0/0/0/0 | SQL / relations |

| Clients | Days | Requested M | Capacity case M | Table GiB | Index GiB | Insert WAL GiB | Other MiB |
|---|---|---|---|---|---|---|---|
| 100 | 30 | 3.46 | 3.46 | 0.75 | 0.49 | 1.79 | 2.6 |
| 100 | 90 | 10.37 | 10.37 | 2.26 | 1.46 | 5.37 | 6.1 |
| 100 | 180 | 20.74 | 20.74 | 4.53 | 2.93 | 10.74 | 11.4 |
| 100 | 365 | 42.05 | 42.05 | 9.18 | 5.93 | 21.79 | 22.4 |
| 100 | 730 | 84.10 | 84.10 | 18.36 | 11.86 | 43.57 | 44.0 |
| 1000 | 30 | 34.56 | 13.22 | 2.89 | 1.87 | 6.85 | 25.6 |
| 1000 | 90 | 103.68 | 39.66 | 8.66 | 5.60 | 20.55 | 61.1 |
| 1000 | 180 | 207.36 | 79.32 | 17.31 | 11.19 | 41.10 | 114.5 |
| 1000 | 365 | 420.48 | 160.83 | 35.11 | 22.69 | 83.34 | 224.1 |
| 1000 | 730 | 840.96 | 321.67 | 70.22 | 45.38 | 166.67 | 440.3 |
| 5000 | 30 | 172.80 | 13.22 | 2.89 | 1.87 | 6.85 | 127.9 |
| 5000 | 90 | 518.40 | 39.66 | 8.66 | 5.60 | 20.55 | 305.7 |
| 5000 | 180 | 1036.80 | 79.32 | 17.31 | 11.19 | 41.10 | 572.3 |
| 5000 | 365 | 2102.40 | 160.83 | 35.11 | 22.69 | 83.34 | 1120.3 |
| 5000 | 730 | 4204.80 | 321.67 | 70.22 | 45.38 | 166.67 | 2201.5 |
| 10000 | 30 | 345.60 | 13.22 | 2.89 | 1.87 | 6.85 | 255.9 |
| 10000 | 90 | 1036.80 | 39.66 | 8.66 | 5.60 | 20.55 | 611.3 |
| 10000 | 180 | 2073.60 | 79.32 | 17.31 | 11.19 | 41.10 | 1144.5 |
| 10000 | 365 | 4204.80 | 160.83 | 35.11 | 22.69 | 83.34 | 2240.6 |
| 10000 | 730 | 8409.60 | 321.67 | 70.22 | 45.38 | 166.67 | 4403.0 |
