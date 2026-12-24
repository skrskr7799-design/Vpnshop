# RLP-05 — Integrated acceptance

Baseline of this acceptance pass: RLP-04 candidate `9fee922dbc8f6b7c7dce3351cf692f9ea9b73108`, PR #34, seven successful workflows (push 51587489237, 51587489105; PR 51587496904, 51587496916, 51587496974, 51587497000, 51587497044). The standard deployed acceptance ran legacy/default configuration; the published-patch job was skipped. RLP-03B demonstrated 20 synthetic verified actors sharing an IP in the real in-process API/DB test. That is not deployed or sustained capacity evidence.

## RLP-05A: enabled deployment acceptance (PENDING exact-head CI)

The existing V2 deployment workflow adds a separate branch-specific job. It builds candidate images on an exclusive GitHub-hosted runner and reuses the existing disposable OC fixture/preflight. Actual Single plus same-host private Split Core and Edge, legacy/default and verified-read-v1 with password slots 1, four fresh isolated databases, alternate ordering. The Edge uses actual candidate Nginx, a private Docker bridge and explicit observed/private peer allowlist; external remote-host ingress, mTLS and production Cloudflare are not established by this test. The prior TLS transport smoke is unchanged and separate.

A shared systemd slice applies 2 CPU / 4 GiB / swap 0 to all running fixture containers. Driver/runner/daemon remain outside; verify every project container's membership and zero OOM. Per-service micro profile unchanged. Real OWNER enrollment, real verified synthetic customer password login (fixture rows, no production user or mail delivery), same-source authenticated request bursts, 429/503 contracts and Retry-After, independent second actor, recovery, logout, non-interference with payment-disabled transaction and Worker readiness, non-public metrics. Actual Prometheus scrape verifies mode and fixed 35-series inventory per API, observed rejection counters and lane release. Native password burst records actual outcomes (no assumption of deterministic saturation).

Matched short 24s paced windows report offered/served counts, p50/95/99/max, CPU, throttling, sampled memory and PostgreSQL transaction deltas; separate bounded read bursts report status-specific latency. No arbitrary performance SLO, no new limits/default changes. Limits are experimental; checked 429/503 are controlled response statuses, not unexpected service failures. A passing short experiment does not prove sustained resource headroom or external qualification.

## Gate ledger (statuses at initiation)

| Gate | Evidence / state |
|---|---|
| Existing RLP-00–04 contracts | PASS exact baseline CI, new head pending |
| Enabled deployed Single / same-host private Split | PENDING new CI |
| Fixed metrics and actual scrape | PENDING new CI |
| Matched short resource observations | PENDING new CI, not absolute performance qualification |
| Full external Split, verified real ingress | INCOMPLETE, no production probe authorized |
| Full service DB/worker/billing/provider coordination and protection | INCOMPLETE; selected reads and password only; disabled payments and Worker readiness not progress/drain under load |
| Healthy diagnostic lane under broad anonymous abuse | INCOMPLETE, existing legacy probe policy kept |
| Cross-tab browser pacing, reconnect and mutation recovery | INCOMPLETE beyond prior targeted client tests |
| Signed installed-version upgrade and rollback / forward recovery | INCOMPLETE; independent signed distribution gate, prior workflow was skipped |
| RM-06 six-hour external qualification | Separate, deferred; not PASS |

No merge, release or production activation. Report failed/incomplete cells separately. The next review must inspect exact-head CI and aggregate artifact before any release decision.

## First deployed evidence — exact RLP-05A candidate

HEAD `f599222c609228d1241cbf67f0eddb70203338ef`, PR #34: all seven workflows completed successfully (push 51615360463, 51615360493; PR 51615366818, 51615366763, 51615366885, 51615366776, 51615366933). Deployment job [159537613668](https://github.com/skrskr7799-design/Vpnshop/actions/runs/51615366763/job/159537613668) completed four fresh environments; the aggregate evidence is uploaded under `rlp05-acceptance-f599222c609228d1241cbf67f0eddb70203338ef`. Published patch upgrade job was skipped. The four short functional envelopes PASS at this revision only.

