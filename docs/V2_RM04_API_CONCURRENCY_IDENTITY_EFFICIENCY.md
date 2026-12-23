# RM-04 · API, concurrency and identity efficiency

Reviewed baseline 9b310728cf9aa369eecffbab653ed4954ffd1bc1 on PR 31. All studies use disposable data. No production traffic.

## Gates recorded before implementation

Three independent baseline runs of the API fixture using 400 completed requests per closed mix. Envelopes below round the worst of those three run-level values outward. Compare the candidate median to these limits, disclose individual outliers. Investigate deteriorating tails even if throughput improves. The maximum of 30 route timings is not a reliable p99. Mixed requests cover customer identity, subscription and unread plus staff self and customer detail.

| Concurrent | Baseline median p95/p99 ms | Max allowed median p95/p99 | Minimum completions/s |
|---|---|---|---|
|1|17.11/21.99|19/23|120|
|10|96.35/125.37|108/131|200|
|50|387.77/402.21|449/474|215|
|200|1235.42/1261.15|1389/1412|235|
|1 after overload|16.72/17.25|20/22|120|

Check end-of-recovery process PSS against observed high 359 MiB (investigation threshold 360). No failed responses on the fixed-work read mix. Keep the fixture arrival limiter at 25 and report missed starts separately. Baseline sequential SQL counts customer me 4, subscription 20, staff me 5. Require a reduction in per-request round trips or measured cost for every selected change. Preserve all freshness checks and all guarded transactions. No latency promise for external HTTP.

SQL control from RM-01 stays below 5/3/3 ms for 50k assignment/claim and 250k observation view. The new 100k monitoring control took 2345 ms regular and 17 ms slow. Three seconds artificial stall delayed every waiter for 3005 ms. Target a bounded report within 1 s for a stalled slow group and allow 4 s for the regular group at 100k, within the existing 10 s scrape timeout. Do not classify a timed-out group as successful. No more than one acquisition per group including timeout recovery.

## Architecture and changes

Single and Split run separate public and staff Fastify processes on the application host. Edge does not open a DB pool. PostgreSQL owns identity, entitlements, queue state and cooldown. The observations below are measurements on isolated PG17 and synthetic HTTP, except where labelled inference or protocol. They do not qualify an external identity provider, a real panel, SMTP relay, payment processor or production VPS.

1. In auth/authenticate.ts the HTTP pre-handler now uses session.service.ts requestFamily, one parameterized query on SessionFamily.id and its unique User. It checks sid, subject, expiry, revocation, status, role, activation and name selection. No password, full profile, provider secrets or bearer token are returned. Both this projection and full in-transaction requireLiveFamily use the same customer guard. Keep guarded five-minute touch and passkey precedence. No shared cache. The extra current-user check in commerce.routes.ts still happens after authentication. auth.service.ts getCurrentUser reads just the public fields and optional unique MztName in one fresh statement.
2. admin/auth/admin-session.service.ts joins hashed-token session, current user and required StaffCredential to optional AdminTotp. A missing credential, temporary or deactivated credential, blocked account, disallowed role, expired absolute/idle TTL, revocation, policy mismatch or missing required factor still denies. Keep the independent live policy read and conditional minute touch. Sensitive commands still lock the actor and re-evaluate permissions in their transaction. No admission based on a stale frontend or process snapshot.
3. account/projections.ts narrows tail existence and desired/job reads. The end of the connected coverage component still comes from PostgreSQL range aggregation under RepeatableRead. A later grant separated by a gap must not extend the visible current term. Do not replace this calculation with the last grant or merge it with a different transaction. Keep adjustment, binding, group, device, ownership and link policy reads. Order lists retain their bounded relation fetches. The fixed number of reads for related objects alone does not establish N+1 growth.
4. exporter.ts starts three bounded single-flight group reads together. Only the regular SQL transaction sets jit off locally. Nothing persists on a reused connection. No schema, index, role, grant, connection default, process, secret, UI, retention, payment or deployment change.

## Reproduction and interpretation

Run each command separately in an isolated Linux checkout with the pinned pnpm toolchain, generated client, Docker cgroup v2 and enough memory for the RM-03 disposable PG17 image. Same 1.5 CPU DB cap, 128 MiB shared buffers, 4 MiB work_mem and 60 connections. The tmpfs DB memory ceiling is 5500 MiB. These short experiments are not a 4 GiB qualification. Keep the baseline and reviewed historical commits locally for git archive. No live configuration is needed.

```bash
lab=ops/research/rm01/run.sh
STUDY=original bash "$lab" api full
bash "$lab" api full
TAILS=1 STUDY=original bash "$lab" api full
TAILS=1 bash "$lab" api full
bash "$lab" connections full
bash "$lab" waits full
bash "$lab" scale full
STUDY=review bash "$lab" integrated full
STUDY=overlap bash "$lab" growth full
BURST=1 STUDY=overlap bash "$lab" growth full
bash "$lab" idle full
bash "$lab" restart quick
CYCLES=12 bash "$lab" hot full
bash "$lab" observations quick
MZT_CAPTURE_SCREENSHOTS=false node --import ./ops/research/rm01/browser.mjs apps/web/scripts/account-browser-smoke.mjs
MZT_CAPTURE_SCREENSHOTS=false node --import ./ops/research/rm01/browser.mjs apps/admin/scripts/admin-browser-smoke.mjs
```

Build both frontends before the last two checks. The preload recognizes only these synthetic smoke scripts, emits time, request class and fixed route aliases. No URL parameters or identifiers. Do not use it in server processes. The shell harness starts disposable databases and writes a Results directory per mode. The fixture checks its local URL and marker. For connections reserve localhost 3000–3004 exclusively. The only SMTP URL is a closed loopback port with empty mail queue. API and Worker integration use application handlers with isolated fixture credentials. Separate restricted-role tests cover actual grants. Synthetic load is outside CI.

API uses Fastify inject, real Argon2 and Prisma, one five-slot application pool shared by both routers for controlled contention. No TCP, TLS or reverse proxy in the HTTP latency. A second one-slot instrument connection reads stats. The template contains 1000 future subscriptions and mail items. Each fresh process creates an enrolled staff member, signed customer session, synthetic captured payment and allocation. Five concurrent reports of the same fact and five attempts to allocate it must yield one allocation and period. Five same-key purchases plus five independent buyers must yield six new orders. Subsequent session issuance and bulk revocation run under the existing protocols. Reuse of a revoked token must fail. Independent synthetic loopback sources keep per-IP limits in effect. This is a many-source load model.

