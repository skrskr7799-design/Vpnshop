# RTE-05 ADR — wake-up and scheduling

Status: proposed for owner approval. This experiment changes no application
protocol, production service, queue schema, authorization or launch admission.

## Existing system and boundary

PostgreSQL remains authoritative for financial movements, orders, subscriptions,
durable jobs, idempotency, transactions, retries, leases and fencing. The
existing Worker repeatedly invokes independent operations, some transactional
and some scheduled. A wake-up is an optimization of an existing query. It
carries no authorization or completion evidence. RTE-04 identified both
cheap empty scans and expensive loaded batches. This experiment isolates
the scheduling variable, with the same claim and synthetic completion
statement in all four arms. Production handlers continue to own their
existing transaction boundaries.

## Comparison

| Architecture | Wake-up | Planned work | Lost wake or restart | Additional operational cost |
| --- | --- | --- | --- | --- |
| Fixed polling | Scan at the existing 3 s interval | Discovered on scan | Next scan checks durable rows | No new resources. Idle SQL continues and a capped batch adds backlog latency |
| Adaptive polling | Back off from 50 ms to 3 s and rescan promptly after productive claims | Discovered on scan in this arm | Scans check durable rows | No new connections. Lower hot-queue latency, idle latency still depends on pause |
| PostgreSQL LISTEN/NOTIFY | Transactional constant payload, dedicated reconnecting listener | Query closest due time and schedule a monotonic timer | Scan on initial subscription and reconnect and retain bounded fallback | One extra PostgreSQL connection per independent consumer. Signal requires same database |
| PostgreSQL + Redis Pub/Sub | Publish constant hint after PostgreSQL commit | Same deadline query and timer as PostgreSQL | Reconnect subscription and scan. Commit/publish gap tolerated by fallback | Broker, listener, publisher and failure domain. No durable state in Redis |

The prototype clears its coalescing event before scanning. A signal arriving
during or after the scan sets it again. It subscribes before the initial
catch-up scan and requests another scan on reconnect. The timeout is the
earlier of the closest due time and the fallback. A short floor on overdue
skipped rows prevents busy loops when a peer holds the row lock. Claims and
completion evidence remain a single database transaction. The experiment
does not model the existing application's external side effects, lease
renewal or fencing, which must be preserved during implementation.

### Measured outcomes

The primary run used a private cgroup with 2 CPUs and 4 GiB on GitHub Actions.
Values below describe the whole experimental topology. CPU is the mean share
of one core during the workload window. PSS is proportional memory charged
to processes. Cgroup memory includes shared pages and cache. Latencies include
draining after the window. The scheduled commit-to-start column includes the
time until the requested due date, so deadline lag is the timing comparison
for that scenario. There were no CFS throttling intervals in these samples.

