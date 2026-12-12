# RTE-07 · Monitoring efficiency

## Scope and safety

The production diff is confined to the aggregate monitoring view and Worker heartbeat write.
No change to the probe, scheduler, scraping or evaluation cadence (30 s), alert
expressions or durations, retention, grants, networks or persisted schema.
The normal migrator applies the replacement view from db/grants.sql.
Its security barrier, column names, types and order are compatible in both directions.
The previous Worker and view can run with either version. No data rewrite or
additional backup or rollback procedure is needed.

* Count outstanding jobs and find the earliest eligible attempt in the same
  aggregate over current revisions. Future attempts and NEEDS_REVIEW count
  towards depth only. The age of an empty ready queue remains zero.
* Worker samples UTC database time once inside the upsert, with millisecond
  precision. Every 15 s and on shutdown the worker retains its timestamp
  guard and changes readyChangedAt only on transitions or missing initial
  evidence. An older write rejected by the guard skips cleanup. The 24-hour
  prune remains separate so its failure cannot roll back the heartbeat.
  A normal write uses two statements instead of three, saving 240 database
  round trips per continuously running Worker-hour. The cleanup index stays
  in place and stale rows are still checked every successful write.

## PostgreSQL

[Paired samples](evidence/rte07/paired.csv) are local PostgreSQL 17.12
measurements with synthetic records and warm buffers. Baseline is f333790,
candidate is c4bb88d. Use a fresh disposable database with repository
migrations and roles. Prepend `CREATE TEMP TABLE rte07_disposable(id int);`
to [fixture.sql](../ops/research/monitoring/fixture.sql) in the same psql
session. Never seed a working installation. There are 25k subscriptions, 50k
jobs, 100k panel observations, 25k payments, 24,750 captures, 24,500 allocations.
All providers are fixtures. Run ANALYZE, keep one autocommit mzt_monitor
connection, alternate candidate and original CREATE OR REPLACE VIEW as owner
three times in that order. After each replacement warm with one SELECT, then
repeat ten times, timing the fetch of `SELECT * FROM mzt_operational_metrics`
with a monotonic clock and separately collecting EXPLAIN (ANALYZE, BUFFERS,
FORMAT JSON) of the same query. Each subplan column records Actual Total
Time. Candidate queue_depth_ms includes the oldest-ready calculation.
Instrumentation adds overhead. Medians of separate columns need not sum.

| Local medians | Baseline | Candidate |
|---|---:|---:|
| Client wall ms | 48.22 | 36.37 |
| Instrumented execution ms | 63.12 | 47.88 |
| Shared hits | 16565 | 4332 |
| Shared reads | 0 | 0 |
| Queue depth ms | 15.72 | 16.68 combined |
| Separate oldest ready ms | 16.56 | — |
| Lease / heartbeat read ms | 0.010 / 0.005 | 0.010 / 0.005 |
| Payment backlog ms | 4.80 | 4.75 |
| Capture allocation check ms | 10.86 | 10.90 |
| Panel drift ms | 1.71 | 1.75 |
| Latest panel observation ms | 13.08 | 13.43 |

Both revisions reported (depth, payment backlog, unallocated, drift) =
(5000, 500, 250, 50). Additional local comparisons covered an empty
queue, stale revision, review only, future retry and each of the three
due states. The monitor login could not read WorkerHeartbeat, User,
Payment, PanelObservation or FulfillmentJob directly. Checking the latest
observation still scans history. An observedAt index would add writes,
WAL, migration work and storage. Reassess with production-scale history
and cold buffers before proposing that migration. No caching of financial
or availability state.

[Heartbeat samples](evidence/rte07/heartbeat.csv) are the actual Prisma
handler in background-cost.int.test.ts, one local run per revision, 12
empty cleanups and one with eight expired rows each. Median idle wall time
was 1.187 vs 1.150 ms. These small noisy samples verify statement counts.
They cannot establish a host CPU reduction.

## Reproduction and measurement boundaries

The [measurement workflow](../.github/workflows/runtime-monitoring.yml)
builds each revision from a detached worktree and runs the existing disposable
Single smoke with Micro limits. It starts the stopped Worker and Public API,
warms for 65 s and samples 900 s twice per revision. All four monitoring
processes run throughout. No external providers. The default smoke includes
Billing and Notifications. The loaded SQL exercise is separate, after stopping
job consumers, to prevent work claims from changing the fixture.

* cgroups.jsonl records monotonic and epoch timestamps, cumulative CPU in µs
  every 100 ms, memory and I/O every second. components.json contains mean,
  p95, p99 and maximum CPU (% of one core), median total/anonymous/file MiB
  and read bytes, write bytes, throttled µs. Anonymous memory is a cgroup
  measure, not exact RSS. Stack minus monitor retains database and target
  costs. This is simultaneous accounting without switching off alerting.
* prom.json retains target times, up, sample counts, series cardinality,
  last group evaluation times, rule health and isolated filesystem samples.
  scrapes.json records target, timestamp, duration ms and per-service CPU ms
  in overlapping sample windows. scrapes-summary.json gives counts, duration
  and target CPU distributions, maximum samples, and stack and monitoring
  CPU during overlapping versus other windows. Window costs include
  concurrent work and may overlap. Do not add them or infer causality.
  Very small distribution tails have limited resolution.
* filesystem.json uses separate Node execution in the exporter container
  after sampling. Each row contains wall and process CPU ms distributions
  for 100 repetitions after one warmup. Proof reads include missing-file
  handling. Certificate reads and reads with parsing use both real smoke
  mounts. alerts.json contains aggregate counters from the local receiver.