Each .jsonl has one cold observation per route, then 30 sequential samples, mixed requests at widths 1/5/10/25/50/100/200, bounded arrivals and recovery. Use three independent processes per build. Baseline first, candidate second. For each row compute per-completion totals divided by n minus dropped, then median across runs. Cuts are nearest-rank per run. App CPU uses process.cpuUsage, PSS uses smaps_rollup. Query event count includes BEGIN/COMMIT. pg_stat_statements execution deltas include a sampling query and concurrent statements, hence summed execution can exceed elapsed time. queryChars counts SQL text before parameter transmission, not reply bytes. Bytes are serialized Fastify payload length. Prisma event milliseconds are quantized and include transport. The residual includes pooling, hydration, JS scheduling, validation and serialization. No independent pure-hydration time is claimed. Different sessions, keys and timestamps are freshly generated, never exported in performance tables.

## API findings and overload

The first customer me request was 21.5 → 19.6 ms median, staff me 9.1 → 6.8 ms (cold route, already connected). Warm customer me 4 → 2 SQL and 3.08 → 1.97 ms CPU/op. Staff me 5 → 2 and 2.50 → 1.71. Subscription 20 → 18 and 9.89 → 8.50. Admin detail 28 → 25 and 12.99 → 10.26. All fixed-work mixed calls succeeded. SQL execution for subscription 0.35 → 0.38 ms, so the improvement is in application work and round trips, not faster individual server execution. Prisma batches some concurrent unique reads in the original. The benefit therefore varies with width.

At width 10 throughput 224 → 283 completed/s and p99 125 → 90 ms. Width 200 gave 260 → 296/s and p99 1261 → 1088 ms. High concurrency still queues requests. Increasing width from 50 to 200 on the candidate brought no throughput improvement. One mixed width-5 maximum rose from 75 to 85 ms despite better p95/p99. Serial recovery p99 17.25 → 16.50 ms but max 18.54 → 28.76 ms. Review the complete matrix below. The defined median gates passed.

Controlled arrivals offer 300 starts at 10/2/1 ms spacing. At most 25 in flight, excess starts counted separately with no waiting list. The client limiter is an experiment, not a new server feature. Median missed starts 0/138/199 → 0/101/187. Admission lag reflects a busy JS event loop as well as offered rate. At 2 ms one candidate p95 start delay reached 11.5 ms. Do not compare CPU totals of arrival modes as equal completed work. All 100 serial recovery requests then succeeded. Existing process-local endpoint rate limits, transaction timeouts and pool timeouts remain. A new global rejection threshold would require an agreed overload response and separate capacity for webhooks, staff recovery and private reads. No unbounded JS queue introduced.

Whole process sample-end peak RSS median 364 → 375 MiB, PSS 350 → 361 MiB. Recovery PSS 330 → 343 MiB within the 360 gate. Later samples include session setup and scrape tests. V8 retained memory, more accepted work during overload, and GC timing are possible explanations, not proven causes. No forced GC. DB cgroup median CPU 43.71 → 37.86 s including setup, anonymous memory at end 103 → 99 MiB. Zero temp deltas. Summed measured-window WAL medians 114064 → 410072 B, candidate range 102968–989944 B. WAL includes background work and full-page images across template clones. No new business writes, no demonstrated WAL saving. Median summed throttling 3.67 → 2.92 s at the fixture cgroup. Compare on the target in RM-05.

## Transaction and lock map

| Entry point | Ordering and contention | Decision |
|---|---|---|
| commerce/orders.checkout | transaction advisory hash of customer/key, existing immutable fingerprint, shared purchase gate (394662,2), customer term, offer plan and eligibility checks | Keep ReadCommitted re-read after lock. Same key converges, distinct requests do not share the idempotency key. |
| payments/store, ledger, inbox, subscriptions/allocation and reversals | entitlement advisory hash per merchant, movement/order locks as applicable, term for allocation, subscription and projection | Same account serializes otherwise unrelated customers. Reversal and late capture must see current allocation, inbox and cases. Do not split account serialization based on order id. |
| subscriptions/store and fulfillment/revision.queue | bounded boundary and paused selection, lock subscription and recheck revision. Claim locks subscription/job SKIP LOCKED then leases. Dispatch may first take staff, entitlement, term and owner gates in that order before subscription and lease | Keep 10/10 fairness, generation fencing, verification epoch, write budget and settlement. Commit before network dispatch. Never shorten reservation or bypass verify-first after an uncertain response. |
| auth/identity-policy, contact-transition, session.service | registration policy (394662,3), lock owner for sensitive commands, recheck proof/family, stage and quarantine before local replacement | Retiring intents can touch many families. Do not defer invalidation or release contact reservations on uncertain panel state. |
| admin command protocol | staff writer (394662,1), actor, live policy and permission, object lock, fresh proof and idempotent result with audit | The shared writer protects staff deactivation, privilege, approval and command races. Cross-actor head-of-line blocking is real. No removal or lock-order change. |

Statement completion or rollback releases transaction-scoped locks. An aborted HTTP request alone is not proof of transaction rollback or external failure. Recover using stored command receipt, inbox facts and current lease. No parallel external dispatch. Regression coverage includes parallel invoice and webhook/lookup, renewal admission, stale fulfillment after I/O, refund and owner withdrawal, concurrent adoption, contact recovery and session revocation. These tests do not prove an exhaustive interleaving or deadlock-free system. Backups are snapshot readers and can delay vacuum even without an observed lock waiter.

## Identity protocol audit

Authentication reads identify one family. Linking and replacement remain distinct operations. Password lookup uses equal-work dummy verification and the existing Argon2 settings, then locks owner and re-reads credentials. Authentication cannot promote an activation-pending user. The duplicate owner read in session issuance has a shared security contract across password, OAuth and passkey callers. Keep it. Passkeys keep realm, account, challenge, counter and revocation checks. Google subject and Telegram identity are not inferred from email. Ordinary OAuth callbacks do not substitute for fresh proof. Pending registration and AUTO/MANUAL changes keep policy locks, owner validation, credentials and name reservation.

IdentityPolicy still computes effective capabilities in PostgreSQL. Keep independent global permissions and customer denial, last usable factor, proof purpose/target, family liveness and expiry at mutation time. Retire stale flow, verification and reset intents after security transitions. Contact stage, quarantine, Managed marker, Legacy Telegram and email continuity, current binding and complete address checks remain distinct from login. Session checks are never reused between requests. No TTL, crypto, freshness, login setting, CONTACT_WRITES or verification epoch change. The HTTP fast path does not replace the full transaction-local family loader. Separate lifecycle integration exercises these flows. Password and session load timings below do not stand in for provider callback or authenticator timings.

