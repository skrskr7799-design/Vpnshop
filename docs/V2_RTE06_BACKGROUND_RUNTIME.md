# RTE-06 · Background runtime

This implements the hybrid decision from [RTE-05](V2_RTE05_SCHEDULING_ADR.md).
The unit of ownership remains a PostgreSQL row. No scheduler service, Redis,
migration, new role, grant, port, environment setting or extra secret is needed.
The existing restricted Worker and Notifications URLs each open one additional
session while their process runs. Reserve both slots when sizing connections.
Prisma's pool cannot guarantee session affinity across transactions. The pinned
`pg` client owns LISTEN only. It needs a direct or session-preserving connection.
Billing does not open this connection.

## Dispatch map

Budgets below are waits between available turns, in addition to work already
running, contention and I/O. None promises completion within that time.
All existing provider admission checks apply.

| Operation | Wake and timing | Failure and readiness |
|---|---|---|
| Subscription boundaries | Projecting a new assignment writes the revision and signals Worker in the same transaction. Scan the earliest boundary. Refresh up to 20. Staging also checks paused assignments. | Reproject from durable periods. Busy rows use SKIP LOCKED and the 3 s fallback. Worker progress and live schema check required. |
| Revision fulfillment, manual verification and late response | Assignment creation, operator verification, recheck and settlement signal Worker. Future nextAttemptAt sets a timer. Up to 50 serial claims, then yield. | Staging only. Preserve panel verification, lease, owner, generation, verify-first recovery, retry delays and existing write budget. A failed panel gate pauses remote work. Expired running leases are rediscovered within a polling turn. |
| Panel access | Enqueue and operator recheck signal Worker. Future checkAt participates in the timer. | Retain the committed one-write reservation, deferred check and readback. Self-deferral is discovered on the next bounded scan. |
| Discovery, inventory and adoption | Check routine panel work at most once per 3 s after a turn. Discovery remains gated at 60 s and inventory keeps its configured due time and page limit. | Bounded polling avoids extra upstream calls on a burst of local hints. Resume from persisted state. Worker progress required. |
| Offer publication | Admin schedule/cancel sends a hint. Read up to 10 due heads and the next future time together. When publication hints arrive less than 1 s apart for at least 1 s, return this lane to its original 3 s polling budget. A gap of 1 s resets the burst on the next hint. Earlier subscription and panel deadlines retain priority. After a productive full batch check again within 100 ms. | Revalidate schedule, time, plan and actor inside each original transaction. Skip locked plans. No successful work means no tight rescan. |
| Audience campaigns | Signal once on committed enqueue. Retain batches of 25 and per-recipient checks. After a productive campaign turn use 250 ms, then 1 s and 3 s when idle. | The batch remains atomic. Resume remaining recipients after failure. Same Worker readiness. |
| Notification outbox | Mail enqueue signals its own channel. Recompute the earliest expiry or eligible retry including lease and attempt cap. Keep one delivery attempt per 3 s minimum start spacing. Idle hints coalesce for up to 100 ms. | Keep encryption, claim predicate, 2 minute lease, 60 s retry and SMTP failure semantics. Retried due times are picked up through the existing consumer's next scan. No external SMTP needed in the lab. |
| Billing | Preserve RTE-03, including positive evidence for omission and guarded retention on uncertainty. A retained process checks the database every 3 s. | No financial adapter admitted. Inbox, unknown outcomes, reconciliation and refunds remain mock-only. There is no live financial dispatcher to accelerate. No extra listener or change to financial SLA. |
| Legacy fulfillment | Test-only path remains on the supplied poll interval, default 3 s. | Legacy writes, reschedule and requeue do not dispatch production work. |

## Failure boundaries

* The shared wake latch clears **before** a scan. A constant channel hint
  during a scan remains pending. Repeated hints coalesce. A minimum yield of up to
  50 ms protects Worker from a hint flood. The timer can expire earlier for a
  known deadline. Business predicates always reread authorized state.
* Initial LISTEN precedes catch-up. On an error, continue scanning at most 3 s
  apart when idle. Retry the dedicated connection after 250 ms, doubling up to
  30 s. Successful resubscription forces another scan. Only publication hints carry a fixed single letter (p). No identifiers or job data are sent. Any database client able to notify can cause an extra check.
  PostgreSQL can reject a notifying transaction if its notification queue is full.
  Such a transaction fails atomically. Never hold the listener in a transaction.
* Worker uses one read for the schema floor, period, offer and campaign heads
  and applicable staging deadlines. Existing indexes cover the heads. Mail's
  effective deadline depends on expiry, lease and attempts, so the aggregate can
  scan the outbox. Reassess this cost on large retained outboxes. No new index
  or data migration is assumed.
* Liveness is process-local. Readiness runs a fresh PostgreSQL schema check.
  A listener in fallback can be ready only while the loop itself is making
  progress. Worker retains its previous progress window and 15 s persisted
  heartbeat. A leased handler exceeding one configured lease duration becomes
  unready even with successful timer renewals. This does not revoke the lease.
  Mail and retained Billing require a successful turn within 30 s.
