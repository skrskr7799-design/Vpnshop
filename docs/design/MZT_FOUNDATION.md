# MZT Foundation — Semantic Architecture

Base: published v2.1.3 `d631d03b0c0b4c43f9e80910e49be4b13bf851f9`. Work branch `work/mzt-foundation`; release version not selected. Owner approved centralization, four error presentation modes, semantic palette and preserving field shake. No changes to main or production until separate approval.

| Phase | Scope |
|---|---|
| MF-01A | Baseline inventory, semantics contract, design exploration |
| MF-01B | Complete API/browser/validation/error-site inventory; contextual registries, safe unknown fallback, tests |
| MF-01C | Migrate auth and customer adapters, preserving session boundaries, raw response contracts and field validation |
| MF-01D | Migrate admin and command/confirmation outcomes, preserve authorization, idempotency and version checks |
| MF-01E | Shared presentation modes and regression tests; release gate, bundle budgets, physical mobile review |
| MF-02 | Action & Confirmation presentation (not server authorization) |
| MF-03 | Format System (dates, time zone, durations, units, pluralization; preserve money exactness) |
| MF-04 | Identity & Record, compact list patterns |
| MF-05 | Field, Empty & Loading; remaining diagnostics and icon audit |

Operational Signal and Data Signature remain deferred. Do not introduce a monolithic shared module or load admin catalog into eager customer sign-in bundle. Separate semantic definitions, audience/context copy, recovery advice and presentation; no automatic retries or security decisions from visual registry.

## Error visual direction (owner approved)
Keep Quiet Signal Bare/Edge and current MZT tokens. Field: short error below field, no heavy container; Inline: one semantic icon, concise primary copy; Edge: neutral surface, thin accent, optional explicit recovery action; Blocking: same neutral surface, clear explanation and appropriate recovery, not large solid-red panel. Unknown mutation outcome uses Mineral Royal and check-result advice, not false failure. Attention for conflict/validation; danger for confirmed serious failure/availability; neutral for unavailable permissions or cancellation; violet for required confirmation. Exact contextual decisions in MF-01B. Do not infer certainty from color, status or error code alone. Keep ARIA role as announcement semantics, not color rule. No toast overlay by default. Keep detailed internal diagnostics separate and access controlled.

## Initial contract
`packages/shared/src/errors/core.ts` is an isolated presentation model with conservative fallback, tested without wiring into runtime. Explicit operation intent and evidence; unknown writes direct user to check result, no raw codes or raw messages. This is not an authorization, retry or transaction engine. Future adapters may only report rejection where contract/evidence proves it. No package export or dependency changes in MF-01A. See [inventory](MF-01A_ERROR_INVENTORY.md). CI pending; no physical review claimed.

## MF-01B1 — approved field motion and contextual baseline

Field shake stays centralized in existing FormFeedback (mounted once in both applications), existing 280 ms animation and reduced-motion guards. Keep native validation and focus, no inferred invalid field for form-level errors. Repeated invalid submissions and updated associated error text can replay the same animation. Existing alert motion retained for compatibility; later MF-01E separates announcement from visual presentation. Three isolated baseline registries cover 113 prior entries (99 codes); original wording retained for review. Known definitions cannot override unknown mutation outcome without explicit operation evidence. Registry is not yet imported into runtime. Full API and browser error inventory, 17 sampled gaps, context-specific recovery review and actual UI adapter migration remain MF-01B2–E. No package exports, dependencies, APIs or main changes. CI pending.

## MF-01B2

[Expanded error coverage](MF-01B2_ERROR_COVERAGE.md): 172 contextual entries, 141 distinct codes. B1 CI passed. No production adapters wired yet; full AST inventory and browser/validation review remain. New CI pending.

## MF-01B3 — source inventory guard