## Pools and resource isolation

Three alternating fresh trials of public/admin, Worker, disabled Billing and Notifications entry points plus real exporter reads with synthetic credentials, two LISTEN sessions included in process totals. Idle default 10 and capped 9 connections during simultaneous cold exporter reads. Burst of 100 readiness requests across five processes, every trial 100 successful and subsequent 5/5 ready. Observed post-burst default 40 (7 public, 7 admin, 8 Worker, 7 Billing, 8 mail, 3 collector). With RM-01 proposed caps 44 (10/8/9/7/8/2 including two listeners). Median burst 355 vs 403 ms. These are samples, not guaranteed maximums. Connection lifetime and active/idle samples in pools.jsonl. Two-slot control with 1 s pool timeout, 12 simultaneous 550 ms queries, eight P2024 in every trial. A subsequent query succeeded in 1.19–1.68 ms. No automatic retry.

Retain production defaults. 44 of 60 is an envelope to test, not an improvement in this burst. Preserve headroom for maintenance, PostgreSQL reserved slots, migration, backups, restore and emergency access. Never sum idle counts as a safety guarantee. Each extra replica changes the sum. Monitor active and waiting occupancy and connection age before raising any cap. Split Edge needs no pool. Migrator and backup are transient. Their exact peak connection counts during a deployment overlap were not measured here.

## REVIEW and PanelCooldown

The RM-02 figures 135.38 → 150.20 seconds and the RM-03 112.46 seconds were collected separately. We replayed both real client paths on the same host. STUDY=review runs 76e558a1 (before durable cooldown) and approved 9b310728 with the same current schema, 10 ms synthetic panel, real scheduler and same category workload, three runs per size, reverse order on run 2. The historical control is never a production fallback. RM-04 leaves the cooldown and REVIEW protocol unchanged. The separate overlap mode compares 9b310728 to the changed handlers with cooldown active in both.

| Reviews | Drain ms | CPU s | SQL inside REVIEW intervals | Service p99 ms | Control PG µs per durable check |
|---:|---:|---:|---:|---:|---:|
|1|10283 → 10263|1.80 → 1.72|102 → 118|104 → 112|275|
|10|10248 → 10160|2.22 → 2.19|1113 → 1168|125 → 127|163|
|100|13504 → 13470|7.18 → 7.20|10535 → 10847|139 → 128|110|
|1000|113715 → 116878|55.99 → 58.32|104787 → 107737|146 → 237|97|

At 1 and 10, the service percentile is only the maximum. The fixed waiting phase dominates small drains. At 1000 the longer tail is real in these samples. One check per each of 3000 HTTP requests accounts for the SQL increase to within overlapping harness activity. Median whole-workload WAL 5,406,808 → 5,395,368 B. Zero repeated transition updates. Per-interval SQL first-match attribution from the instrumented Prisma listener at 1000 follows. Independent medians do not sum exactly.

| Family | Historical | Approved |
|---|---:|---:|
|BEGIN/COMMIT/ROLLBACK|27168|27160|
|Lease, owner, advisory and FOR UPDATE guards|19000|19000|
|Desired, subscription and revision reads|12370|12362|
|Binding and evidence validation|4127|4122|
|Contact identity, quarantine and user|2412|2400|
|Cooldown|0|3000|
|Observation references|1000|1000|
|Job update/settlement|1000|1000|
|Other SQL including clock, transaction setup, evidence helpers and concurrent probes|37705|37699|

This is SQL-shape attribution, not a per-call stack trace. Some evidence reads span categories. The isolated warm durable check had one query, 0.51 ms baseline median round trip, 0.05 ms PG execution per call and 0.38 ms application CPU. The roughly 0.46 ms residual includes driver, pool and transport. CPU and elapsed components are not additive. Even eliminating all server execution at 97 µs would save only about 0.29 s per 3000 checks in this model. No causal claim about the entire service tail. Do not reuse permission across requests, prefetch a future allowance or move the check before potentially slow ownership and reservation work. Keep the DB maximum, fail closed on unavailable store, retain the local denial while persistence is pending, and verify first after ambiguous writes.

## Monitoring and network isolation

10k/50k/100k current customers with 250k observations, additional revision history, and 9k/49k/99k queued findings and pending recipients. PostgreSQL 17, three independent sessions per size. Legacy view 0.825/0.778/0.717 ms. Expanded regular projection 66.38/472.30/2345.48 ms. Slow projection 2.08/9.01/16.73 ms. At 100k the first plan recorded 808140 shared hits, 2610 reads and 238 JIT functions. The indexed current-revision lateral selection bounds history sensitivity but remains linear in current population. Do not replace it with an unbounded join on all prior revisions.

Paired alternating SQL controls, unchanged data, regular aggregate default → SET LOCAL jit off in ms

| Subscriptions | Median default | Median off |
|---|---:|---:|
|10000|62.196|71.784|
|50000|430.438|315.837|
|100000|2171.288|627.174|

At 10k the default plan did not require heavy compilation. Variation and transaction setup matter at this size. Accept the small-sample increase for the bounded large-case cost, monitor repeated regressions. EXPLAIN covers the aggregate core, excluding the extra transaction command and catalog subqueries. No change to the fast Worker 10 s, regular 30 s, slow 300 s or growth 900 s deployment cadences.

Previously the exporter awaited all groups serially with no reporting bound. One 3 s synthetic query tied up ten simultaneous callers for about 3005 ms. After isolation the slow snapshot reports unavailable at 800 ms median. Slow and growth each have an 800 ms reporting deadline, regular 4 s. Group values are omitted on failure. snapshot_up=0 with timestamp -1 means unavailable without prior success. With an earlier timestamp it denotes stale prior evidence. Never report a cached value as new. The rejected or late result does not open another query slot until settlement. One shared deadline per flight, at most three in-flight reads in this process. Timeouts do not kill DB work. A hung backend still consumes its slot. Exhaustion of all DB connections can make every group unavailable. The exporter endpoint, independent filesystem proofs and Worker remain separately observable. No new DB credentials, labels, protected row access, background refresh or exporter process.

