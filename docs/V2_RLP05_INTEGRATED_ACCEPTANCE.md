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