| Scenario | Arm | Jobs | Commit → start p95 / p99, ms | Due → start p95 / p99, ms | PostgreSQL statements/s | CPU % | PSS MiB | cgroup MiB |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Idle | Fixed | 0 | — | — | 0.67 | 0.66 | 70.35 | 91.54 |
| Idle | Adaptive | 0 | — | — | 1.11 | 0.71 | 69.7 | 90.46 |
| Idle | PG notify | 0 | — | — | 1.67 | 1.13 | 72.73 | 94.05 |
| Idle | PG + Redis | 0 | — | — | 1.56 | 0.96 | 76.99 | 94.0 |
| Rare | Fixed | 14 | 2003.89/2004.29 | 2004.38/2004.81 | 1.54 | 0.76 | 71.99 | 92.83 |
| Rare | Adaptive | 14 | 917.91/920.42 | 918.06/920.58 | 3.33 | 0.92 | 72.05 | 93.26 |
| Rare | PG notify | 14 | 1.11/1.14 | 1.46/1.52 | 4.33 | 1.23 | 74.01 | 94.7 |
| Rare | PG + Redis | 14 | 1.25/1.29 | 1.66/1.70 | 3.92 | 1.12 | 78.84 | 96.69 |
| Busy | Fixed | 1800 | 18630.56/19030.71 | 18630.70/19031.13 | 14.3 | 1.39 | 71.66 | 92.74 |
| Busy | Adaptive | 1800 | 195.27/200.20 | 195.41/200.36 | 24.35 | 2.31 | 72.42 | 93.43 |
| Busy | PG notify | 1800 | 1.12/1.30 | 1.44/1.77 | 42.8 | 2.62 | 74.33 | 95.47 |
| Busy | PG + Redis | 1800 | 1.14/1.33 | 1.53/2.36 | 36.1 | 2.63 | 78.9 | 96.34 |
| Scheduled | Fixed | 50 | 8009.32/8009.33 | 2756.60/2899.13 | 0.92 | 0.73 | 70.91 | 91.43 |
| Scheduled | Adaptive | 50 | 6522.18/6674.07 | 180.18/194.92 | 7.25 | 1.29 | 71.98 | 93.2 |
| Scheduled | PG notify | 50 | 6410.77/6671.25 | 2.24/2.67 | 11.83 | 1.58 | 74.64 | 96.08 |
| Scheduled | PG + Redis | 50 | 6411.29/6671.26 | 1.90/2.26 | 11.08 | 1.41 | 78.71 | 96.35 |
| Backlog | Fixed | 500 | 9009.18/9009.32 | 9009.41/9009.52 | 0.83 | 0.75 | 71.72 | 92.62 |
| Backlog | Adaptive | 500 | 104.90/104.96 | 105.09/105.11 | 1.67 | 0.8 | 71.88 | 92.66 |
| Backlog | PG notify | 500 | 3.77/3.85 | 4.10/4.16 | 2.5 | 1.16 | 74.78 | 96.32 |
| Backlog | PG + Redis | 500 | 3.88/3.97 | 4.18/4.21 | 2.25 | 1.05 | 78.29 | 95.27 |

The fixed arm's lower busy-window SQL and CPU accompanied incomplete work
during that window. Its p99 includes queue drain. Compare throughput and
drain together with instantaneous resource use. Redis omits the PostgreSQL
notify statement, while its broker operations remain in the whole-cgroup
CPU and memory totals. Raw per-run breakdown and drain totals are available.

