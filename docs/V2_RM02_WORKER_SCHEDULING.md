# RM-02 · Worker scheduling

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
