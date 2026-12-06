# MF-02E1 — MZT Confirmation System: approved contract and placement audit

Baseline: 7790e94, work/mzt-foundation. CI 47654341141 succeeded; action inventory 57 literal operations and one reviewed dynamic site, 780 viewport checks and 468 generated screenshots. Screenshot generation is not human visual acceptance. Owner approved Confirmation Lab directions and authorized progression; this pass is documentation only.

## Design contract

Use existing Dialog, ConfirmDialog, DialogActions, Disclosure, Action Hierarchy, FactComparison and Error System. Do not create competing confirmation engines. Design Preservation: compare equivalent roles, data and tasks before migration; retain existing checkout, security and support composition unless an actual improvement is demonstrated.

| Approved concept | Scope |
|---|---|
| Quiet Focus (B) | Ordinary confirmation, G0 rounded dialog, neutral icon/context and primary or attention action based on consequences |
| Cipher Confirmation (C) | Meaningful confirmation, G2 Soft Cipher, target and concise consequences |
| Inline Bridge (B) | Explicit local confirmation for reviewed single-target, bounded operations only |
| Delta | Changed fields, current/proposed values and safe numerical difference |
| Table | Existing accessible FactComparison for many fields; preserve complete comparison |
| Split / Flow | Optional whole-version or state-transition view only when it aids comprehension; do not imply an unverified transition |
| Secure Panel (B) | Same dialog, distinct review and authentication sections, no mandatory second UI step |
| Critical Confirmation | Explicit scope, concrete consequences, muted danger accent and G2, no decorative friction |
| Financial Confirmation | Amount and currency, precise financial phase and target, protected confirmation as required |

Separate presentation impact from authorization and confirmation policy. Explicit call-site selection, no inference of permissions from colors, icon, geometry or surface. Maintain existing legacy ConfirmDialog default until migrated call sites explicitly choose variants. Ordinary primary, attention amber, critical danger. Secure is an orthogonal property, not a synonym for critical. Preserve native dialog semantics, focus restoration, escape/busy handling, keyboard, touch targets at least 44px, reduced motion, forced colors, existing adaptive geometry. Focus safe target/title on opening; do not autofocus destructive submit. On small screens prefer legible full-width controls, retain scroll and focus visibility. Use no new dependencies.

## Current source audit and proposed placement

Targeted source inspection of shared Dialog/ConfirmDialog/DialogActions, web SupportPages, ConnectionPage, SecurityPage, LoginMethods, Passkeys, CommercePages, admin StaffPasskeys, AdminWorkspace, commands, actions, views, Audiences, NotificationCenter and server panel-access-actions/support routes; shared admin-command-policy inspected. Not exhaustive AST/dataflow or visual acceptance.

| Existing surface | Current behavior | Proposed treatment / constraints |
|---|---|---|
| Web support close | ConfirmDialog always danger; explicit target, history preserved, existing close/reopen transition | Quiet Focus; no change to support CommandDock or transition policy. Reopen remains existing action; do not add friction gratuitously. |
| Web single device unlink | Dialog, generic confirm, target kind/selector/key, external action | Inline Bridge candidate only after E2 checks below. Preserve selector and server key, existing permission, pending and reconciliation. Registration can recur after import. |
| Web all-device unlink / rotate link | Same management Dialog | Separate critical dialog; actual scope and rotate budget from response. No claim of confirmed remote completion before evidence. |
| Web session revoke one/others | ConfirmDialog, direct auth request | Cipher/critical modal, precise target and distinction from VPN registrations; no inline pilot. |
| Web login methods / email proof | Dialog, selected reauth method, password or external proof, separate email/password form | Secure Panel composition only where applicable; preserve method selection, provider redirects/proofs, password reset and session consequences. |
| Web passkeys | Dialog with add/rename/remove, conditional proof | Rename ordinary form; add/remove retain current proof flow. Remove warns all sessions end. |
| Staff passkeys | Dialog, conditional current password and TOTP on add/remove | Secure Panel; preserve condition and native field. Rename unchanged ordinary form. |
| Admin shared Action | policy-driven review dialog, version, reason, comparison or Facts, password/TOTP, conflict and same-key replay | Secure Panel and explicit consequence labels; retain form/command engine and server policy. |
| Admin subscription/staff/access/inventory/jobs | Protected and routine commands through Action, local group locks | Do not change routine/protected policy or add universal second confirmation. Scope and real consequences per command. |
| Admin plan publish | FactComparison uses existing active offer matched by currency/duration; otherwise Facts | Delta for known comparable fields; Table fallback and full detail. Never fabricate old value for new offer. Keep publication lifecycle and existing Hybrid Cluster. |
| Admin refund request/approve | reservation intent, provider execution closed until integration accepted | Financial layout; distinguish request, approval/reservation, actual refund. Never label reservation as refunded. |
| Admin audience apply | Preview ID/version/count and command, protected Action | Keep audience preview, counts/permissions, outcomes and partial/external semantics; no inline or invented recipients. |
| Web checkout | Quote, duration, devices, renewal estimate, legal links, create order, no charge yet | Preserve dedicated checkout; use common amount/context styling only if improves it. Estimate not guaranteed date. |
| Admin search, notifications; shared section overflow/navigation drawer; new support ticket | Dialog used for non-confirmation purposes | Keep existing Dialog appearance and behavior. Do not migrate merely because same primitive. |

