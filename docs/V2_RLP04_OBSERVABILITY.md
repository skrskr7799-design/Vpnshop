# RLP-04 — Admission observability

Base f6cfeca1601978c2ce2946bb39ec9d9d1635acbc, all seven workflows pass. Existing private monitoring network, scrape listener and Prometheus targets reused. No public metrics endpoint, extra service, background polling, database writes or Operations Center changes. No activation of experimental policies on the installed store.

## Fixed schema

35 new series per Public/Admin API process (33 admission series +2 HTTP statuses), regardless of user, IP or request cardinality. Only finite policy/stage/outcome/scope/lane/reason/status labels. Prometheus job and instance identify the process. Disabled policy: enabled=0 and all corresponding values zero; missing scrape is not a disabled policy. Process restart resets counters. Password snapshot reads the actual installed process-local lane; research scopes can temporarily change it only in tests.

| Metric | Meaning |
|---|---|
| mzt_admission_policy_enabled | verified_read or password lane installed |
| mzt_admission_read_decisions_total | Each reached aggregate/source/actor stage, admitted/quota/capacity |
| mzt_admission_read_bucket_keys / limit | Occupied and configured key capacity for source/actor; includes retained idle entries, not active sessions |
| mzt_admission_lane_active / waiting / limit | Actual process-local permits, waiting jobs and maximum active jobs |
| mzt_admission_lane_started_total / completed_total | Started and settled jobs including errors; not successful business operations |
| mzt_admission_lane_refusals_total | full/expired/cancelled/closed, lane-local |
| mzt_http_selected_status_total | All HTTP 429 and 503 responses, including legacy and unrelated 503 |

Each stage counts a decision, not a unique request. A request can pass two stages and fail a third; do not add admitted across stages. Actor admission can precede handler refusal. Native lane refusals count tasks, not HTTP responses. HTTP 503 includes other failures and must not be attributed exclusively to admission. Existing 4xx/5xx counters, logging, alerts and webhook semantics preserved. No new automatic alert thresholds: calibrate on deployment evidence. Counter snapshots contain no keys/identifiers and perform no map scans, network or SQL. No new logs with customer metadata.

## Operator queries (existing internal Prometheus only)

Use the already authorized monitoring access, never expose port 9100 or Prometheus publicly. No arbitrary PromQL support added to Operations Center.

    mzt_admission_policy_enabled
    sum by (job,stage,outcome) (increase(mzt_admission_read_decisions_total{outcome!="admitted"}[5m]))
    sum by (job,lane,reason) (increase(mzt_admission_lane_refusals_total[5m]))
    sum by (job,status) (increase(mzt_http_selected_status_total[5m]))
    mzt_admission_lane_active / (mzt_admission_lane_limit > 0)
    mzt_admission_read_bucket_keys / (mzt_admission_read_bucket_limit > 0)

Interpretation: actor quota with spare capacity suggests individual request pacing; source quota may indicate shared NAT or noisy clients; aggregate quota indicates selected read admission rate; key capacity indicates store pressure, not CPU; lane full indicates active work saturation, not a diagnosis of database/CPU cause. Compare against existing CPU, database connection and latency metrics. Low scrape frequency can miss short active peaks; rejection counters remain visible. No automatic tuning or configuration change based on these readings alone.

## Tests and remaining gates

Fixed cardinality and disabled/enabled schema unit test; actual HTTP status counters including original legacy aggregate contract; existing configured public real-app fixture asserts exact stage counts, actor keys, HTTP 429, no raw token/user/IP, repeated scrape stability; actual held handler fixture asserts busy/rejection/recovery metrics; native startup lane test asserts busy/recovered counters. Existing test-only metrics callback is forbidden outside test environment, no new route. All prior checks preserved, no new error codes. CI pending. Need RLP-05 enabled deployment trials (Single/Core and Split through real proxies), actual scrape validation, overhead measurement, signed upgrade/recovery. Remaining full-service/DB/worker/external limits, sustained load and cross-tab recovery must not be called complete; RM-06 separately deferred. No merge/release.