* Stop interrupts idle and retry waits, closes the listener and prevents new
  claims between units. Existing maximum drain times remain 55 s by default
  for Worker and 27 s for periodic processes. A forced exit leaves the existing
  lease recovery rules in effect. Delivery semantics do not become exactly-once.
* Existing backups and PITR contain the durable work. Lost hints across restore,
  mixed-version updates and rollback are covered by catch-up and fallback.
  Old processes ignore new hints. MZT Probe, deployment profiles, monitoring
  thresholds, credentials and external transport remain unchanged.

## Reproduction

Use the branch workflow `runtime-background.yml`. The experiment appends
`ops/research/background/Dockerfile` to the pinned revision's Dockerfile.
The application stage and static probe are used unchanged. A network-isolated
lab runs PostgreSQL 17, the three actual Node entrypoints, Prisma, the listener
sessions, five-second readiness probes and the Python driver within one 2 CPU,
4 GiB cgroup. It uses the project's migrations and role grants. The driver
creates disposable fixtures directly with SQL and emits the same publication hint
as the candidate writer. No live API, SMTP, payment or panel traffic is used.
The lab measures the background stack, excluding web requests, monitoring and
the external ingress. The SQL writer and sampler are included in CPU costs.

For each revision run each workload twice for 900 seconds after startup.
The mixed processes model a retained guarded Billing and enabled mail without
outbound traffic. The loaded handler is actual authorized offer publication.
Rare submits one every 7.1 s, busy every 400 ms, scheduled every 550 ms with a
1.7 s delay, backlog submits 100 in one transaction every 45 s. The last
10 s allow draining. Every input must produce its own published version.
The pre-update database clock saved in finishedAt measures deadline lag
inside the handler, with millisecond precision. Commit latency measures the
full write-to-publication commit interval using PostgreSQL transaction commit
timestamps. It includes scheduled waiting. Drain measures the slowest commit
in each batch. These are separate from enqueue-to-claim latency.

Download artifacts into a fresh directory and pool both repetitions.

```sh
gh run download "$RUN_ID" --pattern 'rte06-*' --dir measurements
python3 ops/research/background/report.py measurements
```

The report pools raw 100 ms samples and individual jobs for nearest-rank
percentiles. It averages cumulative CPU seconds and SQL calls across repeats.
CPU percent uses one logical core as 100%. Cgroup memory includes filesystem
cache. SQL includes the writer and transactions visible to pg_stat_statements.
Connection counts are post-window snapshots. Each fault suite runs **after**
the steady window and writes its own completion record. Missing fault records
never count as success. A short local smoke run has no comparable CPU or memory
isolation and cannot pass the report's duration checks.

## Why dense publications retain their previous interval

The [initial experiment](https://github.com/skrskr7799-design/Vpnshop/actions/runs/48926420570)
exposed redundant catch-up queries. The next version folded readiness,
candidate selection and future deadlines into one statement. Even after that
change, the [immediate-wake experiment](https://github.com/skrskr7799-design/Vpnshop/actions/runs/48929834448)
spent 26.51 CPU seconds per scheduled window against 19.91 for the reference.
A [1.5 second batching experiment](https://github.com/skrskr7799-design/Vpnshop/actions/runs/48933173733)
still cost 22.61 against 18.38 in that workload. There is no requirement to
accelerate bulk publication at this cost. The dense stream therefore returns
to the pre-existing poll budget. Isolated schedules keep their timer. The
coalescer cannot filter any empty hint, including a revision or resubscription.
Earlier subscription boundaries and panel deadlines remain independent.

In the 1.5 second experiment all ten candidate fault suites passed. Two of ten
historical reference suites missed the post-restart Worker readiness deadline
after recording valid 900 second windows. An independent local restart test
observed Prisma P1017 on successive reference Worker turns, consistent with
stale pooled connections. The hosted failures identify the delayed service
but do not establish the Prisma error code. Retain these failures in the
record. Never retry a measurement to replace a failed fault result.

## Acceptance evidence

The [final runtime matrix](https://github.com/skrskr7799-design/Vpnshop/actions/runs/48936270878)
uses application revision `6fa5f185c477cbfaca43bb54993b92d1604e2d9d` and
baseline `a7781d7f36a3905504b3665ec07535485f03d4d6`. Each idle observation
window recorded 5,377 total statements on the baseline and 1,789 on the
candidate. The mean cgroup memory in those runs rose from 235.36 to 246.81 MiB.
The extra per-process listener and its client have a cost. No blanket memory
reduction or production VPS saving is inferred. See the comparison job for
pooled latency distributions and the fault outcome of each variant.

In the [standalone 5.8.1 check](https://github.com/skrskr7799-design/Vpnshop/actions/runs/48936270867/job/150510234457)
the last down command reported a live project workload after Docker stop.
The service name was not captured. Keep the failure visible. Standalone
acceptance now records safe per-container state on failure and explicitly
checks that the same Worker exits with code zero without an OOM kill.
No change to the CLI stop policy or its deadlines was made.