[Measurement run](https://github.com/skrskr7799-design/Vpnshop/actions/runs/48920156975)
· [Verified report and raw data](https://github.com/skrskr7799-design/Vpnshop/actions/runs/48921703354/artifacts/16594435671)

### Proposed decision

Prefer PostgreSQL LISTEN/NOTIFY as a wake hint and a PostgreSQL deadline query
for latency-sensitive durable work. Keep bounded polling as the fallback.
Retain simple adaptive polling where sub-second wake-up or scheduling
precision has no demonstrated value. Keep the separate existing service
boundaries.

LISTEN/NOTIFY reduced rare and busy p99 to about 1 ms and scheduled lag p99
to 2.67 ms in this fixture. Redis was in the same latency range. It added
4.26 MiB of idle PSS relative to PostgreSQL LISTEN/NOTIFY and an independent
daemon to operate. Busy cgroup CPU was nearly identical at 2.62% and 2.63%.
PostgreSQL's wake hint can be committed in the same transaction as the
durable job. Redis's post-commit publish cannot provide that property.

The PostgreSQL candidate raised idle SQL from 0.67 to 1.67 statements/s and
idle CPU from 0.66% to 1.13% relative to fixed polling. This experiment
supports it for responsiveness and deadline precision. Any claim of lower
production background CPU requires optimization and measurement on the real
queues. Combine or avoid redundant deadline scans where the queue design
allows, and choose fallback budgets from approved latency guarantees. Do not
change timing, grants, or deployment topology on the strength of the
microbenchmark alone.

### Redis alternatives

Pub/Sub has small protocol overhead per signal and no persistence. It loses
messages on disconnect. Streams and consumer groups add acknowledgements,
pending entries, redelivery, trimming and potentially persistent broker
storage. Stable idempotency and reclaim rules are still required. Publishing
to a durable stream outside the job transaction leaves a dual-write gap. Any
design that requires reliable publication must write a transactional outbox
with the PostgreSQL job and relay it. A PostgreSQL fallback is required while
Redis is unavailable. Redis blocking-list primitives also do not make a
PostgreSQL commit and a broker enqueue atomic. Restoring PostgreSQL must
never depend on a matching Redis restore or a volatile hint arriving.

Redis may be worth measuring independently for multi-instance WebSocket
fan-out, Notifications, a future Telegram bot, distributed rate limiting
and disposable caches. Each use has different guarantees. For example,
WebSocket fan-out can reconnect with a durable catch-up cursor, while a rate
limiter needs an explicit failure policy and financial correctness must
never depend on cache contents. These future uses do not justify a runtime
dependency for wake-up alone. Research Redis runs over a Unix socket with
TCP and persistence disabled. This does not assess the cost of a hardened,
replicated production Redis service or its network boundaries.

## Implementation boundary and health contract for owner review

Keep scheduler functions inside the isolated Worker, Billing and Notifications
processes. Compose a wake source, deadline oracle and bounded database claim.
Handlers retain independent permissions, retries and shutdown logic. Do not
replace business job leases or fence tokens with listener state. Idle scans
can use a lightweight capability check and a queue-specific bounded fallback.
Scheduled publications, outbox, panel polling and financial reconciliation
keep distinct deadlines. The fallback must match the approved latency budget
per queue rather than a single global timer.

Readiness should represent operation with a valid database connection, a
recent successful database check and no overdue in-flight operation. A healthy
consumer can remain ready while waiting. A disconnected optional broker can
leave readiness healthy while database fallback is working. Broken database
access and an overdue in-flight operation must surface distinctly. Liveness
measures process or event-loop responsiveness separately. Graceful shutdown
first stops claims, then permits bounded completion and uses the current
lease/fencing behavior if an operation does not finish. The experiment uses
an 8 s freshness bound and 2 s simulated hung-operation bound to demonstrate
the distinction. These are fixture values, not new production deadlines.

## Reproduction and scope

From this branch, build and run on a disposable Linux Docker host:

```sh
docker build -t rte05-local ops/research/scheduling
mkdir -p "$PWD/rte05-results"
sudo chown 999:999 "$PWD/rte05-results"
docker run --rm --network none --cgroupns private --cpus 2 --memory 4g --shm-size 128m \
  -e RTE05_ISOLATED_CGROUP=1 -v "$PWD/rte05-results:/results" rte05-local \
  /results --pg-bin /usr/lib/postgresql/17/bin
python3 ops/research/scheduling/summary.py "$PWD/rte05-results"
```

The PostgreSQL cluster exists under a fresh private temporary directory. PostgreSQL
and Redis listen only on Unix sockets. Benchmark clients run in the same cgroup
and use two independent consumers in each arm. A warmed database is truncated
between arms. Scenarios are shuffled deterministically in each of two repeats.
The 18 s idle phase has no jobs. Rare uses seven arrivals over 24 s. Busy
commits 45 batches of 20 during a 10 s window. Scheduled inserts 25 future
dates at one commit and observes a 12 s window. Backlog commits 250 ready jobs
near the start of an 18 s window. Busy and backlog metrics include jobs that
drain after the arrival window for latency. The CPU-window results and the
CPU-through-drain results are kept separately.

Latency uses PostgreSQL's actual commit timestamp for the producer transaction
and PostgreSQL's timestamp inside the claim. Deadline lag is relative to due
time. SQL counts are client-issued statements and cover publication, claim,
deadline and transaction boundaries. The measurement-only queries are outside
those counts. Cgroup CPU time covers PostgreSQL, broker, consumers, producer
and the sampler. PSS is the sum of per-process proportional memory. CPU
breakdown sampled from process ticks can miss short-lived processes. Cgroup
memory includes cache and is not interchangeable with PSS. Connection counts
in the raw data are observations at the end of the workload window. The
benchmark models no real provider, no network round-trip latency, replication,
TLS, application business queries or sustained production volume. Rare-event
tail quantiles have limited sample counts.

Run with an empty results folder. Each phase writes exact job timestamps,
SQL and signal counters, observed connections, cgroup readings and the process
resource series. The separate fault run checks concurrency, repeated and
absent signals, a forced scan-to-wait interleaving, PostgreSQL restart,
Redis outage and restart, idle readiness, an injected stuck operation and
graceful shutdown followed by catch-up. Test-only code remains under
`ops/research/scheduling`.