Network audit for Single/Core before an update: compare Docker network inspect IPAM configurations and ip -j route show table all plus address prefixes against 172.30.78.0/27 and 172.30.79.0/27. Check prefix intersections including covering VPN and policy routes, ignore default routes. A Compose-owned network must match both project and logical network labels and the expected exact IPAM prefix and bridge interface. Only exempt its own connected route. A label or subnet alone cannot establish ownership. Ambiguous routes and unavailable host inventory require operator review. Edge does not create these networks. Offline render, rootless network namespaces and remote Docker contexts can observe different hosts. No automatic host mutation or mandatory preflight based on partial visibility. Existing topology validator remains authoritative for rendered membership, internal-only addresses and ports.

## Idle, mixed work and recovery

Idle is an accelerated control. Three independent processes per cell, median elapsed ms for the final 20 forced Worker ticks, including local collection when enabled. Panel ON uses an admitted synthetic instance without live HTTP. Do not multiply the delta by the production tick rate. Cached collector reads and actual collection have different costs.

| Store | Panel | Monitoring off | On |
|---|---|---:|---:|
| Empty | OFF |12.28|19.31|
| Empty | ON |55.83|55.84|
| 10k | OFF |15.71|78.58|
| 10k | ON |47.44|116.26|

RM-01 SQL controls on the candidate, median server execution ms, five 50k samples for calendar 0.044, paused 0.027 and claim 0.112. Four legacy 250k view samples gave 0.670. The three original budgets passed. A single postmaster restart exercise recovered 25 paused assignments with listener fallback in 7.76 s. This does not estimate a high percentile or guarantee a bounded busy-worker catch-up time.

Mode E/H exercises include Worker, 100 REVIEW, HTTP 10 ms, paid creation, rotation, discovery, inventory, adoption, calendar, campaign, local mail fixture and authenticated reads. Billing is disabled. The backup case adds a concurrent logical dump with the backup role, restoration and comparison. Two expected fixture writes with peak one in flight, 300 review reads and no unchanged transition rewrite. No permission cache. All comparisons below use the median of three processes per cell.

The initial short probe applied concurrent collectors to both versions. With regular scrapes, elapsed 13395 → 13319 ms, process CPU 7.164 → 7.002 s, SQL 13959 → 13901 and REVIEW lag p99 12954 → 12765 ms. With backup, elapsed 13981 → 13722 ms, CPU 7.244 → 7.254 s, SQL 13959 → 13901 and lag 13494 → 13237 ms. Median customer maxima rose 58 → 106 ms without dump (individual 58/40/97 → 169/56/106), staff 56 → 52 ms. During dump customer maxima fell 153 → 93 ms, staff 119 → 104 ms. About eleven reads per endpoint cannot establish p99. A second fixed-count probe follows below.

## Browser and data access

Actual built web and admin applications in the repository smoke fixtures, synthetic HTTP and many repeated navigations. The first web /account trace through the first devices response request included three auth/me, two subscription, orders, unread, config and devices GET starts. Orders, subscription, unread and config began within 3 ms of one another. The first staff dashboard transition started notifications, dashboard, config and me within 3 ms, then operations/status about 245 ms later. These are request starts at the fixture server, including requests whose responses can be discarded. A viewport matrix revisits pages, switches roles and exercises errors. Counts across that entire matrix would overstate normal user demand.

- Web features/auth/queries.ts shares auth/me with zero stale time, a 30 s interval and no retry. New observers can revalidate. Config has 15 s freshness and a 30 s interval. The ordinary client default permits a retry. The account shell queries unread notices conditionally, overview requests three orders, devices depend on subscription readiness, and support can refresh every 30 s.
- features/account/account.tsx scopes owner reads to user, session and path with an abort signal and no retry. The API wrapper sends session context, suppresses HTTP caching and coordinates refresh with Web Locks. Logout cancels outstanding reads, removes non-auth data and clears current identity. Retain the session checks around asynchronous protected reads. Sharing a stale result across an account switch could render another owner's financial information.
- AdminWorkspace and views.tsx use current user plus path for staff queries. Session, service state and latest notifications can refresh at 30 s, inventory at 5 s unless operation tracking owns the refresh. Keep cancel and removal on logout and targeted invalidation on mutation. Identity and financial changes require authoritative follow-up reads. No automatic mutation replays added.
- Normal TanStack stale-focus and reconnect behavior can cause another fetch. Hidden-tab polling is suppressed by default, not a guarantee that all in-flight HTTP is cancelled. The trace establishes repeated reads, not equivalence of their security contexts. Leave query invalidations, focus handling, retry semantics and visual assets unchanged. Test long offline intervals, two tabs and cross-account transitions under real network delay during qualification.

## Interpretation limits and production recommendation

Keep the current pool settings, existing maintenance reserve, rate controls, PostgreSQL defaults, crypto parameters, monitor intervals and both network profiles. Under contention investigate pool occupancy, lock holders and request mix before increasing connections. High concurrency in this experiment is not a customer capacity commitment. Three processes identify reproducible costs, not tight confidence intervals. No direct wall-clock decomposition of every SQL request into pool, hydration, JS and socket time. Parallel statements can overlap. No separate per-route backend PSS or physical disk latency attribution. Migrator/backup maxima under deployment overlap, interactive provider latency and live billing were not established. Commercial, identity and cancellation correctness also depend on integration regressions, not a standalone benchmark for each possible pairwise race.

## Proposed RM-05 qualification matrix (not executed here)

For each topology (Single, Split with separate Edge) cap the application host including PG17 at 2 vCPU and 4 GiB, meter Edge separately. For each dataset (10k, 50k, 100k current subscriptions with 250k, 1M, 5M observations respectively and equivalent historical revisions, queued findings and recipients) restore identical snapshots before each build. Use three paired 6-hour trials per cell in alternating order, baseline 9b31072 and reviewed release candidate. Use only fixtures. Keep the disposable empty and 50k/250k exact RM-01 controls as preflight outside the soak.

| Minute interval | Load and checks |
|---|---|
|0–30|Cold start, then four equal idle windows with panel and monitoring OFF/OFF, OFF/ON, ON/OFF and ON/ON|
|30–90|Read mix, one 10-minute step per width 1/5/10/25/50/100, include backend and browser traces|
|90–150|Three 20-minute arrivals at 100/500/1000 per second offered, cap outstanding at 25, log rejected starts and completed work independently|
|150–210|Equal 15-minute windows of commerce, identity, combined Worker and same-key contention. Include revocation, concurrent reversal, calendar and synchronization, 1000 REVIEW and 1000 mails|
|210–255|Three 15-minute windows at width 10, overlap regular scrape, forced slow group, then dump and autovacuum. Verify restored ACL and obligations separately|
|255–315|Six 10-minute windows covering listener disconnect, PG restart, Worker restart, panel 429, lost write response and SMTP timeout. Check outstanding leases and recovery|
|315–360|15 minutes burst up to width 200 if memory permits, 15 minutes drain and serial reads, 15 minutes idle memory and connection recovery|

