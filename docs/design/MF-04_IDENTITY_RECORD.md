# MF-04 Identity & Record — owner-approved contract

## Approved visual system

- Identity: Matte single-letter avatar; expanded Signature uses existing Soft Cipher G2, top-right and bottom-left cuts, rounded fallback. Compact identity stays neutral and does not invent a role/contact/status. No extra Identity Mark now.
- Record: retain the original approved layout — top identity/reference and status, central content, bottom significant value/action. Alternative composition experiments are not approved defaults. Three contextual densities (not a new user setting). Facts stable label/value grid; allow wrapping/growth without horizontal overflow or unexpected movement of actions.
- Reference: shortened prefix is presentation only and may collide; full source identifier remains available and copy preserves original characters. No change to server identifiers/search semantics.
- Device Record: Graphite Cipher hybrid, matte icon tile + G2 two diagonal soft cuts; compact typography. Unlink only icon on card, meaningful accessible label/title and 44px minimum target. Existing Inline Bridge/critical confirmation unchanged; permission and operation logic stays with owners. Preserve actual platform/model, registration and update time, never infer online/last activity from registration. Stale observations labelled. No new dependency or icon SDK migration in MF-04.
- Protect current support card composition, approved navigation, MZT Chronograph and all business logic. Do not change API/auth/billing/entitlement. Reuse prior Status, Geometry, Format, Error, Actions.

## Implementation order

B1 shared isolated identity/reference/device primitives and client device pilot; B2 identity/reference integration and tests; C record/density; D Facts; E client integration; F admin integration including device actions with existing proof/permission; G full viewport and visual acceptance. Exact sequence may group safe isolated changes. Identity Mark deferred unless owner revisits. Verify long values/unknown/missing, narrow viewport, keyboard/focus, disabled/pending semantics, current performance budgets and protected chronograph. Never merge main or publish release without owner approval.

## Mandatory centralization (owner clarification)

All new Identity/Reference/Record/Device/Density/Facts primitives live in the shared UI record family, not app-specific clones. Domain states map to existing semantic registries/Status; device observation registry distinguishes registered-list presence from stale observation and never implies online. Named record tokens own the nonsemantic matte palette; existing semantic tokens own statuses. Geometry, Format, Error, Action and Confirmation remain authoritative. No duplicate cut host for embedded signature. CI checks targeted source invariants and rendered integration; extend these checks rather than creating local variants.

### Palette reuse rule

Prefer existing Foundation colors. Record aliases refer to --mz-line, --mz-soft-rail and --mz-violet; do not introduce new raw shades for individual components without a distinct justified visual role and owner approval. Status colors remain controlled by the semantic registry. Preserve Matte/Graphite composition, geometry and protected global palette. Source guard checks these alias relationships.

### Record & Density implementation

Shared RecordCard/RecordList implement the approved four zones, using G0 rounded geometry (compact dense radius) and existing Foundation tokens. Compact/balanced/detailed only change spacing, never hide supplied data. Callers supply semantic status, formatted values and authorized actions; no inferred states. Client order history is first balanced pilot, exact reference accessible in disclosure, real price and status retained. Stress fixture and per-width assertions cover long title, large price, partial refund, separation of all slots and 44px action target. Additional contexts follow after CI.

### Facts contract

RecordFacts receives ordered keyed label/value pairs with optional icon, numeric and wide flags. Domain adapters provide already formatted values and semantic statuses; raw nullish values display a dash, numeric zero is not missing, explicit boolean captions remain domain-owned. Pairs retain semantic dl/dt/dd, wrapping and shared density. Client OrderFacts uses shared rows and admin Facts retains specialized compatibility layout while delegating structure; specialized overrides must be audited during later integrations, not silently removed. Test narrow widths, long values, nested facts, full identifiers, numeric zero and status words.

### Client integration

Subscription periods use balanced Record with original date range, device limit, optional actual order link, adjustments and literal full reference. Current-period and current-session markers are neutral typed context, never a transport/entitlement status. Login sessions are distinct from registered VPN devices; retain their actual fields, privacy, termination flow and existing approved layout. Support uses shared shortReference without visual redesign. Connection facts are presented via shared RecordFacts. Continue targeted integration without touching the protected SubscriptionHero.

### Client checkout and notices

Checkout uses shared ordered facts; exact total, duration, conditional approximate monthly cost, conditional saving and device limit retain existing calculations and conditions. Do not change checkout command or renewal semantics. Notices use the shared Record with optional full-width message body before action, existing time/status/marketing labels and no synthetic value. Single value/action footers use the full available width; no empty slots, read notices omit footer. Preserve compact dashboard composition and approved support/nav. Legacy client compatibility styles remain in protected CSS until final audit.

### Administrative integration F1

Customer details embed shared signature Identity around existing PageHeader, no extra cut surface. Both applications share Graphite Cipher DeviceRecord and platform glyph mapping; admin supplies actual local registration/update times and observation state. Admin unlink is the existing authorized Action with icon-only native disclosure, full-width open form and existing secure preview. Preserve blocked operations, exact selector/target/version, permission, audit reason and password/TOTP proof. Tests use synthetic devices only and cancel before sending a protected command.

### Owner-protected capsule

The existing capsule navigation is explicitly immutable without owner approval, including geometry, styling, animation, overflow, keyboard behavior, selection and routing. Record Guard fingerprints the approved Tabs/SectionCapsule implementation, customer tab definitions, selection/hash wiring and invocation against E2 906786d; shared style.css is already blob-protected. The F1 administrative device form may expand across its record content but must not modify capsule or unrelated forms.

### Administrative integration F2

Staff detail embeds the same Matte Identity in its existing G2 host with actual name, PageHeader, role and semantic staff status. Preserve all authorized facts and technical disclosure. Admin login sessions keep their distinct composition and privacy rules, use shared RecordFacts and audience-specific neutral current context, never infer VPN connectivity. All migrated short command references are presentation only; complete IDs remain in command keys and payloads. Do not redesign protected capsule, support, brand or chronograph.

### Administrative integration F3 and coverage boundaries

Operations and settings use shared balanced RecordFacts for availability, integration configuration, naming rules, saved registration permissions and warning thresholds. Retain existing layout classes, semantic adapters, conditional provider hints, stale/unknown states, commands and all settings capsule behavior. A shared record system does not require replacing comparison tables, audit streams, compact notification drawer or the protected support composition. Only the two approved support description lists remain local in the reviewed administrative adapters. Extend source guards and test both disabled/unavailable service observations independently of integration configuration. Settings capsule is now additionally fingerprinted; do not alter it without approval.

### MF-04G acceptance boundary

Missing actions/statuses do not occupy empty grid tracks. Visual prefix collisions never replace full identifiers. Lexical coverage scan across both application source trees inventories local facts and short-prefix sites; intentional local support layout is protected, not a migration failure. AuthModeCapsule source also fingerprinted. Retain specialized layout compatibility and protected CSS; defer obsolete CSS removal to separately reviewed cleanup. Owner-approved full screenshot capture and physical Safari/manual review are deferred to final Foundation acceptance; incremental CI keeps responsive and performance checks enabled. G1 automatic acceptance remains pending until CI succeeds.