All matched paced windows served 24 public and 24 admin requests, 2 requests/sec combined, no failed reads or cgroup throttling. CPU is whole-slice usage seconds over 24 seconds; transactions are PostgreSQL database totals, not per-route SQL; memory is whole-slice peak across the fixture, not process PSS. Read p99 with n=24 is the observed maximum.

| Mode/topology | Public / admin p99 ms | CPU s | DB transactions | Paced peak MiB | Whole-fixture peak MiB |
|---|---:|---:|---:|---:|---:|
| Single legacy | 11.778 / 5.402 | 1.296 | 145 | 475.1 | 551.4 |
| Single enabled | 6.608 / 6.228 | 1.467 | 167 | 472.9 | 507.3 |
| Private Split legacy | 8.611 / 6.997 | 1.354 | 151 | 425.6 | 516.0 |
| Private Split enabled | 5.307 / 5.634 | 1.273 | 138 | 424.9 | 452.6 |

Every fixture enforced the shared 2 CPU / 4 GiB envelope and zero swap; no OOM or OOM kill. No causality or sustainable capacity claim from these short individual windows; CPU and database transaction changes differ by topology. The frozen RM-04/RM-05 workloads, PSS, pool and tail gates are not replaced by these observations.

| Same-source read burst | Legacy 200/429 | Enabled 200/429 | Enabled admitted 200 p99 ms Single / Split |
|---|---:|---:|---:|
| Public, 90 requests | 90/0 | 30/60 | 31.174 / 31.130 |
| Staff, 150 requests | 150/0 | 61/89 | 14.605 / 15.434 |

Counts repeated in both topologies, 12/12 independent second-actor reads accepted, quota recovered, actual live logout revocation passed; native login burst yielded 6 controlled 401 in legacy vs 1 controlled 401 + 5 controlled 503 in enabled in both topologies. No unexpected read/burst status. No payment/order row created under disabled payments, Worker readiness and actual progress-ready scrape remained true (not real queue drain evidence). Each API exported exactly 35 selected metric series; actor quota SCRAPE 60 public / 89 admin enabled vs zero legacy, handler active lane returned to zero. No public metrics. The existing baseline test showing shared health quota is not resolved by these short selected-read trials.

## RLP-05B: additional diagnostic evidence (PENDING exact CI)

After the short functional pass, exercise 135 ordinary anonymous config requests against the same disposable TLS source; observe edge health/readiness and selected live actor, compare direct local API/DB readiness and Worker readiness, then verify recovery after the source window. No fake forwarding, no external target, no new runtime/limiter settings. Record the release gate independently: `FAIL` if either healthy edge diagnostic is rejected, `PASS_SAME_SOURCE_CASE` only for the observed saturated source case with both probes served, otherwise `INCONCLUSIVE`. A successful harness run can therefore contain a failed release gate. This is not a production ingress or full service protection test. The new head must rerun all checks; evidence above remains attributed to its original SHA only.

**Release status: HOLD / INCOMPLETE.** The original RLP-05 requires complete diagnostic isolation, verified external ingress/Split, frozen matched resource criteria, actual service-wide data/worker/financial progress and signed installed-version recovery. No default activation, merge or release. RLP-05A closes only the scoped short deployment checks. RLP-05B records whether the unresolved shared legacy-source diagnostic gate is reproduced in the deployed fixture. Browser pacing and external qualification remain open.

## RLP-05B verified result

