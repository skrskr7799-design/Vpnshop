# MZT V5 design lock — VPNShop v2.0.3

Status: **RESTORATION AUDIT / P06 PAUSED**. Owner approved preserving existing v2.0.3 and comparing prior accepted implementations before selective visual restoration. This lock is a guardrail, not a declaration of pixel-perfect acceptance. No rollback, main merge, deployment, release or new product work. Do not resume P06/P07/P08 implementation until the restoration findings have been reviewed.

## 1. Immutable comparison checkpoints

| Commit | Role | Evidence |
|---|---|---|
| 2168d13bd806760aeddd44802ce94074267892c1 | Actual P01-D shared forms, metrics and observation implementation | Follow-up c67fe97 passed |
| c67fe97295c179512d78363e30366dfe92af3abe | P01-A–D shared unification, green | [CI 47120827414](https://github.com/skrskr7799-design/Vpnshop/actions/runs/47120827414), [full visual archive](https://github.com/skrskr7799-design/Vpnshop/actions/runs/47120827414/artifacts/15731628407) |
| cdca87ce08d187ce9594ebf556498866eda36106 | P02 shell + P01, green; earliest complete mobile/desktop comparison baseline | [CI 47124525019](https://github.com/skrskr7799-design/Vpnshop/actions/runs/47124525019), [372 PNG screenshots](https://github.com/skrskr7799-design/Vpnshop/actions/runs/47124525019/artifacts/15732548167) |
| 40a56e23c201d6315629aed34dce514b71806609 | P03 storefront profile, connection, notices and logout fixes | Preserve functional changes, compare presentation |
| f342e47b3e0303207b1f2291a46fcd373c988c3d | P04 support, green | [CI 47144082444](https://github.com/skrskr7799-design/Vpnshop/actions/runs/47144082444) |
| 692d9af8094cc26de93205b704ae448e74307458 | P05 staff/audit/security, green; last green pre-P06 checkpoint | [CI 47153874893](https://github.com/skrskr7799-design/Vpnshop/actions/runs/47153874893) |
| f0e738942caacdbd289cf1736ce1d7984a25cbf7 | Frozen current source, P06-A | [CI 47157837940](https://github.com/skrskr7799-design/Vpnshop/actions/runs/47157837940) failed at Chromium DevTools startup, not a proven application regression |
 
Frozen branch: `archive/v2.0.3-before-design-audit`. Working branch: `work/v2.0.3-quality-polish`. Isolated comparison branch: `work/v2.0.3-design-audit` (full screenshot mode only; no deployment). Full prior conversation including all owner screenshots and exact chat-cutoff SHA could not be recovered; the supplied screenshot is a chat concept and corroborates P01-D states, not a screenshot of the running application. The mounted earlier chat excerpt records v2.0.2 POLISH-01, not a complete v2.0.3 transcript. Do not claim every checkpoint is owner-approved pixel by pixel.

## 2. Locked shared primitives and scope

Use existing `packages/ui/src/index.tsx`, `packages/ui/src/style.css`, `packages/ui/src/icons.tsx`, original assets and current tokens. Original Master/Wordmark/Assembly, labyrinth, subdued violet/graphite, typography, existing selectively clipped outer cards, chronograph, approved desktop/tablet navigation and left floating mobile sidebar stay. No alternate brand or wholesale redesign. Reference `docs/design/references/mzt-fluid-no-js.html` is selectively approved direction, not runtime UI; exclude Fluid Empty State artwork. Existing contextual empty-state component remains valid.

| Primitive | Reference / lock |
|---|---|
| StatusIndicator / Badge | 21c55cd through c67fe97; Signal bare default, Soft capsule for selected contexts. No new decorative tones. |
| Switch / Checkbox | 21c55cd through c67fe97; native controls, fixed horizontal track, 20px checkbox, 44px hit area, actual semantics. |
| Conversation / ConversationMessage / Timeline / TimelineEntry / ActionRail | aa766ca; f342e47 adds approved private variation and date separator. Keep existing operator structure, accessible timestamps, no invented online/read state. |
| DataListHeader / DataTable / EventLog / EventLogEntry / Feedback / Disclosure | e776cf4 and 4cb7ef6; compact rows, loaded-page count, details behind deliberate reveal, no raw success payloads. |
| FormField / MetricCard / ObservationStatus | 2168d13 and c67fe97. Disabled neutral, FRESH green, STALE amber, UNAVAILABLE red, unknown neutral; time reflects server observation; exact reason accessible. |
| MobileSidebar | cdca87c, preserve left floating inset, existing dock and desktop/tablet sidebar. |
| EmptyState | Existing primitive, P03 contextual icon parameter; no new collection. |

Owner clarification (2026-12-04): corner cuts are SELECTIVE, not mandatory on outer cards or lists. All required cuts are already in place. Preserve existing intentional rounded surfaces, including the compact support list. Do not add new cuts or convert rounded cards solely for visual uniformity. No replacing approved components simply to make everything look alike. Applying an existing primitive on another screen is not redesign. Any proposed visual deviation must name the actual defect, reference source and screenshot, compare current and reference on comparable data/viewports, and record owner decision.

## 3. Source audit results (cdca87c -> f0e7389)

Compared Git tree blobs and source, not just documentation: original asset files and reference HTML unchanged. Shared UI index diff limited to optional contextual EmptyState icon, optional private Conversation variant and ConversationDay; shared CSS adds five lines for conversation/day geometry, removes none. All four Remnawave status branches and Freshness are byte-identical from c67fe97 to current. Admin global CSS gained 92 lines, removed zero relative to cdca87c; account CSS gained 45, removed zero. App-specific layout additions can still override shared styles; unchanged shared files do not prove unchanged screenshots. The historical P02 artifact was downloaded and inspected: actual admin dashboard, audit, staff, security, orders, plans, support, fulfillment and operations screens exist. Screenshots use synthetic API data and 320/390/768/1024/1440/1920 widths.

| Review area | Source finding | Restoration decision |
|---|---|---|
| Shared status, controls, form, action, list, feedback, shell | Shared foundations preserved | LOCKED; no rewrite |
| Customer connection/profile/security/notifications | P03 app-local composition, functional logout fix | Compare with reference; preserve verified semantics and logout fix |
| Support both apps | P04 local composer/list/grouping; shared day separator/private geometry | Compare on identical fixture state; retain permissions/reply safety |
| Dashboard | P05-A local overrides on existing compact metrics | Review density and composition against P02; no automatic revert |
| Customers/orders/finance/subscriptions/tariffs | P05 entity hierarchy + real data and workflow improvements | Preserve money precision, payment-attempt columns, stable codes, actual search/permissions; compare presentation only |
| Staff/audit/sessions | P05-D layout changes + day grouping, safe device metadata | Review hierarchy and consistency; never restore raw UA or IP; old P02 screenshots show table/UUID session and incomplete audit grouping |
| Services/config/inventory/settings | P06-A replaces service layout with new nested service rows inside outer card, changes settings composition; ObservationStatus/Freshness unchanged | Priority visual review: check redundant nesting and spacing against old card structure; keep neutral disabled semantics, configuration vs observation, exact seconds, access gates. No automatic revert before current images |
| Audiences / language / final acceptance | Original open work | PAUSED |

Current full PNG comparison is pending: work-push CI since P03 intentionally omits screenshot capture while retaining checks. Last successful P05 archive has QA metadata only. A separate comparison branch restores PNG capture only for this run, with existing smoke assertions and test gates; no runtime behavior change. Historical/current fixtures evolved; compare equivalent states and distinguish changed data from visual layout. Prior archive includes screenshots of incomplete workflows, not automatically superior designs.

## 4. Restore gate

1. Freeze source and retain original commits; collect comparable real images (mobile, tablet, desktop, state variants).
2. Review each changed view and identify concrete visual regressions. Do not rewrite locked primitives or automatically prefer old source. Use current component with older visual layout only where supported and agreed. Keep new functional fixes, native validation, RBAC, step-up, reason, idempotency, audit, exact monetary amounts, consent, masked session metadata, Remnawave write boundaries and recovery/backup.
3. Report before/after screen evidence with exact commit, viewport, data/state, diagnosis, proposed narrowly scoped diff; owner reviews material design changes. Test full CI plus real device/Safari later. No invented screenshot or acceptance.
4. Update the implementation register with evidence and remaining tasks; only after design audit approval resume P06. No production deployment or main merge.

Current state: source audit done, historical reference captured, current comparative screenshots and restoration decisions pending. No application files modified by this checkpoint.


## 5. First visual comparison and concrete restoration finding

CI 47162195506 captured all 168 storefront PNGs before admin functional smoke stopped: fixture now used PANEL_DISABLED for both dashboard and operations, while dashboard still deliberately asserted PANEL_UNAVAILABLE. This is a test data mismatch, separate from the initial Chromium startup failure. Both branches now vary the fixture deliberately, preserving red unavailable, amber stale and neutral disabled checks and adding the unavailable operations screenshot; fresh runs pending. No runtime/admin changes in this fixture correction.

Compared actual 390×844 P02 (cdca87c archive 15732548167) and current (ee49e9f archive 15755845186) screenshots for dashboard, connection, subscription, empty subscription, notices, support list/thread and security. Brand, chronograph, clipped outer cards and platform selection preserved. Support list denser and message date grouping clearer; composition review remains, no demonstrated need to revert. Security regression confirmed: legacy .mzt-device-list li three-column grid intended for connection device rows overrides the new login session card layout, causing network prefix to wrap almost character-by-character. Narrow correction: rename login session list class to .mzt-session-list and explicitly set single-column card; leave actual VPN device row styles unchanged. Add browser geometry assertions at 320/390/768/1280 and single-line synthetic prefix. Preserve privacy, account functionality and previous visual decisions. New runtime screenshot after correction remains pending. Admin capture not yet available; do not conclude the admin design review is complete. Isolated audit branch retains pre-correction UI for comparison; working branch has the narrow correction. All P06 feature work remains paused.


## 6. Additional comparison at 320 and 1440 CSS pixels

Reviewed actual historical P02 and current pre-correction screenshots (archives 15732548167 and 15755845186): first-device, delivery-pending and expired subscription at 320px, closed support at 320px, dashboard/connection/support thread/profile at 1440px (profile defect already corrected in 47fe3b8, validation pending). Active/expired hero, chronograph, maze, dock and connection panel remain recognizably MZT; do not revert. Date/remaining-days differences reflect fixture timestamps, not visual regressions. Support thread retains outer cut contour, adds date divider and separate composer; no rollback justified from these views. Concrete divergence: compact support list introduced P04 uses plain 10px rounded outer border, unlike prior cut panels and already approved outer-card geometry. Restore existing shared mz-cut paint layers and mzt-panel outline token on compact list only; preserve semantic ul/li, subject/status/category/reference, unread behavior, pagination, row hit areas and support workflow. Browser assertion checks shared cut class, zero corner radius and actual polygon paint layers. No new design or change to shared CSS. Current post-fix screenshots pending. Admin full screenshot comparison still blocked by running CI; no admin UI changes in this pass. P06 remains paused.


## 7. Owner clarification — selective corner cuts, not universal

Owner explicitly rejected the assumption in §6 that the rounded compact support list was a visual defect. The agreed v2.0.3 design already has all necessary cut corners; no further cut geometry should be added. §6's cut-restoration decision is superseded. Restore the three web files to their exact 47fe3b8 versions (before 2fb427a), retaining the earlier session grid fix and all support functionality; remove only the unneeded cut-specific test. No new contour, no global shared style change. This preference is binding for future MZT reviews, and not an instruction to remove existing approved cuts. Review only evidenced regressions, not consistency for its own sake.


## 8. Admin screenshot comparison — first pass (390 CSS px)

Historical P02 full archive 15732548167 vs current audit archive 15757245471 (3c9aead, run 47164472030), actual browser images, not concepts. Latest archive contains 198 admin PNGs and 168 web PNGs; admin stopped before panel-access-review and not-found because visual readiness expected the technical ID to be visible even after it became a secondary column. Change readiness to visible operation title and retain an exact fixture row ID assertion in afterLoad. Do not alter the UI to satisfy a screenshot harness.

Reviewed 16 paired admin screens: dashboard, operations, staff, security, audit, staff-sessions, support, support-thread, users, orders, payments, plans, subscriptions, fulfillment, panel-inventory, offer-versions. Dashboard retains original composition; staff list prioritizes existing employee over creation; audit day grouping retains existing event geometry; real account session metadata and expiry states are clearer than the old raw table. Keep these, as well as existing tariff/offer and order/subscription improvements. No corner changes. Differences in dates and fixture states do not establish regressions. Operations now nests two rounded service surfaces inside an outer panel; review spacing and density (not geometry uniformity) before any further action. Financial allocation object is verbose in the compact row; support detail metadata pushes conversation down; review these compositions against actual user needs before changing. No automatic rollback.

Concrete CSS defect: admin support unread count stretches to full grid cell width in compact mobile table despite inline-grid. Restore compact intrinsic width and start alignment only; retain semantic count, contrast, existing radius and all row/permission behavior. Add browser width assertion for count 2 (<=36px). No changes to shared primitives or other cards. New verification pending; desktop and remaining screens still to review. P06 paused.


## 9. Owner review and remaining three composition decisions

Owner confirmed that “retain” in §8 refers to the newer RIGHT-hand screenshots, not historic left-hand versions, and agreed to retain those newer screens. Do not roll back or re-review those accepted layouts for style alone. Selective corner rule in §7 remains binding. P06 stays paused. Compared actual P02 cdca87c (artifact 15732548167) and later 3c9aead (artifact 15757245471), at 390×844 and 1440×920, for operations, support-thread and payments. These are historical CI images before later narrow fixes, not images of current head. Remaining proposals, subject to owner visual review: (1) services retain new order and configuration/observation separation, reduce redundant inner borders/padding only, outer shape unchanged; (2) support retain separate reply and status workflows, reduce summary height while keeping customer, reference and status visible and every other field accessible; (3) finances retain new navigation, amount-first hierarchy, actual amounts/currencies, permission and allocation data; make allocation summary compact, exact allocation identifiers still available through existing accessible details. New images verify that nested allocation facts consume extra row height on mobile and desktop; old fixture rendered a string whereas new fixture contains the real allocation object, so not all row-height differences are purely CSS. No runtime changes from this review; do not claim these three proposals approved or implemented. Existing fixes and tests remain intact.


## 10. Owner-approved three composition corrections

Owner approved all three proposals in §9. Both preceding CI runs completed successfully: working 47170229885 (2147715), full visual 47168680730 (2cb70d9). Keep all newer accepted right-hand screens and selective corner cuts. Implement only: (1) service rows use a single divider instead of nested full outline, less padding/gap and no duplicate panel child margin; same outer surface, same observation/configuration and actions; (2) support summary retains reference/status/client/authorized profile link/category/priority visible, responsible operator/update/linked order move into existing details with full ID/createdAt/identities, no changes to reply/status permissions or command flow; (3) finance allocation object uses closed native details (“К заказу” if orderId exists, otherwise “Сведения”), actual null is “Нет распределения”, unknown remains unknown, full original facts and identifiers available on demand. No global geometry or shared primitives changed. Browser tests retain exact monetary checks, assert both allocation states and original ID values, support details and service row outline. New screenshots and CI pending. Separate full capture branch will be generated from the exact post-correction source with only a CI capture override, no extra product work. P06 remains paused until owner reviews actual updated screens.
