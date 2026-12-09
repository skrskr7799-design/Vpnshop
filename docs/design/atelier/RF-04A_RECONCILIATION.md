# RF-04A — Atelier intake and source reconciliation

- Approved historical master: `8099350d506a5ac351517cdf9bd3f5ae1602d766`, 204 unique decisions / 95 named components (including reserves and motifs).
- Current inspected HEAD: `fc9d40259bac69de37bd60a5dda28af7168d8588` (4 ahead, 0 behind work/live-refinement at intake).
- SDK: private 1.0.0, vendored archive, exact SHA256 checked in successful Toolchain CI 48238446984 at 771b9ba087e6ca9055ce8c88f153a42aca706813. Current HEAD has four doc-only changes after this run. No token, no dynamic registry imports in the new adapter. Dockerfile inspected; final image contents and deployment CI not independently accepted here.
- Source-tree comparison: 122 -> 129 production .ts/.tsx files under apps/web/src, apps/admin/src and packages/ui/src (excluding .test.* and /assets/). 16 changed, 7 added, 0 removed. This is a blob comparison, not a full callsite/AST audit. Original map stays verbatim.

## A01 navigation — reconciled route registry and new shell contexts

| IDs | Current location / outcome | Intended named component |
|---|---|---|
| C01 | account.tsx: /account, desktop / quick / expanded | DashboardIcon |
| C02 | /account/plans, desktop / expanded | TagIcon |
| C03 | /account/subscription, desktop / quick / expanded | SubscriptionIcon |
| C04 | /account/connect, desktop / expanded / new header Quick Connect | VpnIcon |
| C05 | /account/orders, desktop / expanded | ReceiptIcon |
| C06 | /account/support, desktop / quick / expanded | HeadsetIcon |
| C07 | /account/security, desktop / expanded | UserIcon |
| C08 | header / desktop heading notice / expanded /account/notices | BellIcon |
| C09 | authenticated exit, desktop / expanded; name selection retains original action | LogOutIcon |
| C10 | former mobile burger removed | RETIRED in migrated shell; no MenuIcon introduction |
| A01 | AdminWorkspace.tsx: / | DashboardIcon |
| A02 | /users | UsersIcon |
| A03 | /orders | ReceiptIcon |
| A04 | /payments | WalletIcon |
| A05 | /subscriptions | SubscriptionIcon |
| A06 | /plans | TagIcon |
| A07 | /support | HeadsetIcon |
| A08 | /segments | UsersGroupIcon |
| A09 | /operations | ServerIcon |
| A10 | /jobs | QueueIcon |
| A11 | /audit | LogListIcon |
| A12 | /staff | UserCogIcon |
| A13 | /security | SessionIcon |
| A14 | existing search trigger and submit | SearchIcon (A14/S06) |
| A15 | NotificationCenter trigger | BellIcon |
| A16 | authenticated exit, desktop / expanded | LogOutIcon |
| A17 | former mobile burger removed | RETIRED in migrated shell; no MenuIcon introduction |
| T01–T07 | customerTabs current seven contexts still present | Approved T01–T07 retained; separate capsule pass required |

Admin desktop and Deck share permission-filtered groups. Customer desktop and Deck share navigation registry. The new header Quick Connect is the same route as C04; no key/credential or QR behavior. New Deck glyphs: MoreHorizontalIcon (S05) and XIcon (S01) for the existing morph slots; preserve the morph timing, geometry and focus. Admin profile local time: propose ClockIcon, ordinary time context, not an execution status. ReadListToolbar new refresh/back/forward/creation: map S13/S03/S02/S10, preserving LivingRefresh artwork and existing action/permission behavior. These extensions are context proposals or reuse of approved semantics, not an implementation or visual acceptance.

## Implementation constraints

- Prefer explicit named SDK imports, with one contextual route component per navigation destination. Do not map legacy 'layers', 'users', 'support', 'pulse', 'receipt', 'connect' globally. New Deck consumes the same route definition as desktop; avoid a second registry or a full SDK dynamic registry. Maintain current IconName compatibility until other consumers are reconciled. No business logic, route changes, or new dependencies.
- Preserve all source guards. scripts/audit-records.mjs hashes the exact customerTabs configuration, shared Tabs implementation, selected customer tab source and other capsule sections, plus AuthModeCapsule. The T01–T07 migration and K09 capsule icon require an explicit reviewed icon-only change, with independently verified updated guard baseline if needed. No weakening or blanket regeneration. Keep protected geometry, focus and behavior unchanged.
- Keep original MZT brand, labyrinth, chronograph, Genesis, hourglass animations, actual QR, platform composites, favicon/PWA, OAuth brands, illustrations, LivingRefresh and listed exceptions. Passkey-only fingerprint. Reserve rows S11/S21/E08 must not introduce new UI. No color or optical-size changes.
- A01 first scope: navigation shells and new Deck controls, leaving protected tab capsules for separate pass. Then A02–A08 reconcile every live callsite, dynamic icon registry, raw SVG, and compositions; record new/retired/protected/unresolved decisions, inspect exact SDK exports, render actual before/after geometry, verify builds and bundle delta. Current inspection is not exhaustive: other changed files, unchanged files with unlisted uses, and runtime conditions still require review. No replacements executed by RF-04A.

## Acceptance baseline

CI 48238446984: 515 unit / 10 contract / 287 DB integration tests, 410 web + 650 admin viewport checks; both touch captures and Quick Connect green. Dashboard JS reported by CI: web 199586 bytes, admin 209585 bytes; median LCP 2652/2352ms; CLS 0.0000/0.0071. Not gzip figures. No screenshots in baseline; final screenshot, physical Safari/WebKit and image/deployment verification pending. No public archive/source or public image layer publication. No merge until owner approval.

## A01 shell implementation candidate

C01–C09 and A01–A16 now implemented via explicit named components in shell route registries and controls; two retired burgers remain absent. Shared Deck More/Close and local time extensions implemented. T01–T07 deferred for separate protected capsule source review; no guard changes. Existing legacy IconName support remains for other groups. Fast CI and visual evidence pending; first full workflow-infrastructure acceptance also pending. No release/merge.

A01 shell green: CI 48242548393, 406 unit tests, 81s runner elapsed, 433 deck frames / 0px drift. Artifact 16255855136 available; screenshots not independently inspected. All emitted JS raw/gzip: web 705812/231681, admin 737658/217870. T01–T07 now implemented as contextual named glyphs in protected capsule slots, with exact two reviewed fingerprints updated (other guards unchanged). Full CI required for this guard/test change. All 32 active A01 decisions implemented, two retired, final acceptance pending.