B2 CI 47609605454 passed. New AST scanner uses existing TypeScript dev dependency, traverses API, web and admin production TS/TSX files, extracts direct AppError/ApiError constructors, error envelopes and OAuth toWeb error properties, handles conditional/nullish branches and reports unresolved expressions. A JSON artifact records locations and inherited gaps; CI fails for a new uncovered literal site (path + kind + code, not line) compared to immutable B2 baseline, including removed registry definitions. Uses full checkout history already configured in CI. Existing gaps and dynamic expressions are reported, not incorrectly treated as covered or made hard failures before review. Union coverage is a first-pass inventory, not proof of correct audience/call-site mapping; aliases, wrappers, dynamic sources, framework errors, browser exceptions and validation issues still require explicit review. No raw dynamic expressions or request values included. No runtime adapter or dependency changes. Next: inspect actual artifact, resolve inherited gaps and proceed with MF-01C. CI pending.

## MF-01C1 — auth adapter and sign-in presentation

B3 CI 47611257512 success: 198 source files, 352 literal sites, 153 literal codes, 16 inherited uncovered sites, 0 new gaps, 10 dynamic sites. Inventory ZIP 15971148262 exists; its full JSON was not read in this environment. Print safe code/location-only inventory details in the next CI log for review. Prior entry gzip 153.14 kB vs 153600-byte budget; keep sign-in form eager, move error-only rendering/catalog to lazy LoginIssue module, do not increase budgets. Auth text adapters now read shared registry; LoginIssue uses approved Bare/Edge, semantic icon and tone, with announcement independent of tone. Activation link checks typed code instead of copy equality. Passkey specialized text remains, full browser classification and non-login mutation intent review still pending. Existing form shake unchanged; no changes to session/transport/authorization/retry logic, API schema or dependencies. Unknown text fallback does not claim mutation failure. Known legacy descriptions are retained; full call-site evidence review in C2/D. CI pending, no physical Safari acceptance asserted.

## MF-01C2 — account error adapter

C1 CI 47614041314 success, 780 viewport checks, 468 screenshots, web initial JS 151.74 kB gzip. AST 198→199 files, 352 literal sites, 153 codes, 16 inherited gaps, 10 dynamic sites, zero new gaps. Removed local account dictionary; separate reviewed checkout/payment/access/support rejection code+status allowlists, otherwise unknown mutation outcome (including 5xx and idempotency conflict). Read presentation for link reveal (read-only server operation despite POST); load failures use shared block presentation. Shared ErrorSignal owns icon mapping, reused by login and account, no catalog dependency in UI. Existing keys and retry/submit logic retained, no new automatic replay or business authorization decisions. Unknown checkout gives check-order advice; existing same-key retry smoke retained, no claim of preventing all duplicates across reloads/new keys. Scope: checkout/payment, connection, support, notices, shared load state. Auth-security mutation and admin adapters, unresolved inventory classifications and complete Field/Block geometry acceptance remain. Existing Field Motion unchanged. CI pending.

## MF-01D1 — admin registry, read and command presentation

C2 CI 47615540625 success (625 tests; 780 viewport checks, 468 PNG; web/admin initial JS 151.71/134.20 kB gzip). Inventory 200 files, 352 literal sites, 153 codes, 16 inherited gaps, 10 dynamic, zero new. Removed admin local text dictionary; shared admin registry now backs legacy text and typed adminError. RequestState and record lookup use shared ErrorSignal; Action separates step-up errors, reviewed explicit transactional rejections and unknown command outcomes including replay. Reviewed commands.ts transaction, store-commands.ts refund/precondition codes, compensation.ts. Allowlist is intentionally narrow; HTTP class alone never confirms rejection. Preserve existing same-key retry, conflict refresh and proof flow; if result acknowledged but after/invalidation fails, retain result and show refresh advice instead of unconfirmed command. Existing 4xx key-clearing policy remains unchanged (prior-outcome reconciliation after ambiguous replay requires separate protocol review). No new retry or command execution mechanism. Legacy admin login, global lookup, security settings, Passkey-specific and remaining local errors still need D2; full field/visual and inventory classification still pending. Added semantic and browser regression tests. CI pending, no physical Safari or manual visual acceptance claimed.