For every window capture offered/accepted/success/conflict/error counts, queue lag, p50/95/99/max with counts, pool and lock occupancy, SQL calls/execution, WAL/temp, RSS/PSS, one-second CPU and cgroup throttling. Record cold and warm separately. Compare matched work and retained memory, investigate any tail outside the pre-recorded envelope on its matched fixture. Stop on duplicated allocation, lost entitlement, unauthorized operation, invalid evidence acceptance, cross-account disclosure, uncontrolled backlog or OOM. Report incomplete cells explicitly. No approval for live activation follows from synthetic qualification.

## Contention control

Three trials with 50 concurrent interactive transactions, pool of five and artificial 4 ms pg_sleep inside the critical section. Median p95 milliseconds. Begin includes pool admission plus BEGIN. Hold includes lock acquisition through transaction completion. RTT is SELECT 1. Waiters are peak sampled advisory waiters.

| Lock | Key | Begin | Acquire | Hold | RTT | Waiters |
|---|---|---:|---:|---:|---:|---:|
| Entitlement | shared |262.12|30.04|36.28|1.14|4|
| Entitlement | distinct |73.33|1.98|9.09|1.50|0|
| Term | shared |245.88|23.73|29.52|0.93|4|
| Term | distinct |72.51|1.45|9.32|1.42|0|
| Staff | global |266.57|34.59|41.06|1.00|4|

This intentionally magnifies head-of-line blocking. These durations are not normal payment service times. Keep serialization and avoid network work under the lock. In three independent ACCESS EXCLUSIVE holds on AudienceCampaign under PG17, the restricted collector returned regular up and both slow and growth unavailable after 800.47–801.43 ms. Relation size probes also need the table lock. Late results stayed unavailable and a fresh acquisition after release succeeded.

## API route matrix

Baseline → candidate. Latency columns are p50/p95/p99/max in ms. Read the third value as maximum only for small samples (including the 30-call route rows), not a population percentile. Width rows use 400 requests, arrival suffix is interval ms. Cold samples are excluded. See method above. Reproduce with python3 ops/research/rm01/summary.py --api BASELINE_RESULTS CANDIDATE_RESULTS.

