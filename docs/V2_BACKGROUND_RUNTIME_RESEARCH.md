# Background Runtime Research (RTE-04)

Use the Toolchain CI workflow on the runtime-efficiency branch. Its
PostgreSQL integration step applies the project migrations and runs
`apps/api/src/test/background-cost.int.test.ts` against the guarded disposable
test database. The separately downloadable JSONL contains one row per call.
The summary is reproducible with
`python3 ops/scripts/background_cost_summary.py background-cost.jsonl`.

Each idle operation is sampled 12 times after a readiness warm-up. The
loaded fixture measures eight subscription boundaries, eight offer
publications, four batches of 25 notices from a campaign of 201 recipients,
heartbeat cleanup of eight stale rows, independent job claim, renewal and
processing for a leased revision, test-only legacy fulfillment, discovery
with a verified identity, inventory and adoption review with a mock panel,
eight durable inbox events, and eight due lookups with an unavailable mock
provider. These fixtures do not send network traffic to providers.

CPU is the current Node process user plus system time, including the embedded
Prisma engine. Query events count Prisma operations observed during that
sample, including transaction boundaries when Prisma emits them.
Prisma duration sums the client's per-event milliseconds and includes driver
overhead. It is not a measurement of server CPU or query plans. Seed work
is outside the measurement. The acceptance measurements of the MZT Probe
come from RTE-02 and should be kept separate from the cost of the readiness
SQL handled by the long-lived process.

## Scheduling and interpretation

* Default Worker repeats schema readiness, due assignments, offer publication
  and audience delivery every three seconds plus execution duration. HTTP
  readiness is an independent source of database checks. Heartbeat every
  15 seconds reads database time, upserts and prunes. Lease renewals occur
  only while a leased unit of work is running.
* Revision, panel access, inventory and adoption operate only on the
  explicitly configured staging path. Discovery has its own cadence and
  age check. Test-only legacy fulfillment is reported separately.
* Production's retained Billing container performs a schema check every
  three seconds and another for a successful readiness request. Its
  periodic business callback is empty because there is no admitted
  payment provider. A ready five-second probe plus the three-second loop
  can therefore account for roughly 1,920 schema checks per hour before
  other diagnostics. A dormant container runs neither source.
* Billing mock measurements profile durable inbox separately from due
  lookup reservation, provider failure and case recording. Retry times
  remain in PostgreSQL. The measured due lookup pass is not a production
  timer running today.

Loaded measurements are bounded batches, with one sample for most loaded
scenarios. They identify which operations create SQL work and show the
relative costs in this fixture. They do not determine VPS steady-state CPU,
connection counts at peak, server I/O, real panel latency, production
payment reconciliation windows or SLA. Sustained tests with cgroups, real
production roles, SQL plans and representative backlog distributions
belong to the integrated and monitoring passes. Keep these findings
separate from the RTE-05 choice of wake-up transport.
