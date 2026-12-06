# MF-02A — Geometry audit and contract

Baseline: `d0c6fb0a0eef7d828d57aedc46f166931eea8459`, branch `work/mzt-foundation`. MF-01 final Toolchain CI 47630480891 passed; physical mobile visual acceptance remains open. Owner approved Adaptive Geometry D + Soft Cipher, with exactly 0, 2 (opposite corners), or 4 cuts; no single-cut surface. This document is an implementation contract and migration map, not a change to rendered CSS.

## Approved visual language

| Family | Contract | Default use |
|---|---|---|
| G0 / Base Rounded | no chamfers; size-role radius | normal cards, controls, dense lists, tables, menus and inner dialog sections |
| G2 / Cipher Duo | top-right and bottom-left chamfers with tangent transitions; other two corners rounded | selected hero, customer identity, access and significant confirmation surfaces |
| G4 / Cipher Quad | four equal soft chamfers | signature auth and explicitly selected exceptional brand/security panels |

The diagonal orientation above follows the approved SVG example. G4 must be rare, not the default Card. Do not assign a cut because a state is destructive, unavailable, or pending; geometry is not semantic severity. Keep current palette, brand art, motion, typography and content. Soft Cipher retains a visible straight diagonal with smooth joins (no sharp polygon vertices, no fully curved substitute). Other corner radii follow surface size. Ordinary buttons/fields remain G0; existing capsule, message-tail, circular icon, QR, progress and flush-edge geometry are functional exceptions rather than extra cipher families.

| Role | Existing common radius | Approved target |
|---|---:|---:|
| control | 9px | 12px |
| card | 11px | 14px |
| dialog | 14px | 16px |
| panel | implicit | 16px |
| dense | mixed | 8px |
| chip | mixed | 10px |

Preserve existing capsule geometry until its own reviewed migration. Proposed B-stage starting dimensions (not owner-approved final values): cut envelope 22–27px on large surfaces, smaller 14–18px on compact eligible surfaces; choose fixed CSS-pixel dimensions with a safe size clamp, smooth transitions proportional to cut. Validate at real dimensions before freezing tokens. Tiny or unsupported surfaces degrade to G0; never collapse diagonals into a negative length.

## CSS baseline and source review

Repository tree is non-truncated. All 11 tracked CSS files were opened. A lexical scan of radius declarations, radius custom properties, clip-path, mask properties and --mz-angle returned 113 matches (including non-surface shapes, token definitions and accessibility clips; not a count of components or all CSS geometry). This is a snapshot, not a parser/CI guarantee. Targeted TSX review covered shared Card/Dialog/SignatureScene, web account, commerce, connection, support and security, admin workspace, lists/dashboard and notification/command surfaces; full AST/call-site enumeration remains a migration precondition. Raw class usage and dynamically composed classes must not be missed.

| CSS path | Lexical matches | Review |
|---|---:|---|
| packages/ui/src/style.css | 63 | common tokens, cut painter, controls, dialogs, chat, rails, mobile sheet, special geometry |
| apps/admin/src/styles/global.css | 23 | table/filter geometry, customer hero, compact rows, sessions, support, mobile table exceptions |
| apps/web/src/features/account/account.css | 22 | subscription hero, navigation, device cards, profile/connection tiles, compact lists |
| apps/web/src/components/AuthPage/AuthPage.css | 3 | auth capsule 17/13px; preserve until reviewed |
| apps/web/src/components/Alert/Alert.css | 1 | legacy alert radius; check import/use before removal |
| apps/web/src/components/Spinner/Spinner.css | 1 | circular spinner; preserve |
| apps/web/src/components/OAuthButtons/OAuthButtons.css | 0 | no scan matches |
| apps/web/src/components/PageStatus/PageStatus.css | 0 | no scan matches |
| apps/web/src/styles/global.css | 0 | no scan matches |
| apps/web/src/styles/tokens.css | 0 | aliases --radius-control to --mz-radius; keep a single owner |
| packages/ui/src/status/status.css | 0 | no scan matches; preserve status semantics |

Current painter: shared style.css :is(.mz-cut, .mz-card, .mz-skeleton, .mz-dialog:not(.mz-drawer)) sets transparent border/background and two positioned pseudo-elements; both use hard 8-point polygon. Current cuts: panel/stat 13px, dialog 16px, auth 21px; auth mobile 14px, floating rail 12px, mobile sidebar 13px, customer/subscription hero overrides 21px. Frame and fill are separate inset layers; gradients and forced-colors fallbacks exist. Content is intentionally NOT clipped. G0 must stop inheriting this universal cut. Review pseudo-element ownership, stacking and fill/outline overrides; do not simply add border-radius to polygon.

