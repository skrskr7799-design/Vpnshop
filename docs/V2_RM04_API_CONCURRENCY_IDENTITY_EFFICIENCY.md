# RM-04 · API, concurrency and identity efficiency

Reviewed baseline 9b310728cf9aa369eecffbab653ed4954ffd1bc1 on PR 31. All studies use disposable data. No production traffic.

## Gates recorded before implementation

Three independent baseline runs of the API fixture using 400 completed requests per closed mix. Envelopes below round the worst of those three run-level values outward. Compare the candidate median to these limits, disclose individual outliers. Investigate deteriorating tails even if throughput improves. The maximum of 30 route timings is not a reliable p99. Mixed requests cover customer identity, subscription and unread plus staff self and customer detail.

| Concurrent | Baseline median p95/p99 ms | Max allowed median p95/p99 | Minimum completions/s |
|---|---|---|---|
|1|17.11/21.99|19/23|120|
|10|96.35/125.37|108/131|200|
|50|387.77/402.21|449/474|215|
|200|1235.42/1261.15|1389/1412|235|
|1 after overload|16.72/17.25|20/22|120|

Check end-of-recovery process PSS against observed high 359 MiB (investigation threshold 360). No failed responses on the fixed-work read mix. Keep the fixture arrival limiter at 25 and report missed starts separately. Baseline sequential SQL counts customer me 4, subscription 20, staff me 5. Require a reduction in per-request round trips or measured cost for every selected change. Preserve all freshness checks and all guarded transactions. No latency promise for external HTTP.

SQL control from RM-01 stays below 5/3/3 ms for 50k assignment/claim and 250k observation view. The new 100k monitoring control took 2345 ms regular and 17 ms slow. Three seconds artificial stall delayed every waiter for 3005 ms. Target a bounded report within 1 s for a stalled slow group and allow 4 s for the regular group at 100k, within the existing 10 s scrape timeout. Do not classify a timed-out group as successful. No more than one acquisition per group including timeout recovery.