## Execution boundaries and specific blockers

- admin-command-policy is existing metadata also used by server; do not change stepUp/reason rules. Routine operations and draft-only plan.update remain routine. Existing default protected policy remains. Authorization on API, not in presentation. Preserve expectedVersion, target, permission, reason, step-up payload, confirmation ID, key and operation.
- Admin Action currently clears saved key on 400/401/403/404/409 even after ambiguous replay. Existing F review: a later rejection need not establish original non-execution. Do not modify policy in E. Preserve acknowledgement vs refresh failure, conflict and WAITING_EXTERNAL. Existing route-unmount limitations remain.
- ConnectionPage currently stores selector and idempotency key inside target; close clears target when not pending, including after ambiguous failure. API records requestKey and compares kind/selector; remote action can be QUEUED/DISPATCHED/REVIEW and eventually verified. Inline placement must not worsen current recovery, discard key, or promise immediate unlink or released slot. Before adopting Inline for device unlink, verify and test immutable target, same-key replay, refetch failure after acknowledgement, collapse/navigation boundaries and external pending state. If prerequisite cannot be resolved within presentation scope, keep current dialog and defer device migration to F. Do not add automatic retry. No inline for bulk/rotate/financial/security/protected actions.
- Impact data: explicit distinction between missing, null, unknown, unchanged, proposed and confirmed. Do not compute delta across currency, units or unlike representations. Money uses existing exact minor-unit utilities, not float arithmetic. Keep full values accessible and textual before/after; no color-only meaning. No secret or one-time token in preview. Current password fields excluded from visibleCommand; audit any other sensitive payload before introducing new renderers. Baseline currently derived from current query data; freeze reviewed snapshot or detect version mismatch before execution. Never promise proposed values applied or provider action complete.
- Secure Panel: preserve native one-field TOTP, autocomplete, paste, password manager support, native validation and existing proof lifecycle. Never persist or echo passwords/OTP. Same authorization requirements; no new credential collection or security claims. Keep reason, target and version visible; errors from MF-01. Use operation-specific confirm text where reviewed, not generic success.

## Delivery gates

E2: extend existing confirmation presentation contract, migrate ordinary support confirmation first; add critical device-management modal styling without altering execution or retry. Inline Bridge foundation and tests; device pilot conditional on prerequisite above. E3: shared comparison presentation, Delta/Table first, then Split/Flow only where justified, financial phase context. E4: Secure Panel integration and protected confirmation audit; preserve all actual step-up behavior. F: Living Action, explicit outcome phases, key/reconciliation and navigation lifetime design with server-contract tests. G: CI, visual screenshot inspection, physical Safari/mobile, keyboard/focus and performance acceptance. No main/release/production action authorized.

### E2 implementation note

Shared ConfirmDialog now has opt-in quiet/cipher appearances and independent ActionImpact. Legacy behavior remains default. Quiet support close and cipher device/session dialogs migrated with explicit labels and native title focus. ConfirmationBridge is controlled, nonmodal and mounted while hidden; caller must own and protect active/unknown state and key. Device unlink remains modal until MF-02F recovery prerequisites; no forced production inline pilot. No execution semantics changed.

### E3 implementation note

ImpactPreview presentation is shared; FactComparison remains caller adapter. Delta production pilot is plan publication only, full Table available. Split/Flow are library options pending justified placements. Baseline/context captured on prepare; financial amount uses prepared request or selected intent and exact minor units, explicitly separates intent, approval and provider execution. Missing baseline falls back to existing Facts, no inferred transition. Server policy unchanged; actual visual inspection pending.

### E4 implementation note

SecurePanel and SecureConfirmationDialog share existing native forms and dialog mechanism. Review, reason, target/version and proof remain together; one native TOTP field when existing policy requires it. Admin protected action impact follows reviewed payload and existing registry (financial attention), not step-up. Existing passkey and login-method proof forms use shared section without new credentials or changed redirects. No execution or authorization changes. Confirmation implementation awaits CI and visual acceptance; MF-02F owns execution/reconciliation blockers.
