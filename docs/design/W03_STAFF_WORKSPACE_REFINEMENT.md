# Wave 03 — Staff Workspace Refinement

Owner evidence: seven mobile screenshots of staff profile, TOTP recovery, staff keys, invitations, archive confirmation, deactivated staff and archive list. Scope replaces the tentative commerce wave; no backend redesign.

## Baseline

Wave 02 automatic acceptance: [Toolchain CI 49452717685](https://github.com/skrskr7799-design/Vpnshop/actions/runs/49452717685) at 25bde9111eac20d1da669dedfdbbe6d8a3fc5f1e. 1297 tests, 1250 responsive checks, 777 PNG (264 web + 486 admin + 21 form ends + 6 expanded sessions), 31/31 protected originals. Manual screenshot inspection and physical Safari remain independent gates.

## W03-01 — Source audit (completed)

| Surface | Existing primitives | Confirmed issue / decision |
| --- | --- | --- |
| Staff profile | Identity, Facts, shared navigation link, group Disclosure | Preserve signature identity; naked flex-wrap links need coherent route group. |
| TOTP recovery | List/Table with compact mobile records; Action | Per-request plain div has no action spacing; detached commands need association with exact row. Preserve canApprove and PENDING predicates. |
| Staff keys | List/Table; Action | Own StaffPasskeys already uses shared RecordCard/Facts; review reuse for managed keys. Separate per-key commands from bulk revoke; preserve exact keyId and version. |
| Invitations | List/Table; Action | Per-row command detached; preserve ACTIVE predicate and expiry version. |
| Archive confirmation | Action, SecureConfirmationDialog, SecurePanel, LivingActionButton | Existing common component; inspect density and contextual review, not another dialog. |
| Deactivated staff | StaffActions and staff lifecycle registry | Server transition confirmed: DEACTIVATED can archive or restore with temporary password; ARCHIVED can unarchive to DEACTIVATED without access. Not a state bug. Explain consequences without changing command policy. |
| Archive list | StaffList, shared List/Table/toolbar | ARCHIVED is real query filter; invitations link is a route, not heading. Make mode explicit. |

Contour audit: existing Button/LivingActionButton default is centralized; action Disclosure still has old colored surface. Review a shared full-width semantic trigger appearance separately; do not change compact icons, group/info/row variants, protected style.css or impact classification. Screenshots alone cannot prove whether a confirmation button is from the current build.

## Plan and gates

- W03-02A: profile route group, staff list/archive/invitation navigation and immediate TOTP spacing. Existing navigation-link and existing list navigation styling, ActionRail hybrid disclosures. Preserve route destinations, permissions, filter/query behavior and native links.
- W03-02B: record composition for managed keys, invitations and reset requests. Audit existing RecordCard/List/Facts/Reference and Table first; associate row-specific actions with exact targets, preserve desktop/mobile data and pagination, empty/read denied/stale semantics and unavailable passkey capability. Separate bulk actions, no mutation from stale data. Do not weaken existing list-action matrix.
- W03-03A: lifecycle and protected confirmation review. Clearly distinguish archive, unarchive without access, restore with temporary password. Preserve existing version, proof, reasons, request body, recovery behavior and RBAC. Review shared Contour for action Disclosure separately before broad rollout; maintain compact exception.
- W03-03B: targeted cross-screen consistency audit for similar detached actions and spacing; avoid unrelated changes.
- W03-04: full acceptance (unit/contract/DB/browser, 320–1920, 44px targets, role-negative, stale/denied, exact targets, no new error gaps, unchanged budgets and protected originals, full PNG). Manual visual review and physical Safari tracked separately.

## W03-02A candidate

Use the existing native shared navigation-link in an administrative related-route layout (same icons from Atelier, explicit heading and full-width rows on narrow screens); reuse existing customer/finance list navigation surface with distinct active archive/invitations links. List archive heading derives from the actual status filter, not a new route or filter. Existing TOTP Actions are composed in the shared hybrid disclosure rail, with no changes to predicates or payload. Expanded visual matrix asserts route roles/targets, selected context, archive heading and spacing. No source guard relaxation, backend, dependencies, protected assets, main or release changes. CI pending.
