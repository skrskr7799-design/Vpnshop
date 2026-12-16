# Wave 05 — Operational Refinement

## Baseline

Wave 04 automated acceptance: [Toolchain CI 49509867579](https://github.com/skrskr7799-design/Vpnshop/actions/runs/49509867579) at 53d191681610ad86956e0fad5d9321c9327d6abb. [Visual artifact](https://github.com/skrskr7799-design/Vpnshop/actions/runs/49509867579/artifacts/16866611211) available. Manual visual inspection and physical Safari remain separate gates. Intermediate PNG collection off.

## W05-01 — Source audit

- Inventory current process already uses shared ProcessingProgress; do not add another progress primitive. The fraction measures scanned records, not accepted profiles. Unknown or invalid total remains indeterminate. Preserve page size/cadence, health/configuration prerequisites, 5-second polling, pause checkbox and the server-authorized cancellation.
- History uses a table with detached adoption actions. GET supplies id, scan status, offset/expectedTotal, matched/unbound/conflicts, timestamps, error, failures, purchasePauseUntil, adoptionAvailable and adoptionQueued. Preserve these facts; latest eligible inventory and queue count are server decisions.
- Findings use a table and detached preview/actions. W05-03 will move each preview/action to its exact finding, with explicit server-provided expiry/paid-right facts, no client computation or automatic approval. Preserve server approval token and recheck path.
- Panel access history, service diagnostics, jobs and settings already use shared contextual Status/Facts and established actions. Audit in W05-04; keep appropriate tables and independent state dimensions.
- API review: inventory.start/cancel use jobs:write; apply/cancel adoption and per-finding adoption use bindings:write. Server uses version 0, exact target ID and revalidation. Cancel adoption preserves accepted profiles. No authorization, polling, backend or contract changes.

## Plan

- W05-01 operational component audit (scoped audit complete).
- W05-02 scan history and row-local adoption commands.
- W05-03 findings and rights-preserving preview.
- W05-04 diagnostic and operational action consistency.
- W05-05 final acceptance and full visual evidence.

## W05-02 candidate

Reuse InventoryScanProgress adapter for current and historical rows, using existing ProcessingProgress and its strict measured fraction. Each history run uses RecordList/Card/Facts with contextual status, matched/unbound/conflicts, adoption queue count, creation time, exact findings link and technical details disclosure. Replace detached adoption groups with row-local ActionRail. No change to target IDs, version, original command titles, context, eligibility, confirmation or permissions. Current cancellation receives stale-read guard; cached rows stay visible on transient failure but history mutation controls are suppressed, denied rows hidden. Keep pagination and polling through List. The old all-fields toolbar is replaced by per-record technical details, not removed data. Findings table unchanged pending W05-03. Browser checks for measured/unknown total, exact association, stale/denied read paths and ten-width geometry; no intermediate PNG. CI pending. No main merge or release.

### W05-02 browser assertion correction

[CI 49530947117](https://github.com/skrskr7799-design/Vpnshop/actions/runs/49530947117) passed through the shared scan progress / unknown-total / recovery checks, then Chromium Runtime.evaluate failed with Object reference chain is too long. The exact findings-link assertion returned a DOM element via returnByValue instead of a boolean. Coerce both link-presence predicates to booleans; preserve exact href and command association checks. Also require the current-process stale marker before attempting cancellation, avoiding a race between read observers. No application, backend, permission, CSS, budget or workflow changes. Full CI pending.

## W05-03 candidate

W05-02 accepted on [Toolchain CI 49533941057](https://github.com/skrskr7799-design/Vpnshop/actions/runs/49533941057) at 6e21b31b3e9a88c3d8799673dd0092e0e235aa3c. Findings now use shared RecordList/Card/Facts, contextual adoption status, exact remote/local IDs, technical details and row-local commands. Null adoption state means no request, not success. Server preview projected with explicit shape checks (valid token, booleans, explicit instants, positive device limit); missing/malformed previews cannot enable confirmation. Shared ImpactPreview and QuietSignal distinguish proposed dates from applied rights and resolvability; no local rights computation. The protected confirmation uses the same presentation, with full target and reason, and keeps the approval token out of visible markup. Approval-key change remounts the old confirmation rather than showing a newer result against an old command; already-dispatched operations remain governed by the server. Preserve exact command names, payload, version 0, permission, eligibility, 5s polling, pagination, server revalidation and existing Action-local recovery scope. Stale rows remain read-only, denied data hidden. Technical details replace global all-fields toggle. Browser fixture covers five findings (ordinary, adopted, resolvable, blocked, malformed), proof preview, token replacement, stale/denied reads, role and ten widths. No backend, RBAC, protected CSS, new Foundation primitive or dependencies. CI pending, no PNG, main untouched.

## W05-04 candidate

W05-03 accepted on [Toolchain CI 49541531849](https://github.com/skrskr7799-design/Vpnshop/actions/runs/49541531849) at 57ee2f5f8eecceeb5a6f3b513ea0ca7358d29ecd. Operational cross-screen audit: retain service observation vs product permissions vs configuration, distinct payment/delivery metrics, jobs and connection history tables, filters, existing polling and server command semantics. Dashboard service facts now reuse serviceDiagnosticFacts allowlist and hide cached/fallback observations on explicit read denial; unknown service names use generic label. Worker/panel observation freshness preserved; payment/delivery metrics unchanged. Customer connection operation now displays the exact active operation (otherwise latest) using shared RecordCard/Facts/Status; recheck stays with that operation, exact actionId, target, version and stale guard unchanged. Job detail uses RecordCard with shared contextual status and all existing non-status facts; recheck is in the action zone with original revision eligibility. No backend, dependency, protected CSS, budgets or RBAC changes. Browser tests for dashboard redaction/denial/recovery, current-vs-historical connection record, current-vs-obsolete job revision, and responsive job record. CI pending; PNG disabled; no main merge.

### W05-04 browser fixture correction

[Toolchain CI 49547084876](https://github.com/skrskr7799-design/Vpnshop/actions/runs/49547084876) passed typecheck, lint, source guards, build and budgets, unit/API contract/PostgreSQL integration tests, and the diagnostic redaction/denial/recovery browser scenario. Admin browser smoke then failed at the mixed connection-operation recheck selector (line 789): the scenario enabled accessMixedFixture without customerPortalFixture, so the customer response had no subscription. Enable the existing customer subscription/binding fixture for this scenario and reset it together with accessMixedFixture before the inventory test. Retain the original active-vs-historical operation assertion and responsive check. No application, backend, RBAC, CSS, dependency, budget or workflow change; PNG collection remains off. Full CI pending.

## W05-05 — Final acceptance candidate

W05-04 accepted on [Toolchain CI 49610306081](https://github.com/skrskr7799-design/Vpnshop/actions/runs/49610306081) at 93fc9e4980ab4916ded57da03c9ff7ad987f073d. Verified job 152777469627: 783 unit (65 shared + 115 API + 390 UI + 151 admin + 62 web), 65 API contract, 460 PostgreSQL integration = 1308 passing tests. 450 web + 850 admin viewport checks = 1300; no intermediate screenshots. Geometry: 166 files, 146 radius declarations, zero violations. 31/31 protected originals; six format blobs + hero unchanged. Error classification: eight existing exclusions, zero unclassified or dynamic unclassified sites. Operational diagnostic, inventory progress/recovery and record browser checks passed.

Entry gzip bytes vs W04: admin CSS 25728 / 28672 (0), web CSS 17638 / 25600 (0), admin JS 143245 / 153600 (+1), web JS 135055 / 153600 (0). CI median LCP web login/OAuth/dashboard 1636/1632/2432 ms, admin login/dashboard 1540/2392 ms; CLS .0138/.0074/.0000/.0228/.0071. These are controlled CI observations, not field measurements.

Final evidence changes only: preserve existing inventory, findings and current job matrix; add operations diagnostic disclosures, dashboard allowlisted observations, exact active connection-operation card, obsolete job without recheck, and protected adoption review (exact finding, paid rights, mandatory password/TOTP, approval-token redaction, no command/proof submission). Reuse synthetic fixtures and reset scenario flags. Require PNGs at 320/390/1440 for eight operational states and adoption confirmation form-end evidence; existing full matrices retained. [visual-qa] enables full PNG collection with unchanged workflow. Final CI, manual PNG review and physical Safari remain distinct gates. No production source, backend, permissions, dependencies, CSS, budget, main or release change. Cross-wave consistency audit follows acceptance.
