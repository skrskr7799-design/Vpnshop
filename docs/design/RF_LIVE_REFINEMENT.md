# Live Refinement — v2.2.1 candidate / Atelier Edition

Base: published v2.2.0 (43858ef3a296c5aa41c2cfe39feea459a9698a68). Branch: work/live-refinement. Owner's real-device review on iPhone Safari iOS 18.1.1 and screenshots of client/admin. Android/tablet/PC geometry works per owner. No main merge or release without separate approval. Atelier mapping/exclusions prepared by owner but not yet supplied to this branch. v2.2.1 is a proposed version, not a published release.

## Tracking contract

Each LIVE item is retained even if implemented together with another. Status: OPEN -> IN_PROGRESS -> IMPLEMENTED (commit, CI not yet accepted) -> AUTOMATED_ACCEPTED (exact successful run and evidence) -> DEVICE_ACCEPTED (actual device test). Do not mark acceptance based solely on code or a screenshot mock. Update this document and the progress log for each pass, with SHA/run links, remaining work, rejected alternatives, scope and regressions. New findings append IDs; no renumbering. Real iOS 18.1.1 validation is distinct from Chromium forced fallback or current WebKit. Preserve protected assets, authentication and existing capsule behavior, server authorization, command confirmation, session/financial integrity and performance budgets. No uncontrolled refactor of business rules.

## Backlog

| ID | Phase | Real observation / requirement | Acceptance | Status |
|---|---|---|---|---|
| LIVE-01 | RF-01 | iOS 18.1.1 loses G2/G4 cuts; shape() unavailable before Safari 18.4 | Central CSS compatible contour with original tokens; modern unchanged, forced colors safe, both G2/G4, 12+12 width/DPR checks and physical iPhone | IMPLEMENTED / CI pending |
| LIVE-02 | RF-01 | Security inside another security card | Single outer section, existing capsule unchanged; flatter content; no nested frame; preserve auth/passkey/TOTP actions | OPEN |
| LIVE-03 | RF-01 | Session device facts shifted/overflow on iPhone | 320–1920 px, long names/IDs/date/network, proper wrapping, no obscured logout, session permissions | OPEN |
| LIVE-04 | RF-03 | Close support ticket looks like bare text | Consistent quiet action, accessible 44px target, existing confirmation/permissions and pending semantics | OPEN |
| LIVE-05 | RF-01 | New ticket modal top bleed / truncated action in Safari | Opaque correct layer, safe-area/dynamic viewport, scrollable body, close/submit reachable with keyboard/browser chrome, no background interaction | OPEN |
| LIVE-06 | RF-02 | Refresh icon detached in list | Real refresh in toolbar, stable button/slot, disabled pending, no false loader, existing request/error/403 tests | OPEN |
| LIVE-07 | RF-02 | Staff list still table-like rectangular tiles | Identity/RecordFacts compact mobile, role/status/session count, full details/desktop table, no invented fields or access changes | OPEN |
| LIVE-08 | RF-02 | Huge filters/control row; agreed action capsule | 2+ actions grouped capsule 18/13 tokens, 1 standalone button, 0 no rail, 44px targets, responsive wrapping, no changes to navigation capsule | OPEN |
| LIVE-09 | RF-02 | Repeated headings | One page heading, meaningful list label and loaded count without duplicate heading | OPEN |
| LIVE-10 | RF-01 | Root spinner then top-left legacy loading box | Same root opening across session/config/lazy route, contextual skeleton once shell ready; audit admin and nested routes, preserve Genesis, no artificial wait; actual delayed fixtures | IN_PROGRESS (web root implemented, admin audit open) |
| LIVE-11 | RF-02 | Clients dashboard and full list inconsistent | Shared Identity composition; compact dashboard and mobile list with actual activation/status, masked contact, full fields and links retained | OPEN |
| LIVE-12 | RF-02 | Exact search large permanent form | Search icon opens contextual form, visible query state/reset, native labels, cancellation/no-match/error, preserve exact ID/verified email semantics | OPEN |
| LIVE-13 | RF-02 | Manual registration large footer and create buttons | Permission-gated contextual creation action; keep existing forms/confirmation, draft safety, request not active account | OPEN |
| LIVE-14 | RF-02 | Inconsistent list management across admin | Shared List/ActionRail/DataListHeader, per-screen capabilities, desktop table when useful, mobile compact layout | OPEN |
| LIVE-15 | RF-02 | Duplicate user icon before avatar on dashboard | Remove redundant glyph, shared Identity, preserve contact masking and navigation | OPEN |
| LIVE-16 | RF-02 | Tariffs and other lists use full width create/filter | Common Action Capsule using actual authorized actions, filter indicator, independent refresh and all-fields, no fake tabs | OPEN |
| LIVE-17 | RF-03 | PrecisionInput suffix (шт.) vertically displaced on Safari, other units too | Central prefix/suffix alignment, 44px controls, all units and input types; check vertical center and containment across widths/engines | OPEN |
| LIVE-18 | RF-03 | Bare secondary actions (manual/generated tariff code and others) | Audit variants and native controls, quiet action styling/spacing/press/focus, no false primary/danger or behavior changes | OPEN |
| LIVE-19 | RF-02 | Tariff card weak and duplicate sale label | Record-based hierarchy, actual name/device limit/sale state; optional other facts only from current DTO; full field mode retained | OPEN |

## Execution sequence

- RF-01 Compatibility and continuity: geometry (LIVE-01), root loading (LIVE-10), modal (LIVE-05), security and sessions (LIVE-02/03). First pass geometry + web opening.
- RF-02 Admin List System: LIVE-06/07/08/09/11/12/13/14/15/16/19. Extend existing ActionRail, DataListHeader, Disclosure, IconButton, Identity, RecordCard, RecordList and RecordFacts. Group independent actions, not tabs. Search/filter/create disclosure under rail; refresh and expanded fields directly perform their action. Active filter marker persists when collapsed. Do not conceal unauthorized actions behind cosmetic gating; existing permission and request checks remain authoritative. Avoid simultaneous conflicting forms; preserve draft/confirmation semantics. Keep approved support layout and client/admin/auth capsules. Generic list first then clients/staff/plans and other list variants; check 320/360/390/768/1280/1920, keyboard, disabled/pending/error and full fields. Review list headers and count semantics.
- RF-03 Field and Action Consistency: LIVE-04/17/18. Central precision affix alignment and secondary action presentation; review actual source callers, avoid global button changes that would alter protected UI.
- RF-04 Atelier integration: owner map and exclusions required before substitutions. Use versioned SDK/package and mapping; protect brand, labyrinth, chronograph, QR and specialized SVG; no blind replacement. Check bundle and icon weights, accessibility. RF-05 final acceptance: all gates, screenshot archive, physical review and release docs; no merge/publication without owner approval.

## Progress / evidence

RF-01A: started from published v2.2.0. Geometry generator produces responsive compatible polygon fill and hollow outline from existing cut/radius/transition/stroke tokens, quadratic curves approximated by sampled points. Modern shape() retains priority; feature-based, no runtime JS or user-agent branch. Use negated forced-colors active media condition so engines without the media feature can render; active forced colors stays rounded. Test actual compatible CSS with modern supports block disabled in Chromium; not physical Safari. Web App root Home and Suspense now reuse PageStatus instead of legacy Skeleton; subtle opening and reduced-motion static state; no changes to auth guard, Genesis, structural loading or bundle threshold. Delayed session fixture verifies centered opening then contextual skeleton; admin loading and shell retention remain open. CI pending; no automatic/device acceptance claimed.
