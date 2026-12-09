# RF-04B — Final icon audit, first findings

Inspected branch work/atelier-integration at 60446111ebd1a8fbed50ca0dced61d5df53fa3f3, then residual correction d39f02577bce12e495aab459ae3edb534456913b. Master has 204 rows; source tree has 131 production TS/TSX files. A08 full 48262300257 green (717 unit / 10 contract / 287 integration / 1060 viewport / 636 PNG). The two later compact-passkey builds 48266620320 and 48266708800 failed at the same admin session JSX closing brace, fixed in d39f025. New CI 48267521249 pending at inspection; do not claim acceptance.

## Verified corrections
- Admin session conditional closing brace.
- Admin plan edit/refresh, subscription limit/shortening/access menu, explicit navigation arrows, technical disclosure, list search, dashboard customers/attention/delays.
- Staff passkey add/edit, publication recovery arrow, registration back, client dashboard standalone Headset SVG, support close confirmation, session logout confirmation.
- Protected customerTabs, settings category slice and SubscriptionHero checked exactly unchanged during correction.

## Protected originals
Compared 22 blobs between pre-migration 771b9ba087e6ca9055ce8c88f153a42aca706813 and d39f025. All matched: vendored SDK and SHA list; MZT assets/font files; maze and brand implementations; platform selector; OAuth provider/source icons; web PWA icons and manifest; historical Status Lab. No deleted UI asset in that comparison. Real QR and unlink/TV/login exceptions remain; actual visual review not completed.

## Open residuals (not automatic replacements)
- Admin actions.tsx protected settings category capsule (registration, names, access, warnings): reviewed mapping and exact fingerprint required.
- Admin command-presentation.ts: eight residual legacy operations: user.subscription_link_policy, settings.subscription_link_policy, staff.invite, user.password.send_reset, staff.create, user.create, settings.registration, inventory.adopt_candidate (eight operations). Contextual mapping required; legacy policy table itself is not a live glyph registry and must remain unchanged.
- Admin List creation glyphs (userPlus, plus fallback); staff account/auth/access group disclosure; session detail receipt; precision inputs and record facts. Some are newly discovered contexts beyond the 204 original rows.
- Shared ConfirmationBridge still accepts legacy IconName; inspect actual rotate vs unlink contexts, not global key replacement. Shared ImpactPreview/FinancialImpact have old arrows/money. MobileNavigation legacy More and generic capsule Grid fallback require reachability check; do not reintroduce retired burger.
- QuietSignal success/waiting/working and ErrorSignal other branches still use legacy glyphs by design of scoped A08; decide semantic migration without conflating confirmed outcome with ordinary confirmation or retry with conflict. Compact empty search/restricted/observation and emptyIcons definitions also remain.
- SupportStatusSymbol/SupportPrioritySymbol standalone compositions require reachability classification and protected-original decision. Existing priority paths must not be replaced. No geometry rewrite by guess.
- Full-source AST inventory added; counts and row locations are pending CI artifact. Historical Master is preserved, its approval fields are not rewritten as final implementation claims.
- Still required: review actual production screenshots/Status Lab, final Docker/deployment evidence, physical iOS/Safari acceptance, source and dataflow reconciliation, final full green. Main/release/merge not approved.

## Audit mechanism
scripts/audit-atelier.mjs scans frontend/shared UI TS/TSX plus local asset paths. It records exact source locations for raw SVG, legacy JSX, literal icon props, expressions, object properties, candidate legacy keys, and named SDK imports/use locations. Master row components are cross-referenced but import presence alone is NOT contextual coverage. It rejects full dynamic registry imports, parser errors and unexpected Master count. CI uploads private JSON separately before build. Candidate strings may be false positives; no global replacement or deletion.
