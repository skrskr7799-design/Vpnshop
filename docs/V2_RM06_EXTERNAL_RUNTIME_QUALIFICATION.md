# RM-06 · External Runtime Qualification

Owner decision for OC-01. Development may proceed while external qualification remains open. The [RM-05 record](V2_RM05_INTEGRATED_RUNTIME_ACCEPTANCE.md) remains unchanged, including all FAIL and INCOMPLETE verdicts. This deferral grants no release approval.

Retain the [frozen gate values](V2_RM05_INTEGRATED_RUNTIME_ACCEPTANCE.md#gates-frozen-before-rm-05-comparisons), stop criteria, datasets, matched comparisons and original seven-phase timeline. Requalify the exact intended build and record SHA, images and topology.

- Run 21,600 continuous seconds each for Single and Split with a common 2 vCPU / 4 GiB cap per application host and a separately measured Edge. Include ingress, PostgreSQL, backup and monitoring. No simultaneous competing runs, forced GC, data resets between phases or simulated duration.
- Recheck long-run memory, immediate recovery PSS and serial API p99. Preserve the failed numerical repeatability gate until reproduced and resolved.
- Complete every open RM-05 B–E cell, including external capacity, correlated metrics, concurrent faults, interrupted dispatch, provider faults, mail variants, multi-tab offline identity and financial replay, restore and operational RTO/RPO. Keep credentials and traffic synthetic.
- Separately require a verified upgrade of the **signed published v2.6.7 distribution** before release, including image and bundle attestation, backup confirmation, interruption and recovery on both topologies. A lab schema replay cannot close this gate.

## Owner scheduling decision · 2026-12-23

Owner explicitly reconfirmed that the full external load qualification is deferred until a later phase, rather than extending the current release-preparation cycle for a low-load installation. RM-06 remains OPEN / INCOMPLETE; the original FAIL verdicts, numerical budgets, datasets, topology, stop criteria and six-hour durations are not relaxed or relabeled. Revisit before scaling or claiming qualified capacity. Keep this item in the release checklist and future roadmap. This is a scheduling decision, not proof of capacity, not authorization to merge, and not acceptance of a failed upgrade.

The signed-distribution upgrade gate remains separate and mandatory before release: verify the actual published v2.6.7 artifacts and attestations, test the intended candidate with verified backup and interruption/recovery on both supported topologies. The green Deployment run 51246643714 on 03eb887f skipped the published patch update/rollback matrix; no PASS is inferred. The prior attestation-access blocker remains open until a trusted verification succeeds. No unsigned bypass.
