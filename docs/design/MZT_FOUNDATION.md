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
