# RM-06 · External Runtime Qualification

Owner decision for OC-01. Development may proceed while external qualification remains open. The [RM-05 record](V2_RM05_INTEGRATED_RUNTIME_ACCEPTANCE.md) remains unchanged, including all FAIL and INCOMPLETE verdicts. This deferral grants no release approval.

Retain the [frozen gate values](V2_RM05_INTEGRATED_RUNTIME_ACCEPTANCE.md#gates-frozen-before-rm-05-comparisons), stop criteria, datasets, matched comparisons and original seven-phase timeline. Requalify the exact intended build and record SHA, images and topology.

- Run 21,600 continuous seconds each for Single and Split with a common 2 vCPU / 4 GiB cap per application host and a separately measured Edge. Include ingress, PostgreSQL, backup and monitoring. No simultaneous competing runs, forced GC, data resets between phases or simulated duration.
- Recheck long-run memory, immediate recovery PSS and serial API p99. Preserve the failed numerical repeatability gate until reproduced and resolved.
- Complete every open RM-05 B–E cell, including external capacity, correlated metrics, concurrent faults, interrupted dispatch, provider faults, mail variants, multi-tab offline identity and financial replay, restore and operational RTO/RPO. Keep credentials and traffic synthetic.
- Separately require a verified upgrade of the **signed published v2.6.7 distribution** before release, including image and bundle attestation, backup confirmation, interruption and recovery on both topologies. A lab schema replay cannot close this gate.