| Route or workload | SQL | PG ms | CPU ms | Body B | Query chars | Latency ms | Ops/s | PSS MiB | Missed | Throttled ms |
|---|---|---|---|---|---|---|---|---|---|---|
| capture | 20.2 → 20.2 | 57.82 → 70.81 | 29.48 → 29.77 | 0.0 → 0.0 | 7539.8 → 7539.8 | 127.81/188.39/188.39/188.39 → 129.79/185.21/185.21/185.21 | 26.52 → 26.98 | 134.35 → 134.23 | 0 → 0 | 0.0 → 0.0 |
| allocation | 14.0 → 14.0 | 42.97 → 47.45 | 7.42 → 8.13 | 0.0 → 0.0 | 4389.6 → 4389.6 | 61.83/73.5/73.5/73.5 → 67.29/78.38/78.38/78.38 | 68.02 → 63.64 | 134.43 → 134.39 | 0 → 0 | 0.0 → 0.0 |
| password | 8.83 → 8.83 | 2.05 → 1.68 | 15.17 → 14.7 | 0.0 → 0.0 | 2661.67 → 2661.67 | 23.67/39.59/39.59/39.59 → 21.92/40.09/40.09/40.09 | 76.78 → 79.71 | 134.66 → 134.65 | 0 → 0 | 0.0 → 0.0 |
| samePurchase | 8.6 → 8.6 | 24.77 → 21.77 | 3.99 → 4.21 | 0.0 → 0.0 | 1928.4 → 1928.4 | 34.92/41.11/41.11/41.11 → 31.69/38.67/38.67/38.67 | 121.06 → 128.67 | 134.8 → 134.66 | 0 → 0 | 0.0 → 0.0 |
| differentPurchases | 18.0 → 18.0 | 2.93 → 3.36 | 7.89 → 8.69 | 0.0 → 0.0 | 4483.0 → 4483.0 | 48.26/49.62/49.62/49.62 → 47.73/51.41/51.41/51.41 | 100.53 → 97.23 | 134.82 → 134.96 | 0 → 0 | 0.0 → 0.0 |
| web/auth/me | 4.0 → 2.0 | 0.14 → 0.13 | 3.08 → 1.97 | 233.0 → 233.0 | 1984.0 → 493.0 | 3.83/4.54/4.68/4.68 → 2.24/3.17/3.38/3.38 | 255.11 → 422.85 | 137.99 → 137.01 | 0 → 0 | 0.0 → 0.0 |
| web/auth/sessions | 4.0 → 3.0 | 0.3 → 0.28 | 3.56 → 3.26 | 5278.0 → 5278.0 | 2239.0 → 1358.0 | 4.29/5.12/6.37/6.37 → 3.96/4.85/4.86/4.86 | 220.83 → 244.95 | 145.42 → 144.12 | 0 → 0 | 0.0 → 0.0 |
| web/auth/oauth/identities | 6.0 → 5.0 | 0.57 → 0.58 | 4.2 → 3.88 | 275.0 → 275.0 | 2010.0 → 1129.0 | 5.2/7.28/8.22/8.22 → 4.69/7.0/8.62/8.62 | 185.34 → 201.09 | 147.67 → 147.75 | 0 → 0 | 0.0 → 0.0 |
| web/me/subscription | 20.0 → 18.0 | 0.35 → 0.38 | 9.89 → 8.5 | 1120.0 → 1120.0 | 8287.0 → 6084.0 | 13.88/15.59/17.85/17.85 → 11.77/12.89/14.19/14.19 | 71.21 → 83.56 | 152.62 → 148.59 | 0 → 0 | 0.0 → 0.0 |
| web/me/subscription/periods | 8.0 → 6.0 | 0.23 → 0.28 | 4.69 → 3.67 | 745.0 → 745.0 | 4241.0 → 2750.0 | 5.5/7.57/10.2/10.2 → 4.85/5.92/6.62/6.62 | 166.06 → 200.6 | 157.18 → 153.58 | 0 → 0 | 0.0 → 0.0 |
| web/me/subscription/management | 10.0 → 8.0 | 0.3 → 0.29 | 6.24 → 6.04 | 100.0 → 100.0 | 4149.0 → 2658.0 | 7.56/9.88/11.82/11.82 → 6.64/9.62/12.58/12.58 | 122.92 → 142.14 | 157.45 → 157.8 | 0 → 0 | 0.0 → 0.0 |
| web/plans | 6.0 → 6.0 | 0.17 → 0.15 | 2.93 → 2.81 | 368.0 → 368.0 | 1566.0 → 1566.0 | 3.89/5.42/6.35/6.35 → 3.76/5.3/6.79/6.79 | 245.62 → 236.56 | 157.57 → 157.87 | 0 → 0 | 0.0 → 0.0 |
| web/orders | 17.0 → 15.0 | 0.4 → 0.37 | 6.29 → 5.02 | 1399.0 → 1399.0 | 7810.0 → 6319.0 | 8.7/13.12/14.63/14.63 → 7.77/8.97/9.21/9.21 | 110.66 → 127.36 | 160.42 → 158.38 | 0 → 0 | 0.0 → 0.0 |
| web/orders/:order | 19.0 → 17.0 | 0.4 → 0.39 | 7.26 → 6.19 | 763.0 → 763.0 | 8838.0 → 7347.0 | 10.34/12.83/15.73/15.73 → 8.28/10.89/13.41/13.41 | 91.4 → 111.88 | 160.72 → 161.77 | 0 → 0 | 0.0 → 0.0 |
| web/orders/:order/payments | 7.0 → 5.0 | 0.19 → 0.19 | 5.2 → 3.06 | 393.0 → 393.0 | 3357.0 → 1866.0 | 5.92/10.03/13.59/13.59 → 4.23/5.33/5.56/5.56 | 146.27 → 229.03 | 163.95 → 161.84 | 0 → 0 | 0.0 → 0.0 |
| web/me/notices | 3.0 → 2.0 | 0.11 → 0.1 | 2.32 → 1.61 | 30.0 → 30.0 | 1597.0 → 716.0 | 2.67/3.49/5.6/5.6 → 2.0/2.37/2.74/2.74 | 346.1 → 493.34 | 164.08 → 161.87 | 0 → 0 | 0.0 → 0.0 |
| web/me/notices/unread | 3.0 → 2.0 | 0.12 → 0.1 | 2.31 → 1.44 | 12.0 → 12.0 | 1414.0 → 533.0 | 2.8/3.44/4.41/4.41 → 1.89/2.64/2.73/2.73 | 334.17 → 513.67 | 164.18 → 161.94 | 0 → 0 | 0.0 → 0.0 |
| web/me/support/cases | 6.0 → 5.0 | 0.12 → 0.12 | 3.18 → 2.72 | 30.0 → 30.0 | 1867.0 → 986.0 | 3.87/5.64/5.76/5.76 → 3.19/4.12/8.3/8.3 | 244.83 → 292.76 | 164.52 → 165.18 | 0 → 0 | 0.0 → 0.0 |
| admin/me | 5.0 → 2.0 | 0.14 → 0.1 | 2.5 → 1.71 | 719.0 → 719.0 | 1445.0 → 777.0 | 2.95/4.6/5.47/5.47 → 1.88/3.24/3.67/3.67 | 306.05 → 490.43 | 165.69 → 165.88 | 0 → 0 | 0.0 → 0.0 |
| admin/dashboard | 22.0 → 19.0 | 0.71 → 0.69 | 11.54 → 9.35 | 1296.0 → 1296.0 | 7484.0 → 6816.0 | 14.58/19.2/43.92/43.92 → 13.3/19.47/23.6/23.6 | 61.48 → 69.8 | 169.85 → 166.46 | 0 → 0 | 0.0 → 0.0 |
| admin/users | 7.0 → 4.0 | 0.18 → 0.22 | 4.18 → 4.22 | 5307.0 → 5307.0 | 2162.0 → 1494.0 | 5.3/6.74/7.23/7.23 → 4.34/6.31/16.75/16.75 | 182.03 → 208.69 | 170.74 → 172.66 | 0 → 0 | 0.0 → 0.0 |
| admin/users/:user | 28.0 → 25.0 | 0.66 → 0.49 | 12.99 → 10.26 | 945.0 → 945.0 | 10878.0 → 9498.0 | 16.75/23.02/25.75/25.75 → 14.55/17.79/22.71/22.71 | 56.16 → 67.26 | 190.09 → 179.38 | 0 → 0 | 0.0 → 0.0 |
| admin/users/:user/identity-limits | 9.0 → 6.0 | 0.18 → 0.17 | 4.58 → 4.02 | 151.0 → 151.0 | 3242.0 → 2574.0 | 5.41/7.45/9.69/9.69 → 5.09/8.41/9.65/9.65 | 173.14 → 179.89 | 196.93 → 185.39 | 0 → 0 | 0.0 → 0.0 |
| admin/subscriptions | 14.0 → 11.0 | 2.88 → 2.83 | 6.88 → 7.0 | 9896.0 → 9896.0 | 7994.0 → 7326.0 | 14.16/18.17/25.2/25.2 → 14.33/17.37/18.09/18.09 | 67.93 → 67.18 | 201.52 → 199.76 | 0 → 0 | 0.0 → 0.0 |
| admin/orders | 17.0 → 14.0 | 0.38 → 0.45 | 5.59 → 5.78 | 5352.0 → 5352.0 | 5432.0 → 4764.0 | 8.16/9.99/11.0/11.0 → 7.63/13.6/14.75/14.75 | 118.09 → 119.5 | 208.4 → 204.84 | 0 → 0 | 0.0 → 0.0 |
| admin/orders/:order | 21.0 → 18.0 | 0.51 → 0.48 | 7.77 → 6.76 | 2335.0 → 2335.0 | 7053.0 → 6385.0 | 10.26/15.54/16.34/16.34 → 8.94/14.71/19.09/19.09 | 93.71 → 103.14 | 220.96 → 206.42 | 0 → 0 | 0.0 → 0.0 |
| admin/payments/attempts | 9.0 → 6.0 | 0.16 → 0.16 | 5.29 → 4.0 | 417.0 → 417.0 | 2054.0 → 1386.0 | 5.77/6.78/12.82/12.82 → 4.96/6.08/7.36/7.36 | 170.09 → 194.16 | 234.99 → 214.07 | 0 → 0 | 0.0 → 0.0 |
| admin/payments/transactions | 7.0 → 4.0 | 0.23 → 0.16 | 3.82 → 3.6 | 429.0 → 429.0 | 2171.0 → 1503.0 | 4.51/6.95/7.36/7.36 → 4.15/5.17/6.12/6.12 | 207.15 → 224.59 | 235.29 → 220.35 | 0 → 0 | 0.0 → 0.0 |
| admin/operations/status | 9.0 → 6.0 | 0.19 → 0.19 | 4.55 → 4.56 | 591.0 → 591.0 | 3157.0 → 2489.0 | 5.3/7.59/7.84/7.84 → 5.12/7.41/8.91/8.91 | 180.85 → 183.08 | 235.5 → 226.34 | 0 → 0 | 0.0 → 0.0 |
| admin/operations/inventory | 7.0 → 4.0 | 0.14 → 0.17 | 3.54 → 3.55 | 101.0 → 101.0 | 2368.0 → 1700.0 | 4.39/4.85/5.1/5.1 → 4.36/6.21/7.25/7.25 | 224.4 → 219.57 | 235.69 → 231.17 | 0 → 0 | 0.0 → 0.0 |
| admin/operations/adoption/pending | 5.0 → 2.0 | 0.12 → 0.12 | 2.23 → 2.56 | 30.0 → 30.0 | 1445.0 → 777.0 | 2.85/3.56/3.58/3.58 → 2.07/2.36/9.82/9.82 | 343.25 → 395.9 | 235.88 → 238.4 | 0 → 0 | 0.0 → 0.0 |
| admin/support/cases | 9.0 → 6.0 | 0.14 → 0.14 | 3.93 → 3.36 | 30.0 → 30.0 | 2087.0 → 1419.0 | 5.04/6.19/7.49/7.49 → 4.0/5.22/9.74/9.74 | 191.89 → 241.27 | 236.4 → 238.92 | 0 → 0 | 0.0 → 0.0 |
| admin/audit | 7.0 → 4.0 | 0.18 → 0.15 | 4.11 → 3.05 | 1401.0 → 1401.0 | 2129.0 → 1461.0 | 4.79/9.25/10.35/10.35 → 3.83/4.47/4.47/4.47 | 189.39 → 253.95 | 237.11 → 239.11 | 0 → 0 | 0.0 → 0.0 |
| admin/jobs | 13.0 → 10.0 | 0.33 → 0.3 | 6.93 → 4.94 | 9480.0 → 9480.0 | 3354.0 → 2686.0 | 7.99/10.59/20.38/20.38 → 7.03/8.03/8.23/8.23 | 119.54 → 139.96 | 243.98 → 240.17 | 0 → 0 | 0.0 → 0.0 |
| mix-1 | 12.0 → 9.8 | 0.2 → 0.2 | 5.62 → 4.66 | 605.8 → 605.8 | 4801.6 → 3477.0 | 3.48/17.11/21.99/27.64 → 2.08/15.39/16.76/27.36 | 127.5 → 157.59 | 260.03 → 256.83 | 0 → 0 | 0.0 → 0.0 |
| mix-5 | 11.99 → 9.8 | 0.36 → 0.31 | 5.71 → 4.74 | 605.8 → 605.8 | 4797.92 → 3477.0 | 9.35/55.71/71.64/75.36 → 5.82/49.38/64.53/85.01 | 226.5 → 273.78 | 282.11 → 278.96 | 0 → 0 | 315.17 → 275.19 |
| mix-10 | 11.96 → 9.8 | 0.35 → 0.34 | 6.24 → 4.74 | 605.8 → 605.8 | 4790.73 → 3477.0 | 33.11/96.35/125.37/154.29 → 24.1/80.58/89.96/95.88 | 224.27 → 283.15 | 298.27 → 284.19 | 0 → 0 | 659.69 → 345.35 |
| mix-25 | 11.89 → 9.8 | 0.33 → 0.34 | 5.8 → 4.73 | 605.8 → 605.8 | 4765.57 → 3477.0 | 78.8/205.65/242.3/261.36 → 63.16/178.13/199.81/203.21 | 235.87 → 280.34 | 305.69 → 300.29 | 0 → 0 | 449.98 → 424.85 |
| mix-50 | 11.72 → 9.8 | 0.35 → 0.3 | 5.5 → 4.46 | 605.8 → 605.8 | 4722.35 → 3477.02 | 155.62/387.77/402.21/442.6 → 118.43/316.17/341.54/356.65 | 245.25 → 303.01 | 309.64 → 306.58 | 0 → 0 | 522.1 → 427.97 |
| mix-100 | 11.43 → 9.81 | 0.34 → 0.32 | 5.27 → 4.4 | 605.8 → 605.8 | 4636.11 → 3477.08 | 300.94/725.54/762.98/795.34 → 251.24/583.89/638.94/673.88 | 256.97 → 303.33 | 310.89 → 308.09 | 0 → 0 | 477.23 → 349.78 |
| mix-200 | 10.8 → 9.8 | 0.31 → 0.32 | 5.14 → 4.5 | 605.8 → 605.8 | 4456.4 → 3477.0 | 586.73/1235.42/1261.15/1271.47 → 492.05/1053.41/1087.83/1100.42 | 260.45 → 296.42 | 314.33 → 313.31 | 0 → 0 | 399.43 → 399.67 |
| arrival-10 | 12.0 → 9.8 | 0.23 → 0.2 | 5.54 → 4.58 | 605.8 → 605.8 | 4801.6 → 3477.0 | 4.42/19.2/23.44/25.93 → 2.65/17.01/21.18/26.53 | 99.82 → 99.85 | 315.77 → 319.55 | 0 → 0 | 0.0 → 0.0 |
| arrival-2 | 12.6 → 10.29 | 0.36 → 0.38 | 5.58 → 4.53 | 619.15 → 615.75 | 5009.07 → 3656.14 | 72.57/197.76/216.9/218.28 → 59.79/157.37/175.27/180.69 | 235.94 → 288.75 | 322.59 → 328.04 | 138 → 101 | 178.41 → 195.57 |
| arrival-1 | 11.19 → 9.57 | 0.29 → 0.33 | 5.26 → 4.42 | 586.71 → 609.6 | 4499.18 → 3403.49 | 70.4/180.55/194.75/197.91 → 61.04/162.55/173.69/175.9 | 256.05 → 297.49 | 323.19 → 335.76 | 199 → 187 | 136.97 → 92.57 |
| recovery | 12.0 → 9.8 | 0.22 → 0.22 | 5.4 → 4.43 | 605.8 → 605.8 | 4801.6 → 3477.0 | 3.47/16.72/17.25/18.54 → 2.02/15.87/16.5/28.76 | 128.24 → 148.28 | 329.7 → 343.31 | 0 → 0 | 0.0 → 0.0 |
| cooldown | 1.0 → 1.0 | 0.05 → 0.06 | 0.38 → 0.39 | 0.0 → 0.0 | 60.0 → 60.0 | 0.51/0.77/1.99/3.41 → 0.46/0.75/1.88/6.05 | 1723.95 → 1855.44 | 329.94 → 343.6 | 0 → 0 | 0.0 → 0.0 |
| staff | 4.0 → 4.0 | 22.22 → 22.1 | 1.21 → 1.15 | 0.0 → 0.0 | 86.0 → 86.0 | 25.87/29.08/32.1/32.1 → 25.68/28.66/32.48/32.48 | 182.0 → 182.81 | 329.98 → 343.65 | 0 → 0 | 0.0 → 0.0 |
| merchant | 4.0 → 4.0 | 21.5 → 21.77 | 1.22 → 1.16 | 0.0 → 0.0 | 110.0 → 110.0 | 25.64/26.21/28.41/28.41 → 26.28/27.43/30.62/30.62 | 189.51 → 184.7 | 330.02 → 343.69 | 0 → 0 | 0.0 → 0.0 |
| term | 4.0 → 4.0 | 22.46 → 21.47 | 1.33 → 1.45 | 0.0 → 0.0 | 110.0 → 110.0 | 27.95/29.84/30.35/30.35 → 25.69/29.06/33.8/33.8 | 179.79 → 180.12 | 330.06 → 343.73 | 0 → 0 | 0.0 → 0.0 |
| scrapeMix | 11.97 → 9.81 | 0.43 → 0.36 | 5.62 → 4.46 | 605.8 → 605.8 | 4794.37 → 3480.72 | 32.63/91.4/100.92/124.02 → 22.91/78.99/88.51/99.59 | 236.3 → 284.13 | 350.49 → 361.18 | 0 → 0 | 492.13 → 357.76 |
| sessions | 5.25 → 5.0 | 12.37 → 8.82 | 2.77 → 2.6 | 0.0 → 0.0 | 1026.0 → 1024.0 | 15.72/22.45/26.43/26.43 → 16.01/20.6/23.61/23.61 | 266.73 → 278.37 | 350.56 → 361.26 | 0 → 0 | 0.0 → 0.0 |
| revocation | 9.0 → 9.0 | 2.4 → 2.3 | 5.55 → 5.67 | 0.0 → 0.0 | 1254.0 → 1254.0 | 10.48/10.48/10.48/10.48 → 11.4/11.4/11.4/11.4 | 95.31 → 87.65 | 350.57 → 361.27 | 0 → 0 | 0.0 → 0.0 |

