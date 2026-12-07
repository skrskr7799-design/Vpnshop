# MF-05A — Field and state foundation inventory

Baseline: `058ace829614c686463fc6cd9c4087ff73f39ebe`, work/mzt-foundation. MF-04G1 Toolchain run 47800132630 completed successfully. This is a targeted source inventory and proposed contract, not a runtime change or exhaustive call-site census. Owner requested retaining centralized card/dialog geometry and starting MF-05. Visual proposals require review before implementation.

## Existing owners — extend, do not duplicate

- MF-02A Adaptive Geometry D + Soft Cipher: rounded / cipher-duo / cipher-quad via geometryAttributes and shared geometry CSS. Control 12px, card 14px, dialog/panel 16px, dense 8px, chip 10px. G0 for ordinary fields, cards, skeletons and states; G2/G4 only established intentional hosts. Small/unsupported surfaces fall back to G0. No new radii, local contour, clipping of content or geometry based on state.
- packages/ui/src/index.tsx: Input, Textarea, Select, PasswordInput, Checkbox, Switch, FormField, Card, Dialog, LoadingIndicator, Skeleton, EmptyState, ErrorState. FormField already owns useId, label association, hint/error description and aria-invalid; PasswordInput owns native input and visibility control.
- packages/ui/src/form-feedback.tsx: one existing FormFeedback per app; linked errors/native invalid/repeated submit, 280ms shake, reduced motion, no focus or validation interception. Preserve it.
- apps/web/src/components/Field/Field.tsx: local auth adapter already wraps FormField and shared controls; WithIcon supplies mz-input-icon. PasswordField.tsx re-exports adapter. Avoid introducing another native-input abstraction.
- Existing ErrorSignal/QuietSignal, status registries, Action Hierarchy/Living Action, Record/Facts/Format own respective semantics. State presentation cannot authorize actions, validate domain data, classify mutations, infer remote completion or implement retries.
- PageStatus wraps a separate web Spinner for full-page loading; its error uses ErrorSignal. Shared Skeleton currently renders a generic LoadingIndicator within rounded geometry, rather than content-shaped placeholders. EmptyState already uses Card; legacy ErrorState is a separate shared component, requiring caller audit before any migration.

## Targeted field inventory (literal JSX opening tags, not AST)

| Path | Findings |
|---|---|
| apps/web/src/features/auth/pages/LoginPage.tsx | Field x1, PasswordField x1 |
| apps/web/src/features/auth/pages/RegisterPage.tsx | Field x1, PasswordField x2 |
| apps/web/src/features/account/SupportPages.tsx | Input x1, Select x2, Textarea x1; four implicit-label wrappers (subject, category, order, message) |
| apps/admin/src/commands.tsx | FormField x2; Input x2, PasswordInput x2, Select x1, Textarea x2, Checkbox x1, Switch x1; step-up password and TOTP use implicit labels |
| apps/admin/src/views.tsx | Input x2, Select x2; filter and exact-lookup implicit-label wrappers |
| apps/admin/src/AdminWorkspace.tsx | Input x2; explicit search label and implicit OTP label |

Also sampled CommercePages (two EmptyState), account.tsx (one Skeleton), AdminWorkspace (four EmptyState), views (two EmptyState, one Skeleton), admin App (one Skeleton), and ConnectionPage (none of the sampled field/state tags). Counts are literal occurrences, not rendered instances or whole-repo totals. Implicit labels can already be accessible; migration is about shared presentation and association, not a claim that they are broken. Remaining TSX and CSS, aliases, dynamically rendered controls, all special-purpose inputs and SVGs need full inventory before broad migration.

## Proposed Field design contract (review)

Extend existing FormField/control composition; preserve native input/select/textarea, ref registration, name, required, disabled, readonly, autocomplete, inputMode, pattern, password visibility, paste, selection, and native constraints. G0 control token and at least existing 44px target; no new colors/dependencies. Keep focus independent of semantic feedback. Ordinary neutral and focused states; explicit invalid error with associated text and existing shake; optional confirmed validity only where actual evidence and user value exist; explicit pending only where caller really performs a check; distinguish disabled (unavailable) from readonly (copyable). Required/optional marker policy to review; never infer error from untouched required fields. Leading icon and trailing unit/action may share composition, never create a fake native control. Field errors must use accessible association and existing announcement policy, not duplicate alerts. Preserve established login capsule, chronograph, support composition, auth and protected command mechanics. No replacement of OTP with split boxes. Avoid success decoration for every field or unnecessary global form layout shifts.

## Proposed stages

- MF-05A: inventory and Field mockups / approval.
- MF-05B: shared field contract and render tests, then narrow web/admin pilots and full reviewed migration. Keep protected authentication/step-up mechanics and visual composition; check narrow widths, focus, keyboard, native validation, repeated shake and reduced motion.
- MF-05C: EmptyState semantics and contextual composition; distinguish true empty, no search matches, unavailable/forbidden and read errors. Reuse ErrorSignal for failure; no permission inference.
- MF-05D: LoadingIndicator/Skeleton and full-page/loading variants; content-shaped placeholders where useful, retain existing data on refresh when safe, no false progress or duplicate execution feedback.
- MF-05E: Diagnostics composition using Facts, Format and ErrorSignal; authorized safe technical details only, no raw secrets or invented measurements.
- MF-05F: residual local SVG/icon audit, mapping to approved Atelier integration when available; do not replace brand or functional protected art blindly.
- MF-05G: shared source guard and acceptance across both apps; current bundle budgets unchanged; full visual screenshot collection and physical Safari deferred to final Foundation acceptance, not automated browser checks.

Stages/names after A are proposals; adjust with owner review. Main/production/release unchanged. No runtime code in A. No claim of visual acceptance or exhaustive coverage.

## Owner approval

Owner approved Quiet Field, Precision Field and Living Field. Implement incrementally on existing shared controls. The proposed MF-05 stages remain the working order; no new geometry or palette. B1 adds opt-in presentation only; exact production placement and full inventory remain B2+.
