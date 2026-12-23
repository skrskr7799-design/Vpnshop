# RM-02 · Worker scheduling

The original study below describes the reviewed build `76e558a1`. See [Extended corrective pass](#extended-corrective-pass) for the current SMTP, throttling and measurement contracts.

## Pre-implementation budget (0e0ce318)

Run `bash ops/research/rm01/run.sh scheduling full` and `bash ops/research/rm01/run.sh mail-review full`.
Use a disposable Linux Docker host with the RM-01 prerequisites. No CI trigger.
110 due inactive assignments including 22 abandoned real claims, one loopback
RemnawaveClient GET per settlement. At 10 ms the first 50 monopolised about
2.5 s, with 100 ms about 7 s. Every completion issued a transactional wake.
These are service opportunities, not payment-to-delivery guarantees.

* Allow 250 ms per external slice (about five fast or two slow revisions),
  up to eight revisions. Check before the next claim. One in-flight operation
  may overrun. Keep oldest-due order including paid work, with revision
  weight up to eight versus one access action and one step per routine.
* Calendar/paused 20 shared 10/10, publications 10, campaigns one existing
  batch per local pass. Revisit local work between slices. Target first
  Access and eligible Discovery/Inventory/Adoption checks under 600 ms on
  this unloaded fixture at both delays (including one overrun), no more than
  20% additional direct drain time. Preserve independent routine 3 s and
  discovery 60 s minima, fallback and dense publication rules.
* SMTP 1000 unpaced local deliveries took 5.16 s versus a scheduler floor of
  2997 s. Target below 15 minutes for a healthy fast relay with 1000 ready
  messages, FIFO, bounded sequential service only. Failures retain backoff.
* Stable REVIEW: zero identical transition updates. Keep all probes and
  fresh evidence checks. 1000 isolated self-updates generated 585279 WAL bytes.

## Scheduling contract

The production loop still runs local maintenance before panel admission. Keep
the RM-01 cursor and reserved boundary slots, transactional publication
predicates, dense coalescing and one campaign transaction. Local work has
count limits, not a wall-clock timeout. A blocked SQL statement can delay all
categories. No extra idle timer or new resident process.

The old loop drained up to 50 revisions before even checking Access. Now the
volatile phase resumes at Access, Discovery scheduling, Inventory or Adoption
after a slow step. A slow claim or remote operation finishes before the next
budget check. No lease prefetch, parallel dispatch, cancellation of a reserved
write, paid queue bypass or new authority. Paid work shares the first weighted
slot with other revisions in existing due order. Heavy drift traffic can
therefore still delay a payment. The continuation yields to local deadlines
without charging a second 50 ms pause. The discovery producer still has its
60 s gate. Addressed searches and full pages share the existing ordered
inventory claim, with separate durable deadlines. No new scan on login.

One long operation can exceed a slice. The first 500 ms request in the live
case deliberately tests this. The 250 ms rule limits admission of another
unit, not its duration. A local timer cannot prove a remote operation safe to
interrupt. No concurrency increase was tested or authorised.

Only a previously completed CONFIRMED read-only match with no previous
error, first attempt and next drift deadline beyond the 3 s fallback skips
NOTIFY. The initial implementation suppressed the first confirmation as
well. The restricted-role suite caught this and the implementation was
narrowed, keeping that assertion intact. Keep immediate, uncertain, changed-epoch and superseded
signals. New projections, delayed-response checks, action requests and
operator verification still wake transactionally. A wake during the previous
50-item loop was latched, so removing 110 SQL notifications does **not** imply
110 avoided scans. Extra scans can be necessary for fairness.

The process probe remains independent of PostgreSQL. Readiness still needs
a database check, recent progress and no drain. Lease renewals cannot reset
the operation-stall clock. Validated nonterminal pages followed by a successful
caller guard can now report progress before the next GET. This does not renew
the panel contract or lease. Revocation, timeout, missing pages and lost
leases retain existing fail-closed paths. The existing 55 s default drain may
still expire inside an operation. A new worker must recover through the
existing lease, reservation and verification protocol. A 429 with Retry-After
was classified unavailable. The adapter does not promise to honour that
header. No timeouts or retry policies changed.

## Measurements

Linux cloud sandbox, shared 2 CPU quota and 8 GiB memory ceiling, disposable
PostgreSQL 17, Node 24, warm filesystem, no forced GC. This is not an
integrated 4 GiB VPS qualification. Timings in milliseconds. The following
direct tick comparisons used three rounds per delay and build on the base and
final code. The final fixture marks scheduled drift as previously completed. Direct calls bypass sleep.
Each row is the median across rounds, including the median of each within-run
quantile. Prisma duration is coarse and includes driver effects. Calls include
a concurrent 50 ms SQL probe. CPU includes the fixture and probe, excludes
PostgreSQL. RSS/PSS are end snapshots and vary with GC.

| GET | Build | Revision start lag p50/p95/p99/max | Service p50/p95/p99/max | First Discovery | Drain | SQL calls / logged ms | NOTIFY | CPU s | RSS/PSS MiB |
|---|---|---|---|---|---|---|---|---|---|
|10|base|2783/5145/5317/5366|41/58/78/98|2587|5415|4518/709|110|2.54|227/226|
|10|final|2181/4114/4269/4308|32/39/47/65|279|4340|4444/94|22|2.27|225/204|
|100|base|7688/14539/15090/15226|130/152/173/183|7123|15360|4724/548|110|2.74|232/208|
|100|final|7281/13925/14434/14564|123/137/178/217|272|14686|4740/194|22|2.90|171/150|

Range of first Discovery checks was 274–282 and 256–288 respectively on the
candidate. These were empty service opportunities, not a measurement of
successful adoption time. Ten forced idle ticks with panel OFF/ON cost 10/55
SQL calls on both builds. The 22 abandoned leases retained their wake. A single synthetic username GET at 50/100/250/500 ms
took 53/101/253/503 ms. Cold 10 ms took 64 ms. The lab's 750 ms deadline
aborted a 900 ms response in 755 ms. 401/403 were unauthorized, 429/500/503
unavailable. No live panel request or provider charge.

### Contact REVIEW and notification delivery

Keep exact lookup, second profile read, writer count, epoch, expiry, owner
and subscription locks. Only an identical REVIEW object is eligible for a
read instead of an update. The persisted full JSON must still match. New
evidence after OWNER recheck invalidates the earlier ID. No new retry or
PATCH path. Isolated EXPLAIN WAL bytes for 1/10/100/1000 self-updates were
622/4744/52194/585279 versus 56/76/394/2950 for a synthetic distinctness
filter. This is a write-cost control, not measured end-to-end savings. The
candidate uses a guarded exact SELECT in that branch. Regular observation
and confirmation writes remain. Avoiding N identical updates avoids up to N
obsolete tuple versions there. No change to evidence lifetime or retention.

The loopback SMTP sink accepts synthetic text with real encryption, outbox,
lease and Nodemailer. It excludes production TLS and authentication. Unpaced
drain for 20/100/500/1000 rows was 178/603/3044/5158 ms. The existing 3 s
minimum spacing implies at least 57/297/1497/2997 seconds to start the last
delivery. All types share due-time order. At 1000, this consumes 83.25% of
a one-hour password reset TTL, 3.47% of 24 h confirmation/security/support
TTL. Staff invites return a transient 24 h token through the command protocol
(staff.ts) without enqueueMail, so SMTP latency does not apply. Separate template and provider latency was not measured.

The proposed 15-minute target is unmet under the existing RTE-06 spacing.
For owner review, allow at most four sequential successes per three-second
turn, stop on first failure, shutdown or one second elapsed before another
claim. A fast relay could start the last batch at 747 s. This estimate
requires approval to raise the allowed send rate. Production spacing,
expiry, six attempts, two-minute lease, retry and rejection handling remain
unchanged. SMTP can duplicate after an ambiguous delivery.

### Paired live loop

Run `bash ops/research/rm01/run.sh live full` on the candidate with the
baseline object available locally. Six fresh processes alternate AB/BA/AB
against the same 110 targets. The listener is active, the panel fixture serves
only GET (500 ms first, 100 ms thereafter), and twelve due publications arrive
during the first GET. A Fastify readiness probe runs in-process roughly every
100 ms during the drain. The observed publication lag is measured to the
transaction's finishedAt. Dispatch is measured from before the enqueue
commit to the fixture observing a GET, so includes claim and local work.
No public internet or external credentials are required.

| Median of 3 | Base | Candidate |
|---|---:|---:|
| First dispatch |89|92|
| Dispatch p50/p95/p99/max |7885/14533/15034/15159|8082/14799/15324/15463|
| Publication p50/p95/p99/max |7127/13845/13845/13845|566/623/623/623|
| API ready p50/p95/p99/max |1/3/17/34|1/2/12/14|
| Drain including final probe |15355|15664|
| Worker scans / SQL calls |5 / 4964|112 / 4966|
| All NOTIFY statements |123|13|
| CPU s / peak s per sampled second |3.10 / 0.299|3.17 / 0.355|
| RSS / PSS MiB |164 / 163|163 / 162|

The median publication tail fell by about 95.5% at a cost of about 2%
additional drain time. The publication p99 is a maximum for this small
batch. This experiment does not establish general API performance or CPU
savings. Lock-wait samples and observed parent cgroup throttled time were
zero. Short waits can escape sampling. 13 producer hints remain. Scan count
includes maintenance before resuming a slice, not just notifications.
No attribution of an exact empty wake fraction is possible from these
counters because the latch coalesces sources.

### Recovery and SQL gates

`bash ops/research/rm01/run.sh restart quick` keeps the same disposable
tmpfs mounted through a clean PostgreSQL stop, five seconds down and fresh
postmaster. After missing the hint, LISTEN went to fallback, readiness fell
and returned, and 25 paused assignments recovered in 7973 ms from loss.
There were 25 periods and 50 desired rows including the originals.
`paused full` reuses the original RM-01 locked-head, historical, empty
adopted squads and mixed calendar assertions. Maximum elapsed for 150
recoveries was 2251 ms without history, 6994 ms with 50k history and
calendar and 4281 ms with 100k plus a locked head. The 50k run shared CPU
with typechecking. These runs cannot establish a trend by history size.
The lost-hint trial with 100k history first processed work after 60185 ms and drained in 62541 ms.
The virtual clock regression places a 500 ms external unit 100 ms before
the fallback deadline. The next pass scans 400 ms late, before another
claim. There is no absolute 60 s recovery guarantee.

`CYCLES=12 bash ops/research/rm01/run.sh hot full` gave 50k medians of
0.028 ms for paused selection and 0.048 ms for boundaries (sum 0.076 ms)
and 0.111 ms for the revision candidate, five EXPLAIN executions each.
`observations quick` gave median 0.667 ms for four operational view reads
with 250k observations. These are PostgreSQL execution times, excluding
client round trips. No index, grant, retention, schema, migration, process,
secret, production connection or deployment changes. Reverting application
code uses the same durable state.

### Paid service and capacity

Run `RM02_PAID_LAB=1 pnpm --filter @vpn/api test:integration` using the usual
disposable integration host (Docker, Chromium, pinned project toolchain,
generated client and built shared package). Keep the variable unset in CI.
The original commercial HTTP fixture and all assertions are shared by 30
extra tests. Parse stdout records beginning with RM02_PAID. Three independent
fresh paid cases and three lost-create cases per delay, each followed by
a due sync. Forced retry eligibility excludes backoff from the measurement.
No real money, SMTP service or panel is involved.

| Added GET/POST delay | Paid first ms (7 calls) | Lost response ms (4) | Verify first ms (3) | Confirmed sync ms (1) | Calculated paid/min | Calculated sync/min |
|---|---:|---:|---:|---:|---:|---:|
|10|495|322|134|52|121|1154|
|50|721|527|253|94.5|83|635|
|100|1089|704|404|147|55|408|
|250|2218|1379|885|306.5|27|196|
|500|3944|2333|1618|558.5|15|107|

These are median claim-through-settle service times for one verified email,
including the database, transport and synthetic server. Rate columns divide
60000 by that median, excluding scheduling, retry delays, other work and
jitter. A thousand profiles cannot realistically maintain a one-minute
sync at 100 ms here. Even at 10 ms there is very little headroom. A 500 ms
paid call chain occupied up to 4055 ms. At that latency one such chain can
delay publications for seconds despite the short admission slice. Full
per-profile sync intervals include previous service, deadline and queue lag.
Validate the chosen interval on deployment data before promising capacity.
No uncontrolled catch-up fan-out occurs. HTTP concurrency remains one in
this worker. A lost response produced exactly one POST in every case,
followed by verification, one allocation and one grant.

### Reproduction and limits

Use a clean checkout, available baseline Git object, Docker running Linux,
Node 24, pnpm from the repository and Prisma generated. Allow at least
8 GiB RAM on the lab host, 5 GiB free disk and room for Docker image layers.
The lab inherits RM-01 disposable PostgreSQL settings. Each shell mode
prints the result directory. Keep only numeric, synthetic results.
For a direct baseline comparison invoke the candidate's absolute run.sh
from the baseline checkout, which resolves git root from the working
directory. Run live from the candidate. Example commands follow.

```sh
bash ops/research/rm01/run.sh live full
bash ops/research/rm01/run.sh scheduling full
bash ops/research/rm01/run.sh mail-review full
bash ops/research/rm01/run.sh restart quick
bash ops/research/rm01/run.sh paused full
CYCLES=12 bash ops/research/rm01/run.sh hot full
bash ops/research/rm01/run.sh observations quick
```

Scheduling output arrays encode count, p50, p95, p99, max. Live arrays omit
count. Timings are from local monotonic clocks or the same host wall clock.
Requests, CPU, waits and memory include instrumentation. Direct scheduling
rounds share one process per build. Only live uses separate paired processes.
The preliminary and corrected runs used different host load. Do not infer
a universal saving from differences in the direct table.

The measurements do not cover all customer endpoints, sustained competing
campaigns, live directory adoption tails, a 1000-customer end-to-end REVIEW
backlog, SMTP relay limits, or a prolonged external outage. The REVIEW SQL
control isolates tuple churn and does not model network/ownership cost.
At two reads and at least one lookup per stable retryable transition, 1000
such checks at 100 ms would consume at least 300 s of serial transport
before SQL. This is a lower-bound estimate. No cache of identity evidence
or extension of its five-minute validity is warranted. Keep measuring the
age of ready work, retryable transitions and WAL by operation in RM-03
before considering changes to data lifecycle. Leave the six-hour soak,
production-like Single/Split limits and complete API contention matrix for
RM-05. The local harness is not operational acceptance.

## Extended corrective pass

### Reproduction and scope

Use the RM-01 Linux prerequisites with both historical commits available locally.
Run from the repository root on a disposable host. The lab launches PostgreSQL 17
on loopback with a tmpfs, random credentials and no production configuration.
Each integrated trial gets a fresh database cloned from the same migrated
template and a fresh Node process. Fixtures run as the lab owner. The regular
integration suite separately tests runtime roles and restore. Do not run this
matrix as a routine CI check.

```sh
bash ops/research/rm01/run.sh integrated quick
bash ops/research/rm01/run.sh integrated full
# Use the Results directory printed by the last command.
python3 ops/research/rm01/summary.py /path/to/results/runs.jsonl
bash ops/research/rm01/run.sh smtp full
bash ops/research/rm01/run.sh live full
CYCLES=12 bash ops/research/rm01/run.sh hot full
bash ops/research/rm01/run.sh observations quick
```

`ONLY=10:1000 BUILD=candidate` selects the large integrated case.
`LARGE_ONLY=1` selects 1000 messages in smtp full. Allow about 21 minutes
for the whole paced SMTP series. Use only successful trials. The summary
takes one or more JSONL files, computes medians of run-level statistics
and retains the worst observed completion age. Never combine overlapping
trials. Check the number of trials per build. In a shared sandbox use
independent repetitions and report co-tenancy and outliers.

The integrated fixture seeds a real capture and allocation, drift, one
expired boundary and a paused projection, a rotation with deferred read-back,
targeted discovery, a queued inventory, automatic adoption, an offer, a
201-recipient campaign and AM-01 transitions. It exercises the scheduled
worker and HTTP adapter. The local server handles reads, creation and
rotation. Policy requests manual inventory with an explicit initial job.
The fixture includes the initial discovery record needed for commerce.
It does not model a daily inventory timer. The timeout profile delays one
business request by 1100 ms against a 1000 ms deadline and then recovers.
Metadata and squad probes are local and excluded from HTTP totals.
Both Fastify probes use real authenticated handlers in process. They exclude
network and TLS. Sampling is capped at 50 per endpoint.

Each category reports completed handler calls, start lag, service time and
age at completion in ms (p50/p95/p99/max). Age and lag start at worker launch
with the seeded backlog. For deferred checks and subsequent campaign batches
these are elapsed workload ages including intentional waits. They bound
ready-queue age from above for work made eligible after launch. Projection
covers local calendar and paused work together. Calendar and paused rows
measure their subsequent revision processing. Calls/s divides by the entire
drain including deferred checks. A campaign call processes a batch and an
action may require more than one call. A single sample cannot estimate a
population tail. The terminal checks include one paid allocation and
binding, an adopted finding, publication, campaign completion, a confirmed
rotation, all REVIEW jobs processed once and two writes on the fixture.
These bounded observations cannot establish general starvation freedom.

REVIEW setup uses mzt_stage_contact and seeds the already dispatched REVIEW
state with valid evidence. Each check runs through processRevision, fresh
search and remote reads. SQL counts include concurrent work on the same
instrumented client during REVIEW. WAL is the whole cluster insert-LSN
difference during the run. Dead tuples are a sampled PanelBinding statistics
delta and can lag or be reduced by vacuum. CPU is process microseconds, RSS
bytes and PSS KiB at the end, including Vitest and the HTTP fixture. No
production resource savings are inferred.

### Mail delivery

A nonempty turn starts at most four serial deliveries, with a 1000 ms
admission window measured from the schedule query. Check again after expiry
cleanup. Failure, shutdown, no eligible row or exhaustion ends admission.
The current delivery completes under the existing SMTP and process drain
limits. The minimum interval between busy turn starts stays 3000 ms even
with a latched notification. Empty scans still use mailSchedule alone.
Order is dueAt then id among available rows. The two-minute lease, six
attempts, 60-second retry delay, permanent rejection and expiry rules remain.
A lost SMTP acknowledgement can cause duplicate delivery.

The default ceiling per process is a burst of four and nominally 80/min.
Set the optional query parameter `vpnshopBatch=1` on the SMTP URL secret
to keep the old one-per-turn limit. Values 1 through 4 are accepted once.
Configure this before rollout for providers with tighter burst limits.
It does not enforce a shared provider quota across replicas. Verify the
provider contract, TLS and actual latency separately. A slower or rejecting
relay can still outlive token validity. Token lifetimes are unchanged.

### Shared panel backpressure

A 429 invalidates panel admission. A deadline keyed by installation is
required because a route check, metadata request or API read can receive a
429 without owning any queued job. A job retry timestamp cannot cover other
categories or survive independently of that job. The forward migration
`20261224000100_panel_cooldown` stores one timestamp per affected instance.
Run migrations and reapply grants before starting the new processes.
Rollback across the migration requires the established compatible-history
or backup recovery procedure. Older clients cannot enforce this deadline.

The worker and the two API roles can execute only a bounded monotone
function for this state. No direct table writes. PUBLIC execution is
revoked including after logical restore. Each admitted transport attempt
adds one indexed SQL lookup. A local monotonic deadline skips SQL while
blocked. No new timer, queue, background poll or lease held for the delay.
Existing PostgreSQL jobs, retries and Verify-first handle deferred work.
The adapter never retries 429 inline. A mutation may already have happened.
Probes may resume later than the deadline according to readiness scheduling.
Calendar and publications remain local.

Delay seconds have a one-second minimum. A future IMF-fixdate uses the host
UTC clock. Synchronize host time. Missing, past, malformed and unsupported
dates use 60 seconds. Saturate above 253402300799000 ms to avoid overflow
and effectively suspend the installation. Investigate upstream and involve
the database operator before clearing an erroneous long deadline. A shorter
response cannot override a longer one. In-flight requests or attempts
admitted before another process commits the deadline cannot be recalled.
PostgreSQL read failure prevents dispatch. On failed persistence the process
retains the fence and retries persistence before new traffic. A crash before
the first successful commit can lose that local knowledge.

### Release failure diagnostics

Image publication reports an allowlisted image, stage and fixed category.
Tag, push, digest extraction, pull, inspect, platform, source labels,
digest membership and local/registry config comparison remain distinct.
Do not log Docker output, credentials, environment or registry response.
Verification failure still prevents publication and there is no automatic
publish retry. These diagnostics cannot reconstruct the cause of run
50766339669. Reproduce the redaction cases locally with
`cd ops/scripts && python3 -m unittest test_v2_release.ImageDiagnostics`.

### Corrected integrated measurements

Base is `0e0ce318`, reviewed is `76e558a1`, candidate includes the durable
gate. Each row summarizes three fresh trials. The API columns give paired
p95/p99 in milliseconds. In small samples both often select the maximum.
All times below are ms unless marked otherwise. Repeated tests on a shared
host include contention from other local checks. Treat small differences
as descriptive. An earlier pilot activated discovery before seeding
bindings and counted completed discovery as completed full inventory.
It was discarded. The final fixture verifies completion of the selected
customer, the separate full inventory and absence of unfinished scans.

| Delay | Build | Drain | CPU s | RSS/PSS MiB | Customer | Admin | Paid completion | Publication |
|---|---|---|---|---|---|---|---|---|
| 10 | base | 10621 | 1.85 | 135/108 | 78/78 | 51/51 | 728 | 85 |
| 10 | candidate | 10424 | 1.68 | 135/108 | 76/76 | 48/48 | 762 | 90 |
| 10 | reviewed | 10439 | 1.8 | 134/108 | 68/68 | 45/45 | 818 | 91 |
| 100 | base | 12244 | 1.86 | 136/109 | 39/39 | 41/41 | 1344 | 86 |
| 100 | candidate | 11627 | 1.82 | 134/108 | 37/37 | 33/33 | 1379 | 98 |
| 100 | reviewed | 11639 | 1.75 | 135/109 | 36/36 | 34/34 | 1295 | 86 |
| 500 | base | 16808 | 1.92 | 141/115 | 52/52 | 35/35 | 3676 | 83 |
| 500 | candidate | 14119 | 1.68 | 190/165 | 56/56 | 53/53 | 3756 | 80 |
| 500 | reviewed | 14003 | 1.8 | 189/164 | 61/61 | 51/51 | 3773 | 87 |
| timeout | candidate | 18582 | 2.37 | 138/113 | 142/142 | 89/89 | 18340 | 133 |

Candidate by category. Lag and service are p50/p95/p99/max. Oldest is the
maximum observed completion age across three trials. Calls/s includes all
other categories and waiting time in the denominator.

| Delay | Handler | Lag | Service | Oldest | Calls/s |
|---|---|---|---|---|---|
| 10 | action | 895/10181/10181/10181 | 22/45/45/45 | 10261 | 0.192 |
| 10 | adopted-sync | 4226/4226/4226/4226 | 42/42/42/42 | 4339 | 0.096 |
| 10 | adoption | 4050/4050/4050/4050 | 114/114/114/114 | 4221 | 0.096 |
| 10 | calendar | 1266/1266/1266/1266 | 41/41/41/41 | 1401 | 0.096 |
| 10 | campaign | 1498/3011/3011/3011 | 104/126/126/126 | 3025 | 0.863 |
| 10 | discovery | 4003/4003/4003/4003 | 46/46/46/46 | 4108 | 0.096 |
| 10 | inventory | 943/943/943/943 | 37/37/37/37 | 1050 | 0.096 |
| 10 | paid | 204/204/204/204 | 566/566/566/566 | 849 | 0.096 |
| 10 | paused | 1317/1317/1317/1317 | 54/54/54/54 | 1459 | 0.096 |
| 10 | projection | 44/44/44/44 | 28/28/28/28 | 83 | 0.096 |
| 10 | publication | 73/73/73/73 | 17/17/17/17 | 100 | 0.096 |
| 10 | review | 1090/1090/1090/1090 | 109/109/109/109 | 1359 | 0.096 |
| 10 | sync | 1199/1199/1199/1199 | 51/51/51/51 | 1257 | 0.096 |
| 100 | action | 1492/11397/11397/11397 | 117/231/231/231 | 11583 | 0.172 |
| 100 | adopted-sync | 5441/5441/5441/5441 | 131/131/131/131 | 5638 | 0.086 |
| 100 | adoption | 5101/5101/5101/5101 | 284/284/284/284 | 5444 | 0.086 |
| 100 | calendar | 2856/2856/2856/2856 | 127/127/127/127 | 3058 | 0.086 |
| 100 | campaign | 2537/3490/3490/3490 | 105/130/130/130 | 3623 | 0.774 |
| 100 | discovery | 4965/4965/4965/4965 | 137/137/137/137 | 5161 | 0.086 |
| 100 | inventory | 1724/1724/1724/1724 | 123/123/123/123 | 1899 | 0.086 |
| 100 | paid | 212/212/212/212 | 1129/1129/1129/1129 | 1401 | 0.086 |
| 100 | paused | 2991/2991/2991/2991 | 146/146/146/146 | 3410 | 0.086 |
| 100 | projection | 40/40/40/40 | 30/30/30/30 | 82 | 0.086 |
| 100 | publication | 71/71/71/71 | 19/19/19/19 | 102 | 0.086 |
| 100 | review | 2157/2157/2157/2157 | 380/380/380/380 | 2623 | 0.086 |
| 100 | sync | 2070/2070/2070/2070 | 144/144/144/144 | 2919 | 0.086 |
| 500 | action | 3871/13454/13454/13454 | 516/1033/1033/1033 | 14012 | 0.142 |
| 500 | adopted-sync | 11051/11051/11051/11051 | 532/532/532/532 | 11593 | 0.071 |
| 500 | adoption | 9315/9315/9315/9315 | 1107/1107/1107/1107 | 10490 | 0.071 |
| 500 | calendar | 8226/8226/8226/8226 | 530/530/530/530 | 8860 | 0.071 |
| 500 | campaign | 5628/8205/8205/8205 | 101/118/118/118 | 8325 | 0.637 |
| 500 | discovery | 8767/8767/8767/8767 | 545/545/545/545 | 9405 | 0.071 |
| 500 | inventory | 4994/4994/4994/4994 | 522/522/522/522 | 5608 | 0.071 |
| 500 | paid | 207/207/207/207 | 3549/3549/3549/3549 | 3805 | 0.071 |
| 500 | paused | 10456/10456/10456/10456 | 546/546/546/546 | 11046 | 0.071 |
| 500 | projection | 36/36/36/36 | 26/26/26/26 | 68 | 0.071 |
| 500 | publication | 62/62/62/62 | 17/17/17/17 | 84 | 0.071 |
| 500 | review | 5742/5742/5742/5742 | 1601/1601/1601/1601 | 7448 | 0.071 |
| 500 | sync | 7556/7556/7556/7556 | 541/541/541/541 | 8216 | 0.071 |
| timeout | action | 1721/11128/11128/11128 | 31/100/100/100 | 11649 | 0.108 |
| timeout | adopted-sync | 5157/5157/5157/5157 | 54/54/54/54 | 5681 | 0.054 |
| timeout | adoption | 4934/4934/4934/4934 | 151/151/151/151 | 5565 | 0.054 |
| timeout | calendar | 2732/2732/2732/2732 | 62/62/62/62 | 2870 | 0.054 |
| timeout | campaign | 2437/4019/4019/4019 | 130/378/378/378 | 4242 | 0.484 |
| timeout | discovery | 4878/4878/4878/4878 | 55/55/55/55 | 5452 | 0.054 |
| timeout | inventory | 1828/1828/1828/1828 | 54/54/54/54 | 1986 | 0.054 |
| timeout | paid | 428/17678/17678/17678 | 663/1072/1072/1072 | 21036 | 0.108 |
| timeout | paused | 2901/2901/2901/2901 | 87/87/87/87 | 3136 | 0.054 |
| timeout | projection | 74/74/74/74 | 37/37/37/37 | 126 | 0.054 |
| timeout | publication | 108/108/108/108 | 25/25/25/25 | 149 | 0.054 |
| timeout | review | 2119/2119/2119/2119 | 141/141/141/141 | 2663 | 0.054 |
| timeout | sync | 2013/2013/2013/2013 | 55/55/55/55 | 2725 | 0.054 |

### Stable contact REVIEW at 10 ms

WAL and dead tuples cover the whole workload. UPDATE counts cover just the
transition field in the REVIEW handler. The REVIEW column measures start
lag. Projection is completion of local work. Follow-up revisions may wait
behind older scheduled checks even when projection finished early.

| N | Build | Drain | REVIEW p50/p95/p99/max | HTTP / SQL / UPDATE | WAL KiB / dead delta | CPU s | RSS/PSS MiB | Projection / paid / adoption | Customer / admin p99 |
|---|---|---|---|---|---|---|---|---|---|
| 1 | base | 10621 | 796/796/796/796 | 3/102/1 | 252/10 | 1.85 | 135/108 | 66/728/4331 | 78/51 |
| 1 | candidate | 10424 | 1090/1090/1090/1090 | 3/105/0 | 251/9 | 1.68 | 135/108 | 73/762/4164 | 76/48 |
| 1 | reviewed | 10439 | 1164/1164/1164/1164 | 3/152/0 | 501/9 | 1.8 | 134/108 | 71/818/4232 | 68/45 |
| 10 | candidate | 10826 | 2803/3711/3711/3711 | 30/1108/0 | 289/16 | 2.43 | 192/161 | 107/1067/4542 | 101/107 |
| 10 | reviewed | 10533 | 2632/3647/3647/3647 | 30/1111/0 | 287/16 | 2.51 | 135/103 | 111/967/4418 | 63/100 |
| 100 | candidate | 15942 | 9014/14918/15373/15505 | 300/10967/0 | 893/13 | 8.26 | 278/246 | 91/961/4699 | 104/83 |
| 100 | reviewed | 16641 | 9177/15657/16165/16314 | 300/10597/0 | 884/14 | 8.26 | 278/246 | 90/943/4450 | 68/106 |
| 1000 | candidate | 150197 | 78455/143091/148404/149711 | 3000/108009/0 | 5354/-1856 | 69.63 | 419/388 | 89/1069/4797 | 120/110 |
| 1000 | reviewed | 135377 | 66642/127413/133312/134881 | 3000/104914/0 | 5368/-1892 | 62.46 | 423/393 | 101/1125/4803 | 100/150 |

All 48 corrected integrated trials passed, including the single delayed
request in each of three timeout trials. The two fixture writes were one
paid creation and one rotation, with at most one outstanding write. The
timeout profile counts the failed and subsequent paid handler attempts
separately. Paid completion uses the end of the last attempt. No parallel
dispatch was introduced. These are synthetic business events only.

At 1000 REVIEWs the median mixed drain increased 10.9% and Node CPU 11.5%
against the reviewed build. Median REVIEW throughput over the whole run
fell from 7.387 to 6.658/s. Service p50/p95/p99/max changed from
111/162/203/367 to 123/202/309/502 ms. The extra 3000 durable checks are
required to observe throttles published by other processes. Instrumented
SQL grew by 3095 calls in these windows. The experiment cannot attribute
the entire increase to SQL. Co-running migration and integration checks,
GC and instrumentation also affect tails. The 10-review candidate RSS and
some API p99s were higher. This does not establish memory equivalence.
Do not cache identity evidence or bypass deadline checks to improve these
numbers. Requalify the large-queue tail with isolated CPU limits in RM-05.

Worst observed candidate completion ages at 1000 were 102 ms for local
projection, 128 ms for publication, 1126 ms for paid issuance, 3336 ms for
the last campaign batch, 4677 ms for Discovery, 4820 ms for Adoption,
10605 ms for Access and 69543 ms for the 21-page Inventory. The last
REVIEW finished at 155982 ms. A drift revision finished as late as 136932 ms
and the follow-up calendar and paused revisions at 156060 and 156208 ms.
The random IDs influence tie ordering. Local progress does not imply a
short remote convergence bound. All jobs in the finite fixture progressed.
Negative dead-tuple deltas include vacuum of setup rows.

### Delivery measurements and SQL controls

| Ready messages | First / p95 / last delivery, s | Prior one-at-a-time lower bound for last start, s |
|---|---|---|
| 20 | 0.134 / 12.141 / 12.145 | 57 |
| 100 | 0.004 / 69.087 / 72.086 | 297 |
| 500 | 0.005 / 354.350 / 372.376 | 1497 |
| 1000 | 0.120 / 711.718 / 747.761 | 2997 |

These are single paced observations with the real outbox and mailTurn,
a loopback sink and a driver enforcing the three-second floor. The first
1000-message driver completed its send assertions and WAL control but
the enclosing shell reported a parse error after an in-place script edit.
Use a fixed checkout throughout each trial. At the measured last delivery
20.8% of a one-hour reset lifetime and 0.87% of a 24-hour verification
lifetime had elapsed, assuming immediate enqueue and a healthy relay.
Deadline slack is conditional on backlog and provider behaviour.

The RM-01 hot full run at 50k gave 0.067 ms paused and 0.068 ms boundary
median SQL execution across five plans each (0.135 ms sum of medians,
budget 5 ms) and 0.121 ms claim (budget 3 ms). Four 250k operational view
plans measured 0.945, 0.985, 0.874 and 0.722 ms (median 0.910, budget 3 ms).
These are SQL execution measurements, excluding client and pool latency.

### Paired live control and local validation

The separate CJS harness uses its instrumented client for the same SQL
function. The mixed ESM fixture also exercises the production store loader.
Three rounds rotated the three build orders. All 110 drift jobs completed
and 12 injected publications finished per run. Median values follow.

| Build | Drain ms | Dispatch p99 ms | Publication p99 ms | SQL | Wakes | CPU s | RSS/PSS MiB |
|---|---|---|---|---|---|---|---|
| base | 15640 | 15358 | 14115 | 4970 | 123 | 3.22 | 172/171 |
| reviewed | 15718 | 15391 | 688 | 4966 | 13 | 3.23 | 164/164 |
| candidate | 15718 | 15421 | 649 | 5074 | 13 | 3.30 | 163/162 |

Median sampled lock waits and throttling were zero. The CJS harness initially
failed to load the ESM store dynamically. Only complete trials using the
instrumented connection count here.

Local regression runs covered 574 PostgreSQL tests in 28 files including
restricted roles, payment recovery after a throttled create, local work
during cooldown, contact evidence expiry and epoch changes, mail failure
and restart boundaries. The disposable worker-role fixture now removes
payments and orders before deleting synthetic users. Logical restore
reapplies the function ACL. Unit, contract, release diagnostics, preflight,
type, lint and build checks ran separately. Entry gzip bytes were
135584 JS / 19154 CSS for web and 140012 JS / 25673 CSS for admin. All 31
protected originals were verified. Keep live provider acceptance, clock
synchronization and the six-hour resource matrix outside this lab.