## Migration map (C-stage candidates, screen review before freeze)

| Surface / existing hook | Target | Notes |
|---|---|---|
| shared Card / .mz-card; MetricCard / .mz-metric | G0 card/dense | explicit opt-in for heroes; raw section class uses included |
| Skeleton / EmptyState / ErrorSignal block | G0 | preserve MF-01 neutral fill, semantics and layout; skeleton should match host footprint when appropriate |
| shared Button, Input, Select, Textarea, Tabs | G0 control | preserve 44px minimum target and focus |
| shared Dialog / ConfirmDialog | G0 dialog, G2 for significant confirmations | no new auth decisions; preserve native dialog, focus and backdrop |
| SignatureScene / .mz-signature-panel | G4 panel | web/admin shared auth, preserve brand gradient and mobile sizing |
| .mzt-rail, .sidebar, .mz-floating-rail | G2 panel candidate (owner delegated choice) | floating desktop rail: two soft opposite cuts; preserve sticky navigation, blur and overlay; attached mobile drawer stays G0 |
| mobile sidebar / .mz-drawer / .mz-section-capsule-sheet | G0 functional edge | keep viewport attachment, safe area and scroll; no automatic chamfers |
| web subscription hero / .mzt-subscription-summary and connection hero | G2 candidate | identify hero variants vs ordinary connection/overview cards |
| web .mzt-account-identity | G2 candidate | ordinary profile preferences, security inner panels, devices G0 |
| web commerce/support/connection panels | G0 | checkout or critical access confirmation G2 candidate |
| admin .customer-summary | G2 candidate | inner account tabs/record details G0 |
| admin dashboard metric/service/conversion/support cards | G0 | optional exceptional signature panel G4 only after review |
| admin .table-scroll--records / .filters / .admin-record-search | G0 dense/control | remove unnecessary cut; preserve responsive table scroll |
| admin .admin-support-summary / conversation | G2 summary candidate, G0 conversation | preserve message tails and composer |
| admin command-confirm and step-up | G2 candidate for significant dialog | no geometry-controlled authorization |
| admin NotificationCenter and command palette | G0 dialog | compact ordinary utility, maintain anchoring |
| QR, status dots, spinners, progress, capsules, chat tails, sr-only clips | preserve functional geometry | never confuse clip-path: inset(50%) with a surface cut |

## MF-02B implementation gates

Single UI owner for size and shape tokens; retain compatibility aliases during migration. Prefer extending existing Card/Dialog API plus reusable class/data-attribute contract for semantic section/form/aside elements, not introducing mandatory Surface wrappers. Proposed geometry names rounded / cipher-duo / cipher-quad; one shared contour implementation, no per-card SVG. Compare responsive CSS/SVG paint approaches in a browser lab; no specific technology frozen until verified. Keep diagonal straight and tangent at both ends. Outer and inner geometry must agree at 1px outline, including gradients, transparent fill, fractional DPR and resizing. Apply only to decorative paint, never clip focus rings, content, tooltips or menus. Avoid unnecessary runtime measurement/observers; no new dependency without evidence. Native border-radius G0 fallback in unsupported browsers/forced colors. Preserve reduced motion, safe areas, native dialog focus restoration and keyboard interactions. No global radius change before B-stage lab evidence and explicit migration.

Test matrix: G0/G2/G4 at mobile and desktop widths, short/tall surfaces, DPR 1/2/3 and fractional coordinates; compare border continuity, tangent geometry, text/focus/overflow, forced colors, transparent/gradient fill and hover/selected states. Chromium automation and Safari/WebKit where available; physical iOS remains separate acceptance. Use existing visual QA and bundle budgets, no budget increases. Add a geometry inventory/guard in B/C with explicit exceptions for functional shapes; current lexical audit is not proof of no local overrides.

## Execution order

A contract/audit (this document); B shared foundation + browser lab; C staged web/admin migration and guard; D action semantics and design lab; E confirmation presentation; F execution/feedback integration and distinct idempotency reconciliation protocol review; G regression/visual acceptance. Before changing retry policy, verify server guarantees, role/session change, lost response, replay 4xx, proof expiry, fingerprint conflict and one-time outputs. Never let UI shape determine permissions or command certainty. Main and production unchanged; no release version selected.
