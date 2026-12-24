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
