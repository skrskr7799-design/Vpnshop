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

## RF-04B residual pass 02 — administrative glyphs

At inspection, [48267521249](https://github.com/skrskr7799-design/Vpnshop/actions/runs/48267521249) and [48267954583](https://github.com/skrskr7799-design/Vpnshop/actions/runs/48267954583) had passed source guards, build, entry budgets and unit stages, DB/browser acceptance pending. First AST inventory generated successfully: [private artifact 16265858422](https://github.com/skrskr7799-design/Vpnshop/actions/runs/48267954583/artifacts/16265858422). File content has not yet been independently downloaded/reviewed.

- Eight remaining explicit admin operation glyphs mapped contextually (link policy Key, email actions Mail, account creation/registration UserPlus, inventory adoption Users). The legacy policy table and function are byte-identical; all 54 declared operation keys now have named glyphs or explicit support.action branch, original unlink special case retained. Unknown operation retains TerminalSquare fallback. Eight SSR regression scenarios cover disclosure and confirmation.
- Settings capsule reviewed exact old/new FNV fingerprint {"length":601,"hash":"b3c98c08c1dca7a9"} -> {"length":639,"hash":"14d866af46e411b3"}. Only four glyph references and their type changed: UserPlus, Users, Key, AlertTriangle. Existing labels, order, selected state, panel conditions, permission, markup and callbacks remain. Other capsule guard expectations unchanged.
- Staff group disclosure User/KeyRound/Shield; list creation UserPlus or Plus default; session details FileText. These are contextual choices outside historical map, not blanket aliases. Final browser/visual acceptance pending.
- Remaining precision inputs, record facts, confirmation bridge, signals, compact empty and original/support composition reachability audit still open. No CSS, server, SDK, main, merge or release changes.

## RF-04B residual pass 03 — shared components

At inspection, administrative cleanup CI 48268697951 had passed source guards, build, entry budgets and unit tests, PostgreSQL still running. Candidate: precision input accepts explicit named glyph, all eight known admin field metadata contexts and direct device-limit input migrated Clock/Monitor (native numeric attributes and accessible unit retained). RecordFacts and ConfirmationBridge accept named components without removing legacy compatibility; actual inline unlink remains original. ImpactPreview arrows and FinancialImpact banknote moved to named Atelier. QuietSignal default generic success Check (not CircleCheck verified), waiting Clock, working static Loading (not Refresh conflict); ErrorSignal earlier waiting/restriction/cancellation/conflict branches mapped Clock/Lock/X/Refresh without changing precedence, authentication Shield and availability AlertCircle remain. Compact empty kinds now named Inbox/Search/Lock/Monitor; legacy emptyIcons export retained for compatibility, exact regular EmptyIllustration unchanged. Exact shared capsule and settings category slices retained. 19 new SSR cases, two prior waiting assertions updated; no CSS/backend/SDK/policy changes. Remaining: audit dynamic legacy callers, decide reachability of original support composites and compatibility primitives, review actual screenshots and production artifacts. Main/release/merge not approved.

RF-04B.03 correction: [48269532751](https://github.com/skrskr7799-design/Vpnshop/actions/runs/48269532751) failed Typecheck workspace with TS2741 twice in the new ConfirmationBridge fixture (required confirmLabel omitted). Added actual confirmLabel, existing assertions and production contract unchanged. Full CI rerun requested because the preceding shared changes have not passed full acceptance. No test disabled.