Exact `161801b59d0193d3dac6f3210e112e796d44f28c`: all seven workflows PASS (push 51623011022, 51623011249; PR 51623022040, 51623022105, 51623022037, 51623022455, 51623022119). [Deployment job 159563288689](https://github.com/skrskr7799-design/Vpnshop/actions/runs/51623022040/job/159563288689) confirmed functional PASS in all four disposable deployments, but diagnostic release gate FAIL in all four. From 135 same-source anonymous config calls: 119 HTTP 200, 16 HTTP 429, then edge health and readiness both 429. Direct process/DB probes both 200, Worker ready. Legacy live actor 429; enabled actor 200 in both topologies. All recovered after the window; zero OOM. This was legacy source-budget exhaustion, not a real outage. The historical research expectation that health shares the ordinary source budget was reproduced in deployed containers. No production probes.

## RLP-05C corrective diagnostic admission (PENDING exact-head CI)

Owner approved the targeted correction after RLP-05B. Both API modes now use an independent, bounded probe profile. Only the twelve GET/HEAD diagnostic declarations change; no change to ordinary IP, actor, password, commerce, provider, trusted proxy, admin CIDR, drain or default verified-read activation policy. No new routes, database writes, services, persistent state, dependencies or background tasks. Actual readiness still queries the schema state; false remains 503 with the existing unavailable body. The existing standard controlled quota/capacity errors and Retry-After are reused.

Per API process, admin root and /api aliases and GET/HEAD share the same budgets. Health and readiness have independent external source and aggregate buckets; a remote source that has exhausted its own quota cannot consume the aggregate budget. Bound the two source stores to 5000 keys each, fail closed, use only Fastify's resolved IP. Direct loopback has its own bounded aggregate allowance only if both resolved client and actual socket peer are loopback; no header grants that priority. Two independent readiness lanes (external and local) each allow one active check, zero waiting; release on actual settlement, not disconnect. They do not reserve physical CPU or database pool capacity. No permanent bypass and no arbitrary forwarded headers trusted.

| Diagnostic policy | Rate/min | Burst | Key scope |
|---|---:|---:|---|
| External health source | 60 | 12 | Resolved source |
| External health aggregate | 120 | 24 | Process |
| External readiness source | 30 | 8 | Resolved source |
| External readiness aggregate | 60 | 12 | Process |
| Direct local health / readiness (separate) | 120 each | 20 each | Process loopback |

These are conservative candidate caps, not capacity/SLA claims. Existing Docker probes run every 5 seconds (~12/min); the local and external source budgets allow that cadence with bounded bursts, leaving room for routine operator verification. Deliberately cap external readiness at 1/s aggregate steady rate and one active schema read, independent of one local check. Same-source directly targeted diagnostic exhaustion will still return controlled 429/503; external distributed diagnostic pressure can hit the aggregate, while local direct probe admission remains separate. Physical DB saturation could still make readiness correctly fail; do not cache fake health or relax auth to conceal it.

Tests preserve the historical generic limiter fixture and the prior exact-SHA logs; revise only real-app probe expectations to the explicit new contract and explicitly mark twelve inventory declarations as probe-v1 instead of disabled/unprotected. Add deterministic checks for ordinary isolation, GET/HEAD aliases, source/aggregate scope, trusted-remote forwarded-loopback denial, bounded local budget, zero-wait readiness capacity, truthful unavailable response and recovery. Actual admin aliases retain CIDR guard. Deployed regression must demonstrate saturated ordinary source with healthy edge readiness for public and admin, no bypass of legacy actor budget, bounded direct diagnostic quotas, independent local health/ready and recovery. Any observed diagnostic failure now fails the corrective acceptance job rather than being merely recorded. Preserve all prior functional, metrics and cgroup checks. No production activation or changes to deployed configuration; exact head required. The broader RLP-05 ledger and RM-06 deferral remain as stated above.

The standalone historical RM-01 synthetic benchmark samples the same database readiness query every 100 ms, intentionally without production transport/admission; retain its original sampling contract explicitly in that fixture rather than accidentally exhaust the new real HTTP probe budget. Actual production public/admin builders do not use that synthetic route.