## Follow-up on short-sample regressions

Initial p95 increased on orders (9.99 → 13.60), identity limits (7.45 → 8.41), inventory (4.85 → 6.21) and dashboard (19.2 → 19.47). Three additional trials of 400 sequential requests per route per version showed lower median p95 and p99 on all four. Orders maximum still doubled and identity limits maximum increased. A scheduling outlier is possible, not proven. Keep maximums in the long-run review.

| Route or workload | SQL | PG ms | CPU ms | Body B | Query chars | Latency ms | Ops/s | PSS MiB | Missed | Throttled ms |
|---|---|---|---|---|---|---|---|---|---|---|
| admin/orders | 17.0 → 14.0 | 0.42 → 0.41 | 6.1 → 5.55 | 5352.0 → 5352.0 | 5432.0 → 4764.0 | 8.68/10.88/16.19/23.68 → 7.46/10.13/13.91/47.57 | 111.69 → 125.88 | 185.37 → 191.08 | 0 → 0 | 0.0 → 0.0 |
| admin/users/:user/identity-limits | 9.0 → 6.0 | 0.16 → 0.18 | 4.96 → 4.1 | 151.0 → 151.0 | 3242.0 → 2574.0 | 6.51/8.4/13.0/20.8 → 5.14/7.12/10.43/25.27 | 147.59 → 182.21 | 242.56 → 238.63 | 0 → 0 | 0.0 → 0.0 |
| admin/operations/inventory | 7.0 → 4.0 | 0.09 → 0.08 | 3.67 → 3.04 | 101.0 → 101.0 | 2368.0 → 1700.0 | 4.68/6.03/12.23/17.19 → 3.74/4.78/6.32/15.5 | 203.97 → 262.58 | 249.75 → 245.59 | 0 → 0 | 0.0 → 0.0 |
| admin/dashboard | 22.0 → 19.0 | 0.71 → 0.65 | 10.51 → 9.42 | 1296.0 → 1296.0 | 7484.02 → 6816.0 | 14.95/18.84/27.65/45.49 → 13.04/17.81/23.84/31.97 | 65.14 → 73.05 | 286.67 → 278.48 | 0 → 0 | 0.0 → 0.0 |

