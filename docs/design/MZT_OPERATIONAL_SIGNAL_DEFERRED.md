# MZT Operational Signal — deferred initiative

Status: **DEFERRED / P2 / SPECIFIED**, owner decision: defer until a concrete operational need arises. Not approved for implementation in v2.1.3. No runtime, dependencies, database migrations or probe traffic authorized. MZT Data Signature (analytics) is also deferred.

## Current source baseline
- `apps/api/src/modules/admin/routes/dashboard.routes.ts`: /operations/status and /dashboard use panel.getMetadata(), cached per API process for 30 s, in-flight deduplication, 5 s race timeout. Panel returns version, freshness and reason; no latency history. Timeout race alone does not guarantee cancellation of underlying request.
- WorkerHeartbeat DB observations: latest ready heartbeat within 60 s, otherwise stale/unavailable with reason. Not network RTT.
- `apps/api/src/modules/health/health.routes.ts`: /ready checks migration floor and drain; database readiness is not query latency.
- Existing admin Services screen polls /operations/status every 30 s; uses ops:read and distinct configuration/observation registries. Redis/API latency histories are not currently exposed by this route.
- Preserve Remnawave source-of-truth boundaries: panel metadata reachability does not prove individual VPN node or subscriber tunnel health.

## Future scope and data contract (proposed, not final)
| Source | Observation | Meaning / limitations |
|---|---|---|
| Remnawave | duration of authenticated read-only metadata request, success/failure, version | API from VPNShop, not VPN tunnel latency |
| PostgreSQL | elapsed duration of bounded lightweight query such as SELECT 1; readiness separately | Includes application connection/pool wait; not pure network RTT |
| Redis | bounded PING on existing configured client, if Redis is a real dependency | Includes client overhead; disabled/absent distinguished |
| Worker | heartbeat age, readiness, oldest eligible job age/queue count | No fabricated ms ping |
| VPNShop API | bounded aggregate request duration histogram, count and error rate | Distinguish traffic-derived statistics from synthetic probes; insufficient samples explicitly shown |

Collector: one logical sampler with configurable interval initially 30 s, single-flight per target, hard deadlines and cancellation where supported, bounded concurrency, backoff/jitter, lifecycle shutdown. In multi-replica deployment use an elected sampler or lease; do not multiply probes by admin tabs or replicas. Evaluate existing workers and storage before choosing implementation. No probe triggered by UI render. Avoid new dependency unless justified. Never mutate provider state, send customer traffic, send test payments or send emails to test health.

Snapshot contains source identity, timestamp of attempt, timestamp of last success, freshness, last result, optional durationMs, reason code; history is a bounded sequence of timestamped actual samples. Starting proposal: 30 minutes, ~60 slots per probe, 30 s interval; explicit gaps for missing observations, null duration for failures, disabled distinct from unavailable. An in-memory buffer is sufficient only if one collector and restart loss are acceptable; otherwise design bounded shared storage with TTL. Do not rely on unavailable PostgreSQL as sole source for showing its own failure. Decide storage and API failure behavior at implementation time. Avoid retaining user IDs, IPs, URLs, request bodies, secrets, payment metadata or VPN traffic. Permission ops:read; no public exposure. Public health endpoints stay minimal.

UI: shared static SVG Operational Signal component, current status + metric and units + observation age + short sparkline of measured samples, no fabricated bars, fixed time window, per-metric scales, missing/stale/disabled states, last known success labelled with age. Distinguish status tones from numeric performance thresholds; configure thresholds per metric only after real baseline. Mineral Royal #91C7C1 waiting; violet working; approved green/yellow/red/gray unchanged. Provide accessible text and reduced-motion behavior. Do not display global “4/4 healthy” when sources are unknown or disabled.

## Proposed execution sequence
1. OS-01: confirm operator need, deployment topology, source inventory, current health budgets, threat model, sampler ownership and retention decision.
2. OS-02: bounded probes, deterministic clocks, timeout cancellation, failure isolation, shared snapshot/history contract and access control.
3. OS-03: optional API aggregate metrics and queue delay semantics, evaluate cost and privacy.
4. OS-04: shared UI, responsive and accessibility review, semantic SVG, explicit empty history, stale/disabled and partial availability.
5. OS-05: test concurrent admin tabs/replicas, slow/unreachable dependency, restart and recovery, lease expiry, no live writes, TTL bound, representative load and real staging measurements; document rollback/disable switch and monitor actual overhead.

Acceptance: accurate measured units and timestamps; no synthesized history, no extra requests per viewer, no sensitive data, bounded CPU/network/storage overhead demonstrated; backend dependency failures do not claim success; existing operational views preserved behind feature gate until accepted. Physical mobile review and owner approval before release. No schedule commitment. Revisit after stable shop operation or concrete debugging need.
