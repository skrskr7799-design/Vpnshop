# MF-05G — Final Acceptance (release candidate)

## Scope and decision

Owner on 2026-12-07 approved final acceptance now, merge to main and protected publication after green, then live owner review; defer MF-05F Icon Audit and Atelier integration because owner already prepared replacement mapping and protected exclusions. No icon substitutions in this release. Proposed release v2.2.0 MZT Foundation; latest published predecessor v2.1.3 at d631d03b0c0b4c43f9e80910e49be4b13bf851f9. Before final documentation commit, work/mzt-foundation f0e591a9b48617d2d7a26d44f5d6230631ce0acb was 93 ahead/0 behind main, 152 changed files. No tag v2.2.0 found at preparation time.

## Accepted automated work

MF-01 error semantics, MF-02 geometry/action/confirmation, MF-03 formatting, MF-04 identity/records, MF-05B fields, MF-05C empty, MF-05D loading and MF-05E diagnostics have automated technical evidence. See [Foundation history](MZT_FOUNDATION.md).

E2 evidence on f0e591a9b48617d2d7a26d44f5d6230631ce0acb: [CI 47850506508](https://github.com/skrskr7799-design/Vpnshop/actions/runs/47850506508).
- Unit: shared 58, UI 222, admin 64, API 110, web 49 (503 total); API contract and PostgreSQL integration passed separately.
- 410 web + 410 admin viewport checks, 0 PNG in ordinary work-branch mode.
- Geometry: 141 source files, 124 radius declarations, 0 violations.
- Vite eager entry gzip: web 153.55 kB, admin 139.69 kB. Web budget 153600 bytes unchanged.
- Median Chromium LCP / CLS: web login 1560ms/.0139; OAuth 1560ms/.0075; dashboard 2220ms/.0016; admin login 1496ms/.0009; dashboard 2176ms/.0000.
- Real list refresh lifecycle, permission denial and recovery, reviewed diagnostic facts and hidden DOM redaction passed.

## Final candidate gate

This documentation-only commit requests [visual-qa] in the commit message, enabling full existing screenshot capture while retaining all 820+ responsive checks, geometry/action/record/field/format/error guards, lint/typecheck/build, unit, API contract, migrations/PostgreSQL, browser and performance budgets. Do not weaken or skip failing checks. Require completed successful Toolchain CI on the actual candidate SHA; record run and artifact when available. Screenshot generation is not equivalent to manual pixel review. No new runtime edits, package dependencies, lockfile, migrations, deployment settings or icon substitutions in this pass.

## Cumulative release compatibility

Diff against predecessor includes apps/api/src/modules/admin/commands.ts and its integration test: narrow POST command-receipts route for routine tariff publication/scheduling/update receipt lookup with current permission/session check, rate limit, original fingerprint and same actor/operation/target/key scope; returns SUCCEEDED or NOT_CONFIRMED, never executes the command. No migrations, schema or lockfile changes in comparison. Mixed-version Core/Edge not independently verified; use coordinated rollout. No reverse rollback compatibility declaration without separate evidence.

## Release order and outstanding gates

1. Exact final work SHA green, full indexed visual artifact generated.
2. Owner-authorized merge to main, verify resulting exact main SHA and CI. No merge if main advances unexpectedly or conflicts.
3. Dispatch protected Publish authorized VPNShop release workflow using v2.2.0, previous v2.1.3 and checked-in notes JSON. Owner approves protected release-registry environment as required; do not manually bypass release flow or create an ad hoc tag. Verify release workflow, attestations and published assets.
4. Owner installs and reviews UI on real devices (including Safari/iPhone), real enabled integrations and existing deployment topology. Physical-device/manual review and external commercial gates remain unverified; no claims of production safety from fixtures alone.
5. Separate Atelier integration using owner-prepared mapping, protected brand and functional graphics exclusions, new branch and acceptance.

No production deployment in this pass. See [release process](../RELEASE_PROCESS.md) and [release acceptance](../release-acceptance.md).