## Mixed fixed-count follow-up and local checks

BURST=1 uses 100 reads of each endpoint per trial, serial collection on 9b31072 and concurrent groups on the candidate. Three alternating trials per cell. The p99 rank is one observation below maximum, so tail estimates remain sensitive. Each latency cell lists median trial p50/p95/p99/max in milliseconds.

| Scrapes | Customer | Staff | Drain ms | Process CPU s | SQL | REVIEW lag p99 ms |
|---|---|---|---|---|---|---|
| Regular |19/28/55/73 → 16/24/62/95|22/38/70/101 → 21/31/38/60|14717 → 14431|9.76 → 9.43|18478 → 17975|14309 → 14052|
| With dump |19/39/72/73 → 16/40/81/96|23/57/86/90 → 21/59/94/109|15253 → 15113|9.70 → 9.49|18486 → 17988|14843 → 14727|

Customer p99 increased in both cells. Backup staff p99 increased in all pairs and the worst observed maximum reached 191 ms. During dump median throttled time rose 744 → 826 ms against 83 → 91 ms without dump. PSS was within 0.2 MiB in both pairs. No sampled lock wait. Dump and overlapping queries compete for resources, but the role of CPU throttling versus changed collection order is not isolated. Do not interpret better throughput as an improvement in all tails. For independent review flag the dump window and test staggered collection in a controlled comparison before any change to scrape cadence. Avoid concurrent manual maintenance at peak traffic.

Local checks passed including 955 unit, 66 contract and 576 PostgreSQL integration tests, typecheck, lint, build and architecture guards. Browser smoke covered 480 web and 910 staff viewports, no saved screenshots. Protected originals 31/31, zero geometry violations. Entry gzip bytes JS/CSS web 135584/19154 and staff 140012/25673. CI and deployment results belong to the final commit checks on PR 31. No release or merge.
