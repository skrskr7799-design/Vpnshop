# RM-05 · Integrated runtime acceptance

PR 31. Candidate 5ad7d86be8a8681005b088adc1c12ed06957557c. Published v2.6.7 remote tag resolves directly to 0e0ce318df270def50885047888a9c466c83f136 (RM-01). Secondary 9b310728cf9aa369eecffbab653ed4954ffd1bc1. Candidate had five green PR checks and green push. Only panel_cooldown and runtime_metrics added under migrations.

## Gates frozen before RM-05 comparisons

Use [RM-04 envelopes](V2_RM04_API_CONCURRENCY_IDENTITY_EFFICIENCY.md#gates-recorded-before-implementation) including 360 MiB recovery PSS and zero failed fixed reads. At widths 1/10/50/200 median p99 ≤23/131/474/1412 ms and completions per second ≥120/200/215/235 on matched data. Require 2/2/18/25 SQL on ordinary warm customer me, staff me, subscription and customer detail without touch. RM-01 50k boundaries plus paused <5 ms, claim <3 ms, legacy view 250k <3 ms. SMTP fast batch four 1000 <900 s. Scrape deadlines 4/0.8/0.8 s. At most one in-flight operation per group, one external write at a time, zero stable REVIEW rewrites. Stop on a P0, including any duplicate, unauthorized write, disclosure, loss, OOM or mandatory CI failure. Investigate tail, starvation or recovery regressions individually. No averaging failures away.

Both 21600 s continuous runs require a complete isolated stack, common application host cap and separate Edge in Split. No partial run qualifies. Use the seven phases in the owner's RM-05 protocol. Minimum 1000 current subscriptions plus 250k observations if feasible. No live integrations.

## A · Scope and actual resources

PASS source and tag comparison. PASS published v2.6.7 release.env GIT_SHA and archive checksum. INCOMPLETE attestation and image digest verification. GitHub CLI 2.83.2 could not retrieve the signed bundle from the attestation storage (HTTP 403). No installation with unverified artifacts. Analysis and commands targeted local throwaway loopback fixtures and the PR only. No production configuration or data were used. Node 24.22.3, pnpm 11.25.0, Docker 29.9.2 vfs, Compose 2.40.3, PostgreSQL 17.12 postgres:17-alpine sha256:526f86d93c6ea08fd3f1fe5605650cacc781b2c6013169a0ad8f42c7d3d84f32. No other application images in the local daemon. Root cgroup CPU 200000/100000, memory.max 8589934592 bytes. No writable delegation, Docker cgroup driver none, no isolated second host. Overlay initially 889 MiB free and approximately 306 MiB with one disposable database. The lab requests an individual 1.5 CPU and 5500 MiB PostgreSQL limit. Enforcement is not established. Data on tmpfs. Neither these flags nor measured process PSS demonstrate compliance with the common host cap.

The older ops/research/integrated harness requires a GitHub-hosted systemd slice and pins earlier revisions. Do not run it as a substitute for the new candidate. No remote infrastructure was provisioned. Software qualification and VPS qualification are distinct.

## B · Worker with HTTP fixture

PASS for 33 completed trials against independent clones of one migrated PG17 template. Real handlers, synthetic users, one purchase and allocation, one stable REVIEW, scheduled sync, calendar, paused recovery, inventory and discovery, adoption, access action, publications and campaign alongside authorized API reads. Alternating baseline and candidate (reverse order in round two), three trials per build per matched delay. Application code from v2.6.7 ran against current schema only in the disposable control. This is not a supported downgrade. Timeout control candidate only. A single delayed response exceeds a 1 s request timeout. No live requests.

Median drain and service times in ms. HTTP calls per run, unchanged REVIEW updates, then service times per handler. Action column uses the lower median of two handler calls including verification. The numbers omit time waiting for dispatch. They are not sustained operations per second.

|Delay and build|Drain|Calls|Updates|Paid|Sync|Discovery|Inventory|Adoption|Action|REVIEW|
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 10 base | 10403 | 20 | 1 | 553 | 48 | 51 | 28 | 106 | 24 | 108 |
| 10 candidate | 10378 | 20 | 0 | 580 | 46 | 47 | 30 | 115 | 33 | 119 |
| 50 base | 11319 | 20 | 1 | 822 | 89 | 83 | 68 | 192 | 63 | 233 |
| 50 candidate | 10832 | 20 | 0 | 830 | 90 | 87 | 71 | 190 | 65 | 230 |
| 100 base | 12181 | 20 | 1 | 1092 | 138 | 136 | 118 | 289 | 113 | 380 |
| 100 candidate | 11577 | 20 | 0 | 1087 | 138 | 133 | 121 | 284 | 113 | 386 |
| 250 base | 14986 | 20 | 1 | 1972 | 289 | 283 | 270 | 594 | 262 | 826 |
| 250 candidate | 13675 | 20 | 0 | 2018 | 289 | 283 | 271 | 583 | 263 | 835 |
| 500 base | 16823 | 20 | 1 | 3444 | 539 | 546 | 526 | 1094 | 513 | 1592 |
| 500 candidate | 14194 | 20 | 0 | 3529 | 537 | 535 | 521 | 1106 | 515 | 1587 |
| timeout candidate | 20370 | 21 | 0 | 556 | 59 | 45 | 38 | 113 | 24 | 114 |

All runs required two authorized fixture writes, one allocation, one adoption, a paid binding, exactly three REVIEW reads, all categories represented and peak concurrency one. At 500 ms transport, sync service took 537 ms. Inference only, with identical service times a serial worker dedicating every millisecond to sync would fit at most 111 in 60 seconds. At 100 ms it would fit 434. Other work, backoff, lease and scheduling overhead reduce these figures. No supported count of paying customers follows. INCOMPLETE sustained saturation and separate verify-first recovery throughput.

## C · Endurance

| Deployment | Qualifying elapsed | Common host envelope | Result |
|---|---:|---|---|
| Single |0/21600 s|unavailable|INCOMPLETE|
| Split Core |0/21600 s|unavailable|INCOMPLETE|
| Split Edge |0/21600 s|no independent host|INCOMPLETE|

No time acceleration, concatenation or deletion between phases. No claim about sustained leak freedom, stable queue age, CPU headroom, page cache, physical I/O, OOM or baseline endurance. Resume at preflight on two isolated test hosts with a common Core limit, storage headroom, pinned images and an external driver. Record actual parent cpu.max, memory.max, memory.events and Docker memberships. Cap Single or Core including ingress, PostgreSQL, both APIs, Worker, mail, Billing, exporter, Prometheus, Alertmanager, backup and all remaining deployed components together. Keep the driver and fake providers outside. Meter Edge independently. Start each topology from a separate restore and never overlap them.

Use 1000 current subscriptions and 250k observations as the initial mixed dataset. It is the smallest requested mature history and avoids assuming a larger population fits the 60 s sync cycle. Include actual eligible profiles plus inactive history and all HWID and trust variants. Follow 0–30 warmup, 30–90 authorized reads, 90–150 paced steps, 150–210 identity, commerce and REVIEW, 210–255 maintenance, 255–315 faults, 315–360 drain/recovery. Collect one-second CPU, pressure, memory, cache, swap, I/O and event loop data, per-minute queue and PG statistics, interval latency distributions, failure classes, control totals and per-phase checkpoints. Abort on a P0. An interrupted run requires a fresh six hours. No validated end-to-end command is available for this environment.

## E · Operator network preflight

Run on each Single/Core host with all intended VPNs and policy routes active, against the local Docker context. Set COMPOSE_PROJECT_NAME to the existing project. Keep inventories private. Never pass a production environment file to the lab.

~~~bash
set -eu
umask 077
d=$(mktemp -d)
docker network inspect $(docker network ls -q) >"$d/networks"
ip -j -4 route show table all >"$d/routes"
ip -j -4 address show >"$d/addresses"
python3 ops/research/rm01/networks.py "${COMPOSE_PROJECT_NAME:?}" "$d/networks" "$d/routes" "$d/addresses"
~~~

Stop on errors or conflicts. Independently inspect policy routing, nonstandard bridges, multipath, remote daemons and any currently disconnected VPN. A clean result only applies to supplied inventories. No automatic changes. Worker uses 172.30.78.0/27 and Notifications 172.30.79.0/27. Only exact bridge IPAM plus matching project and network labels allow own connected kernel routes. Edge requires neither network. PASS synthetic own, foreign, covering tunnel, conflicting address and adjacent range checks. INCOMPLETE live topology matrix.

## B · Matched API, commerce and identity results

Three processes per version in rotating order, same template cloned for each run. Each cell below lists v2.6.7 source / pre-RM-04 / approved 5ad7d86. All three use current schema and generated client. Synthetic Fastify injection with a shared five-slot application pool as in RM-04. Each width has 400 completed requests per trial. Arrival rows offer 300 starts at interval in ms with at most 25 concurrent requests. Dropped starts belong to the generator. All admitted requests expected to succeed did so. No server-side admission claim. Isolated route rows have 30 samples and rows for transactional controls can have as few as one. Read p99 as the observed maximum below 100 samples. Post-RM-01 controls missing from the older application are NOT APPLICABLE.

| Workload | SQL | p95 ms | p99 ms | Ops/s | PSS MiB | Dropped starts |
|---|---|---|---|---|---|---|
| capture | 20.2 / 20.2 / 20.2 | 200.56 / 202.51 / 223.72 | 200.56 / 202.51 / 223.72 | 24.91 / 24.65 / 22.34 | 133.85 / 135.55 / 134.49 | 0 / 0 / 0 |
| allocation | 14.0 / 14.0 / 14.0 | 81.14 / 82.92 / 77.76 | 81.14 / 82.92 / 77.76 | 61.5 / 60.29 / 64.29 | 134.26 / 136.36 / 135.01 | 0 / 0 / 0 |
| password | 8.83 / 8.83 / 8.83 | 40.08 / 40.27 / 41.67 | 40.08 / 40.27 / 41.67 | 80.15 / 75.02 / 78.56 | 134.32 / 136.49 / 135.21 | 0 / 0 / 0 |
| samePurchase | 8.6 / 8.6 / 8.6 | 42.14 / 41.29 / 37.27 | 42.14 / 41.29 / 37.27 | 118.11 / 120.5 / 133.13 | 134.37 / 136.5 / 135.24 | 0 / 0 / 0 |
| differentPurchases | 18.0 / 18.0 / 18.0 | 54.48 / 49.3 / 55.27 | 54.48 / 49.3 / 55.27 | 91.58 / 101.19 / 90.18 | 134.48 / 136.54 / 135.27 | 0 / 0 / 0 |
| web/auth/me | 4.0 / 4.0 / 2.0 | 5.62 / 5.26 / 3.02 | 5.88 / 5.88 / 3.09 | 236.73 / 235.21 / 441.35 | 138.84 / 140.16 / 136.95 | 0 / 0 / 0 |
| web/auth/sessions | 4.0 / 4.0 / 3.0 | 5.66 / 5.98 / 4.53 | 6.04 / 6.12 / 6.38 | 218.47 / 220.86 / 276.1 | 146.09 / 147.29 / 143.93 | 0 / 0 / 0 |
| web/auth/oauth/identities | 6.0 / 6.0 / 5.0 | 7.63 / 9.05 / 6.04 | 8.28 / 10.34 / 8.21 | 176.53 / 170.31 / 216.64 | 148.14 / 149.57 / 148.11 | 0 / 0 / 0 |
| web/me/subscription | 20.0 / 20.0 / 18.0 | 16.73 / 15.46 / 16.56 | 18.8 / 15.6 / 35.52 | 67.9 / 72.08 / 75.39 | 153.22 / 153.24 / 148.64 | 0 / 0 / 0 |
| web/me/subscription/periods | 8.0 / 8.0 / 6.0 | 8.19 / 8.08 / 5.47 | 12.01 / 14.6 / 5.5 | 146.84 / 154.07 / 215.31 | 157.69 / 158.44 / 153.58 | 0 / 0 / 0 |
| web/me/subscription/management | 10.0 / 10.0 / 8.0 | 9.88 / 10.15 / 8.72 | 10.31 / 11.69 / 14.62 | 115.97 / 112.12 / 144.2 | 157.89 / 158.68 / 158.91 | 0 / 0 / 0 |
| web/plans | 6.0 / 6.0 / 6.0 | 5.06 / 8.12 / 5.08 | 6.89 / 11.32 / 5.2 | 234.06 / 217.52 / 251.84 | 158.09 / 158.88 / 159.06 | 0 / 0 / 0 |
| web/orders | 17.0 / 17.0 / 15.0 | 12.5 / 12.46 / 12.11 | 15.01 / 13.2 / 40.75 | 104.89 / 103.19 / 119.41 | 160.88 / 161.97 / 159.48 | 0 / 0 / 0 |
| web/orders/:order | 19.0 / 19.0 / 17.0 | 12.12 / 16.98 / 10.35 | 13.88 / 18.71 / 14.85 | 90.11 / 84.34 / 118.94 | 161.32 / 162.43 / 162.52 | 0 / 0 / 0 |
| web/orders/:order/payments | 7.0 / 7.0 / 5.0 | 8.91 / 8.76 / 4.98 | 10.38 / 13.15 / 5.17 | 157.34 / 139.19 / 235.96 | 164.1 / 164.8 / 162.64 | 0 / 0 / 0 |
| web/me/notices | 3.0 / 3.0 / 2.0 | 3.99 / 3.99 / 2.56 | 5.74 / 7.08 / 3.12 | 343.66 / 301.96 / 481.85 | 164.29 / 165.54 / 162.73 | 0 / 0 / 0 |
| web/me/notices/unread | 3.0 / 3.0 / 2.0 | 3.44 / 3.61 / 2.25 | 4.2 / 3.73 / 2.33 | 357.36 / 329.96 / 513.67 | 164.36 / 165.62 / 162.8 | 0 / 0 / 0 |
| web/me/support/cases | 6.0 / 6.0 / 5.0 | 4.83 / 5.08 / 4.09 | 5.81 / 5.22 / 6.26 | 235.56 / 233.79 / 320.43 | 164.62 / 165.95 / 165.06 | 0 / 0 / 0 |
| admin/me | 5.0 / 5.0 / 2.0 | 4.67 / 5.01 / 3.88 | 5.5 / 13.36 / 4.21 | 294.9 / 255.89 / 461.16 | 165.31 / 166.74 / 166.76 | 0 / 0 / 0 |
| admin/dashboard | 22.0 / 22.0 / 19.0 | 25.8 / 19.23 / 20.14 | 55.57 / 31.77 / 24.21 | 61.18 / 61.09 / 70.91 | 170.26 / 170.98 / 167.56 | 0 / 0 / 0 |
| admin/users | 7.0 / 7.0 / 4.0 | 6.74 / 6.94 / 6.86 | 9.17 / 7.49 / 13.41 | 178.78 / 169.22 / 202.65 | 172.25 / 172.63 / 173.53 | 0 / 0 / 0 |
| admin/users/:user | 28.0 / 28.0 / 25.0 | 22.72 / 23.72 / 18.95 | 27.0 / 28.13 / 24.07 | 54.96 / 50.59 / 63.7 | 192.61 / 192.54 / 181.09 | 0 / 0 / 0 |
| admin/users/:user/identity-limits | 9.0 / 9.0 / 6.0 | 8.19 / 8.07 / 6.13 | 10.74 / 12.98 / 6.28 | 164.44 / 138.98 / 190.99 | 202.52 / 202.44 / 187.11 | 0 / 0 / 0 |
| admin/subscriptions | 14.0 / 14.0 / 11.0 | 21.19 / 19.99 / 16.79 | 23.41 / 24.2 / 21.66 | 62.09 / 62.3 / 69.39 | 203.76 / 203.61 / 201.5 | 0 / 0 / 0 |
| admin/orders | 17.0 / 17.0 / 14.0 | 11.82 / 11.4 / 10.68 | 12.34 / 12.89 / 11.65 | 103.82 / 101.77 / 116.68 | 212.0 / 211.91 / 207.01 | 0 / 0 / 0 |
| admin/orders/:order | 21.0 / 21.0 / 18.0 | 15.12 / 22.57 / 15.44 | 19.46 / 22.96 / 19.33 | 85.48 / 77.24 / 97.83 | 224.6 / 224.56 / 208.6 | 0 / 0 / 0 |
| admin/payments/attempts | 9.0 / 9.0 / 6.0 | 7.66 / 7.54 / 6.7 | 14.74 / 12.8 / 7.21 | 155.4 / 153.89 / 197.13 | 237.41 / 237.3 / 216.27 | 0 / 0 / 0 |
| admin/payments/transactions | 7.0 / 7.0 / 4.0 | 7.12 / 6.14 / 5.5 | 11.68 / 9.97 / 5.89 | 200.03 / 188.82 / 248.82 | 237.73 / 237.68 / 222.59 | 0 / 0 / 0 |
| admin/operations/status | 9.0 / 9.0 / 6.0 | 8.74 / 8.49 / 7.38 | 11.15 / 9.11 / 7.79 | 162.23 / 168.69 / 191.85 | 237.89 / 237.86 / 228.55 | 0 / 0 / 0 |
| admin/operations/inventory | 7.0 / 7.0 / 4.0 | 5.88 / 7.3 / 5.99 | 6.63 / 7.45 / 7.11 | 192.63 / 215.91 / 231.51 | 238.04 / 238.02 / 233.45 | 0 / 0 / 0 |
| admin/operations/adoption/pending | 5.0 / 5.0 / 2.0 | 4.22 / 4.12 / 3.08 | 4.24 / 4.61 / 7.67 | 289.12 / 299.26 / 429.73 | 238.25 / 238.23 / 240.63 | 0 / 0 / 0 |
| admin/support/cases | 9.0 / 9.0 / 6.0 | 6.34 / 6.19 / 5.04 | 6.81 / 9.06 / 7.46 | 177.9 / 182.5 / 235.93 | 238.77 / 238.73 / 241.16 | 0 / 0 / 0 |
| admin/audit | 7.0 / 7.0 / 4.0 | 6.74 / 6.82 / 4.76 | 9.03 / 13.75 / 5.34 | 183.04 / 201.04 / 258.83 | 239.3 / 239.23 / 241.37 | 0 / 0 / 0 |
| admin/jobs | 13.0 / 13.0 / 10.0 | 17.22 / 9.44 / 8.91 | 19.46 / 16.18 / 11.19 | 107.24 / 121.24 / 129.5 | 246.17 / 240.9 / 242.74 | 0 / 0 / 0 |
| mix-1 | 12.0 / 12.0 / 9.8 | 17.94 / 17.73 / 16.78 | 24.6 / 21.57 / 23.47 | 121.65 / 124.86 / 145.18 | 262.13 / 244.89 / 260.13 | 0 / 0 / 0 |
| mix-5 | 11.99 / 11.99 / 9.8 | 58.47 / 59.85 / 50.47 | 70.67 / 69.49 / 61.14 | 216.7 / 217.93 / 263.87 | 283.98 / 266.99 / 283.53 | 0 / 0 / 0 |
| mix-10 | 11.96 / 11.96 / 9.8 | 97.32 / 96.8 / 81.46 | 106.7 / 107.13 / 90.54 | 221.21 / 224.4 / 282.56 | 300.61 / 283.21 / 300.89 | 0 / 0 / 0 |
| mix-25 | 11.88 / 11.88 / 9.8 | 216.74 / 214.95 / 176.75 | 240.46 / 244.16 / 225.9 | 223.26 / 225.18 / 277.78 | 309.36 / 306.42 / 310.36 | 0 / 0 / 0 |
| mix-50 | 11.72 / 11.72 / 9.81 | 406.89 / 406.14 / 325.82 | 427.67 / 424.64 / 345.47 | 233.14 / 233.03 / 290.77 | 311.75 / 310.17 / 311.13 | 0 / 0 / 0 |
| mix-100 | 11.43 / 11.43 / 9.8 | 759.49 / 751.36 / 597.52 | 812.42 / 797.91 / 643.28 | 244.18 / 244.16 / 296.42 | 313.03 / 311.63 / 312.26 | 0 / 0 / 0 |
| mix-200 | 10.8 / 10.8 / 9.8 | 1268.1 / 1238.4 / 1221.34 | 1296.17 / 1263.03 / 1247.69 | 254.15 / 260.26 / 264.43 | 324.08 / 315.05 / 318.44 | 0 / 0 / 0 |
| arrival-10 | 12.0 / 12.0 / 9.8 | 19.56 / 19.91 / 17.78 | 28.08 / 22.37 / 19.86 | 99.79 / 99.78 / 99.85 | 324.12 / 329.69 / 318.47 | 0 / 0 / 0 |
| arrival-2 | 11.93 / 11.87 / 9.94 | 210.49 / 195.31 / 168.81 | 239.74 / 207.68 / 188.28 | 220.5 / 246.97 / 286.88 | 324.13 / 337.32 / 318.47 | 145 / 131 / 100 |
| arrival-1 | 11.64 / 11.94 / 9.82 | 183.59 / 182.33 / 165.07 | 205.24 / 219.33 / 176.4 | 254.12 / 251.83 / 279.77 | 324.15 / 344.47 / 318.49 | 205 / 201 / 188 |
| recovery | 12.0 / 12.0 / 9.8 | 17.57 / 16.83 / 15.91 | 21.11 / 19.06 / 16.74 | 123.72 / 133.0 / 151.65 | 326.93 / 345.31 / 318.49 | 0 / 0 / 0 |
| cooldown | NA / 1.0 / 1.0 | NA / 0.88 / 1.02 | NA / 1.35 / 2.8 | NA / 1676.35 / 1488.84 | NA / 351.87 / 319.04 | NA / 0 / 0 |
| staff | 4.0 / 4.0 / 4.0 | 29.84 / 28.67 / 28.45 | 33.98 / 31.12 / 32.02 | 176.28 / 178.67 / 177.48 | 326.97 / 351.91 / 319.08 | 0 / 0 / 0 |
| merchant | 4.0 / 4.0 / 4.0 | 27.06 / 26.15 / 28.31 | 29.52 / 26.86 / 29.86 | 185.64 / 192.51 / 183.69 | 327.0 / 351.95 / 319.12 | 0 / 0 / 0 |
| term | 4.0 / 4.0 / 4.0 | 28.02 / 28.07 / 28.7 | 29.17 / 28.66 / 30.07 | 183.95 / 185.3 / 181.63 | 327.04 / 352.0 / 319.17 | 0 / 0 / 0 |
| scrapeMix | NA / 11.97 / 9.81 | NA / 92.25 / 80.26 | NA / 103.3 / 93.17 | NA / 233.52 / 285.36 | NA / 356.53 / 335.77 | NA / 0 / 0 |
| sessions | 5.0 / 5.25 / 5.0 | 20.94 / 26.77 / 21.49 | 23.55 / 32.45 / 24.83 | 271.18 / 235.76 / 261.12 | 327.11 / 135.18 / 335.85 | 0 / 0 / 0 |
| revocation | 9.0 / 9.0 / 9.0 | 11.49 / 12.92 / 12.4 | 11.49 / 12.92 / 12.4 | 86.95 / 77.38 / 80.64 | 327.12 / 135.54 / 335.86 | 0 / 0 / 0 |

PASS four warm SQL goals and throughput floors, recovery and widths 10/50/200. FAIL original candidate width 1 p99 23.471 ms against 23 ms. Individual p99 22.051, 23.471 and 23.664. Lower than the primary baseline median but higher than secondary. Width 1 p95 improved. The fourth slowest neighborhood in a 400-call trial is sensitive to scheduling. No evidence identifying a single cause. No threshold adjustment. Recovery PSS median 318.49 MiB and peak across sample ends median about 335 MiB vs secondary 345.31 and 356 MiB. This short experiment does not prove or disprove a sustained memory regression.

## D · Resilience and monitoring

P1 reproduced on 5ad7d86 using a three-slot monitor connection string. Hold exclusive locks on FulfillmentJob and AudienceCampaign in a separate disposable fixture transaction. Ten concurrent scrapes return unavailable after 4007 ms, three blocked statements still observed 1800 ms later. The single-flight response deadline bounds the caller but leaves each query occupying its slot until the lock releases. An indefinite lock can prevent reacquisition indefinitely.

Correction uses set_config with transaction-local scope in each monitor read, limiting SQL execution to the smaller of any existing finite timeout and the reporting window plus 200 ms. This gives in-flight SQL a small completion margin, 4200 ms regular and 1000 ms slow/growth. No global setting, role change, backend cancellation or change to the reporting windows. Additional work per uncached group is one setting statement and transaction boundaries where previously absent. The clock starts at SQL execution. This is not a bound on pool waits or broken network paths. No overlapping retries or publication of late successes.

[Metric catalog and future access contract](V2_RM05_METRICS_CATALOG.md). The global cooldown gauge is unsuitable for per-installation alerts without corroboration. A separate instance check stayed zero while an old installation was throttled. No change to write authority.

## Post-correction acceptance

Only runtime change since 5ad7d86 is in 3e4e0d519040ffc1016bbf8388053f97ff427231. Subsequent lab and report commits carry that same application. Use the PR head for delivery and full CI. No migration or settings change.

- PASS all-group block replay at PG17.12. Three blocked slots at 400 ms, unavailable frames after 4009 ms, zero waiting 1800 ms later while locks were still held. New reads after unlock succeeded, timeout returned to zero. The separate three-trial single-table test kept regular available and slow unavailable. Five snapshot unit tests passed. INCOMPLETE unresponsive network and long-duration pool occupation.
- PASS RM-01 PG execution medians. 50k five plans each boundary 0.047 ms plus paused 0.027 ms, claim 0.172 ms. Four 250k legacy view plans median 0.712 ms. Matched restricted SQL aggregate default → local JIT off on 250k observations, three samples in ms at 10k 67.969 → 66.820, 50k 466.334 → 333.355, 100k 2364.172 → 658.432. These exclude new transaction setup. The old 10k regression was not consistent across runs.
- PASS D01 separate postmaster restart, fallback and recovery of 25 paused assignments in 7773 ms. Two-slot saturation induced P2024 with recovery probe in 0.77–1.83 ms. Across five process readiness bursts median 379 vs 394 ms with experimental caps, 100 successes each. Do not change production pool limits.
- PASS D04 paced loopback SMTP batch four. Queue lengths 20/100/500/1000, last acknowledgements 12.207/72.135/372.408/747.758 s. One timing control each. No exactly-once claim. INCOMPLETE full cross-product of batches 1–3, slower relays, token TTL and restart under backlog.
- PASS E synthetic schema transition using the two Prisma histories. Restored pre-upgrade logical dump before applying the candidate twice. Exactly two migrations added, matching prior names and checksums, byte-equivalent row fingerprints in five seeded tables, unchanged history on replay, restricted queue reads and denied base table access. INCOMPLETE full financial data upgrade from published images.
- PASS native physical fixture. PG17 full 0.94 s, incremental 0.19 s, combine 0.60 s and recovery startup 0.21 s. At the target, the replay marker existed, later marker was absent, 255k observations survived, monitor retained aggregate access without binding access. This is point selection, not an RPO in seconds. INCOMPLETE operational RTO/RPO, remote storage, full Contact REVIEW and pending settlement proof, differential pgBackRest and exact Single/Split v2.6.7 CLI transitions. The standard CI upgrade fixture starts at v2.3.0. Do not substitute it for v2.6.7.

### Known tail and memory regressions

Three matched post-correction candidate processes against the same fixed-work specification. p99 at widths 1/10/50/200 measured 22.46/102.32/363.84/1048.77 ms. Throughput 139/247/284/288 completed per second. PASS latency and throughput, including serial recovery p99 16.37. FAIL immediate recovery PSS 364.59 MiB vs 360. The relevant sample precedes monitoring SQL in the workload, so attributing the change to the query timeout would be unsound. The increased p99 in the 5ad7d86 serial sample did not repeat. No evidence of a causal fix for that sample.

Three alternating 100 REVIEW trials each with 100 customer and 100 staff reads alongside Worker. Secondary → corrected. Regular customer/staff p99 48/52 → 57/62 ms, drain 14708 → 14805 ms, process CPU 9.76 → 9.59 s. With concurrent logical backup and restore verification, p99 73/95 → 64/98 ms, drain 15584 → 15107 ms and CPU 9.57 → 9.54 s. Throttled time during backup rose 731 → 875 ms. Small tail samples, not a reliable production SLA. Staff tail and regular overlap merit additional trials. The earlier customer backup regression did not reproduce in the same direction. Durable cooldown remains per-request. The 3000 checks per 1000 REVIEW from RM-04 are historical evidence. Here 300 HTTP REVIEW reads per 100 and zero unchanged rewrites. No safety result is cached.

### Memory diagnostic and repeated tail

Three additional alternating 9b31072/corrected pairs, identical arrivals, live APIs left idle after recovery. Without forced GC, candidate PSS at 0/15/60 seconds in MiB (floored) was 358/132/132, 364/132/133 and 316/126/126. Secondary 358/130/130, 355/128/128 and 360/128/128. V8 used heap at 60 seconds was 45–47 MiB in both builds. No sustained excess of the magnitude of the peak in this one-minute observation. Do not infer six-hour stability. Retain the immediate sample failure above.

FAIL repeatability of the serial p99 criterion. In the additional trials width 1 p99 was 24.55 ms vs secondary 22.90 and gate 23. Candidate p95 was 17.94 vs 19.29 and throughput 142.59 vs 117.19. Widths 10/50/200 p99 were 99.67/350.18/1109.56 ms. Monitoring was not executing during the serial sample. Do not disable security checks or loosen the budget. Isolate route contributions with a longer request trace on the target host before deciding whether this is a persistent P1.

## Data volume controls

PASS row count, delayed vs ready checks under monitor role, three plan samples per row on one growing synthetic PG17 database. Representative of cardinality only. Disabled future assignments, one job and delayed mail per subscription. Observation history is synthetic. Does not model the full distribution of active traffic, trust, sessions, purchases or HWID at these sizes.

|Subscriptions|Observations|DB MiB floored|Legacy ms|Runtime and mail ms|
|---:|---:|---:|---:|---:|
|0|0|11|0.631|0.488|
|100|1000|12|0.705|2.518|
|1000|250000|96|0.884|6.087|
|10000|250000|109|0.785|56.573|
|50000|1000000|432|0.797|294.969|
|100000|5000000|1955|0.872|671.561|

## Reproduction and evidence boundaries

Use the [existing prerequisites](V2_RM04_API_CONCURRENCY_IDENTITY_EFFICIENCY.md#reproduction-and-interpretation), local Git history, matching Node/pnpm and built Prisma client. Use one isolated Linux host per series. Do not point at an existing installation. All database modes create disposable clusters. Capture logs on private storage. The Results path on line one contains per-trial raw files. Preserve it before disposing of a runner. Record commit, timestamps and status per mode, never combine interrupted trials. Use the approved SHA source for the pre-correction reproduction and PR head for new controls. Primary API omits just the two modules introduced after RM-01. No such omission on the candidate.

~~~bash
set -eu
umask 077
e=$(mktemp -d)
lab=ops/research/rm01/run.sh
record() {
  name=$1
  shift
  date -u >>"$e/timeline"
  "$@" >"$e/$name.log" 2>&1
  echo "$name PASS" >>"$e/timeline"
}
record worker env STUDY=qualification bash "$lab" integrated full
record api env STUDY=qualification bash "$lab" api full
record history bash "$lab" history full
record recovery env STUDY=settle bash "$lab" api full
record overlap env STUDY=overlap BURST=1 bash "$lab" growth full
record hot env CYCLES=12 bash "$lab" hot full
for test in isolation upgrade observations restart physical; do record "$test" bash "$lab" "$test" quick; done
for test in waits scale connections smtp; do record "$test" bash "$lab" "$test" full; done
python3 ops/research/rm01/summary.py --qualification "$(awk 'NR==1{print $2}' "$e/api.log")"
python3 ops/research/rm01/networks.py --test
~~~

## F · Decision and outstanding matrix

**HOLD.** Independent review of partial evidence only. No release, merge, application capacity promise or changes to production. Retain the existing connection settings, maintenance headroom, alert intervals, retention, single external writer and all protected protocols. Keep manual backup activity away from peak demand where feasible. Do not resolve uncertainty by increasing resource budgets.

|Area|Status|Evidence still required|
|---|---|---|
|A target platform|INCOMPLETE|Common cap, isolated Edge, signed archive retrieval and independent verification|
|B component experiments|PASS|Bounded scope above, no production extrapolation|
|B full capacity|INCOMPLETE|Matched mixed distributions and idle panel/monitoring matrix on complete stacks|
|C Single and Split|INCOMPLETE|Both real six-hour runs with the corrected exporter|
|D01|PASS|Component restart, lock and pool tests only|
|D02/D03|INCOMPLETE|Forced mid-dispatch process death and concurrent provider faults on both topologies. Handler controls and regression tests do not cover a full deployment|
|D04|INCOMPLETE|Healthy batch four passed. Full fault and batch matrix outstanding|
|D05|INCOMPLETE|Concurrent synthetic purchase, allocation, revocation and protected role checks do not establish the entire fault cross-product|
|D06|INCOMPLETE|Browser smoke is not an extended two-tab offline and cross-account replay study|
|Monitoring|INCOMPLETE|Bounded slot test passed. Correlate every aggregate with live mixed queues, outage and off-profile behavior under sustained traffic|
|E upgrade and recovery|INCOMPLETE|Run exact predecessor including CLI backup confirmation, interrupted rollback drill, signed bundles, feature combinations and external backup controls on disposable hosts|
|Numerical repeatability|FAIL|Serial p99 and immediate PSS crossed frozen thresholds in separate trials|
|Production payments, real mail, live panel and public metrics UI|NOT APPLICABLE|Excluded by design|

The final checks and documentation commit are identified by PR 31 head. Treat any failed mandatory job as a P0 even if all component checks above pass. Validate the encrypted pgBackRest full S3 fixture and control totals in Infrastructure verification, seven images and security gates in Release Rehearsal, local backups and CLI recovery in V2 Deployment. Those gates do not perform the two missing endurance runs.