* plans.jsons contains concatenated PostgreSQL JSON plans, 20 per operation,
  via SET LOCAL ROLE mzt_monitor and mzt_worker. plans.py exercises the
  checked-out upsert with fixture literals and isolates the clock and prune
  SQL. The clock timing is diagnostic only on candidate. The prune uses a
  cutoff derived from the returned database timestamp, without Prisma overhead. All writes for those
  plans roll back. The fixture loads only inside the disposable smoke project.
  Full plans and cgroups are retained in Actions artifacts.

## Review items

Existing SQL behavior confirmed on both revisions in an empty database:
PostgreSQL ignores NULL in GREATEST(0, NULL), so missing ready heartbeat,
panel history or last WAL archive can appear as zero age. The outer
COALESCE never supplies the intended negative sentinel in that case.
The negative-age alert branches can miss absent evidence. Review explicit
NULL handling separately, including startup, stopped Worker, panel enablement
and first archive. Changing that behavior would change actual alert firing.

For RTE-08 retain the accepted 11.45 MiB RTE-06 memory tradeoff and require
dense schedules, backlog CPU, maxima, API latency during accelerated drain and
PostgreSQL recovery including the ambiguous failures. No scheduler retuning
or RTE-08 run is part of this stage.

## Single measurements and decisions

[First run with raw artifacts](https://github.com/skrskr7799-design/Vpnshop/actions/runs/48941750860)
and [retained numerical summaries](evidence/rte07/runs.jsonl). The two
columns in each cell show repeat 1 / repeat 2. CPU is percent of one core.
Memory is median cgroup MiB. The two variants ran on independent hosted
runners. All four runs saw 30 successful HTTP scrapes per target and 22
healthy rules. The initial run checked HTTP up only. The revised experiment
also requires postgres_up and queue depth at every exporter timestamp.

| Process | Mean CPU baseline | Mean CPU candidate | Memory baseline | Memory candidate |
|---|---:|---:|---:|---:|
| Prometheus | .2010 / .2089 | .1889 / .2095 | 29.59 / 29.56 | 29.60 / 29.46 |
| Exporter | .0143 / .0131 | .0124 / .0135 | 33.35 / 33.15 | 33.11 / 32.68 |
| Alertmanager | .0087 / .0083 | .0079 / .0078 | 11.71 / 11.92 | 11.91 / 11.64 |
| Receiver | .0047 / .0048 | .0043 / .0045 | 16.79 / 16.67 | 16.70 / 16.73 |

Direct monitoring CPU averaged .2287 / .2351 vs .2135 / .2353.
The 100 ms p99 was 1.12 / 1.11 vs .96 / 1.22, with maxima
8.31 / 6.87 vs 6.34 / 8.37. Candidate monitoring averaged
1.42 / 1.20 in scrape windows and .20 / .22 elsewhere. All four highest
stack peaks occurred outside recorded scrape windows. The stack maximum
reached 140.71 on candidate repeat 2, with 140.44 for the non-monitoring
containers alone at their maximum. Scrapes contribute short bursts.
There is no reliable aggregate CPU or memory win across hosts.

| Target | Mean scrape baseline ms | Mean scrape candidate ms | Candidate p95 ms | Candidate target CPU ms in overlapping windows, mean |
|---|---:|---:|---:|---:|
| public-api | .894 / .959 | .942 / .813 | 1.142 / .938 | 1.428 / 1.684 |
| admin-api | .951 / .978 | 1.007 / .864 | 1.268 / .979 | .826 / 2.064 |
| postgres-operations | 3.778 / 3.416 | 3.233 / 3.660 | 11.179 / 15.254 | 2.402 / 2.690 |

Prometheus recorded 176–190 head series and at most 13, 59 and 21
samples per scrape respectively. Its cgroup wrote 569344–1114112 bytes
in 15 minutes. Last evaluation of the three groups took about 2–3 ms
combined. The short window does not measure long-term compaction or full
retention. Receiver counters ended at three firing events and one resolved
per run. No alert storm was simulated.

Loaded view medians in the same runs were 71.81 / 58.12 vs 40.34 / 54.78 ms
and 16566 vs 4333 shared hits. Discard the **isolated heartbeat upsert**
comparison from this first workflow. Its baseline literal was constant,
permitting repeated indexed values. The revised harness uses a fresh
millisecond database timestamp and separates attempts outside EXPLAIN.
In the corrected local role test the median hits matched at 15.5.
Server execution medians in ms for clock, baseline upsert, candidate
combined upsert, empty cleanup and eight-row cleanup were respectively
.003, .0295, .035, .008–.009 and .015–.017. The benefit is the saved
round trip. SQL engine time per heartbeat is tiny.

Candidate repeated file operations averaged .022 / .084 ms for statfs,
.159 / .878 ms for three proof reads and .124 / .938 ms for reading
and parsing both certificates. Scheduling and I/O outliers sometimes made
the read-only test slower than read plus parse. There is no defensible
parse-only saving here. Keep fresh reads without a certificate cache.

### Go alternatives

Exporter and receiver together accounted for about 49–50 MiB and
.017–.018% CPU on candidate. That memory is an upper bound on savings
even if replacements were free. Changing language would not remove the
dominant Prometheus CPU cost or SQL scans. A separate Go exporter would
need a maintained PostgreSQL driver, role and connection handling, metric
parity, TLS and proof failure tests, and another build/security lifecycle.
A standard-library Go receiver could avoid Node initialization, but would
still require equivalent bounded input, firing/resolved semantics, isolated
routing and release tests. No replacement was benchmarked. If a strict
memory budget emerges, benchmark the smaller receiver independently under
both idle and alert bursts before reconsidering. Retain both existing
processes and their isolation.
