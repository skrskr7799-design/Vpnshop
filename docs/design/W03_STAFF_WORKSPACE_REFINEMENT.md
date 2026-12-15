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

## W03-02B candidate

W03-02A accepted on green [49464184921](https://github.com/skrskr7799-design/Vpnshop/actions/runs/49464184921) at 1daf4fb5b6777e2c2ce3c1ae8a95319fadf90ca4. Owner requests no PNG collection on intermediate passes; keep all ordinary browser, unit, contract and integration checks. Full PNG at W03-04.

Reuse RecordList, RecordCard, Facts (shared RecordFacts/Reference adapter), existing Status registry, SecuritySymbol, Action and ActionRail. Managed keys use the same biometric reference as own keys; keep full technical IDs, dates and original authorization and exact command titles/payload/versions. Record-local disclosure actions occupy the shared action slot, bulk key revoke is a separate sibling section. List supplies current read availability to custom renderers; stale data stays readable without mutation actions; denied/disabled reads retain existing List handling. All three lists now show cards at desktop as well as mobile, with no data fields removed. Two distinct synthetic rows per list verify association and closed/consumed action exclusion; keep all original viewport and toolbar assertions. No protected styles, backend, dependency, workflow, budget or main changes. CI pending.

## W03-03A candidate

W03-02B accepted on [Toolchain CI 49467684199](https://github.com/skrskr7799-design/Vpnshop/actions/runs/49467684199) at 5723b62bb6f3941421e75e7849e3924aed3d0795. Extend the existing default Contour to full semantic Disclosure action triggers using the same surface, ink, outline and semantic glyph roles. Compact icon-only and non-action variants retain existing presentation. Scope color to the trigger and its glyph, not descendants; forced-colors support preserved. Protected style.css unchanged.

Staff lifecycle copy follows server transition and closeAuthority: archive remains access-closed; unarchive returns to deactivated without access; restore enables sign-in with a new 24-hour temporary password, not old sessions. Existing Action and SecureConfirmationDialog display future state, reason and consequences rather than generic changes; no password in review. Existing command severity, permissions, request payload/version, optional/required reason, proof, execution and recovery untouched. Add unit and computed style regression, expanded browser lifecycle fixtures and confirmation checks (including no mutation or proof at preview). PNG capture off for intermediate CI. No main merge, dependency or API changes. CI pending.

## W03-03B candidate

W03-03A accepted on [Toolchain CI 49470671551](https://github.com/skrskr7799-design/Vpnshop/actions/runs/49470671551) at f26589555abeefd2fc5db922b184d4959a264c36. Cross-screen source audit: managed customer keys had the same detached row actions as managed staff keys; registration requests used detached action sections; all three administrative session renderers ignored the shared List read-availability input. Reuse a single managed-key presentation for both subjects, retain each command target/version/payload and the customer-only bulk action even with no visible current-domain keys or disabled current-domain capability (existing cross-domain behavior). Registration requests use RecordCard/List/Facts and contextual status, with their existing approval/verification/cancellation forms inside each record. Keep their existing command titles, exact policy and empty semantics. Gate own/customer/staff session actions on List read availability. Extend guards and browser QA for stale/denied/empty/disabled paths and associated records. No PNG collection.

Other detached operations found: panel inventory history/findings, refund approvals and offer retirement. Leave these for dedicated operations/commerce review because their existing preview, permission, polling and retained-command contracts differ; do not change protected tariff or financial flows during staff refinement. Existing related navigation links in customer security are already explicit full secondary buttons; no need to redesign them. No backend, protected styles, dependency, budget or main changes. CI pending.

## W03-04 — Final acceptance candidate

W03-03B accepted on [Toolchain CI 49478622215](https://github.com/skrskr7799-design/Vpnshop/actions/runs/49478622215) at a2e859beb80afa0803fa717f4e611ca748a8f73f. Verified job log: 774 unit tests (65 shared + 115 API + 390 UI + 142 admin + 62 web), 65 API contract and 460 PostgreSQL integration tests, 1299 total. 440 web + 830 admin viewport checks (1270 total); all action/record/geometry/format guards passed, 31/31 protected originals, six protected format blobs + hero unchanged, zero new error gaps and zero unclassified error sites (eight previously classified exclusions). W03-03B managed-key empty/disabled/stale/denied and session stale/denied browser tests passed.

Entry gzip bytes: admin CSS 25728 / 28672; web CSS 17638 / 25600; admin JS 143248 / 153600; web JS 135059 / 153600. Compared with Wave 02 baseline: +186, +76, +37, +33 bytes respectively. Web login/OAuth/dashboard median LCP 1616/1636/2396 ms, CLS .0138/.0074/.0000; admin login/dashboard 1512/2368 ms, CLS .0228/.0072. These are CI fixture measurements, not field performance.

Wave 03 application scope: coherent staff related routes and archive mode, shared record-local managed keys/invitations/TOTP/registration actions, centralized semantic Disclosure Contour, explicit lifecycle review with existing proof, stale session action suppression. No changes to API/backend, authorization policy, protected originals or budget ceilings.

Final candidate only adds explicit screenshot evidence assertions for the two new lifecycle confirmation routes and registration records, plus nine form-end captures for archive/restore/unarchive at 320/390/1440px using the existing captureEnd path. Existing full matrix remains. Opt in to PNG collection via [visual-qa], without changing workflow or application code. Final candidate CI, manual visual review and physical Safari remain separate gates. Do not merge main or release without owner approval.

Deferred to dedicated later waves: inventory runs/findings, refund approvals and offer retirement.
