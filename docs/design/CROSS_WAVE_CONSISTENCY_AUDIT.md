# Cross-wave consistency audit — Visual Refinement

## CWA-01 — Baseline and first source review (2026-12-16)

All five waves have automated acceptance; do not equate this with owner visual acceptance. Wave 05 final evidence: [CI 49681676082](https://github.com/skrskr7799-design/Vpnshop/actions/runs/49681676082), [visual artifact 16947634358](https://github.com/skrskr7799-design/Vpnshop/actions/runs/49681676082/artifacts/16947634358), exact SHA c750778c5d4f5f06bb18b3bb7e2127d838ac54ab. Metrics and limitations in W05_OPERATIONAL_REFINEMENT.md.

### Diff boundary

The actual five-wave visual interval starts after 390772b578102fbb771c846e91d0007617c3143c (customer key administration and session/history technical checkpoint): 61 commits ahead, 0 behind, 38 changed files at the accepted SHA. Comparison shows frontend, tests, docs and scripts only; no apps/api, Prisma, lockfile, deployment or workflow changes in this interval. Shared frontend budgets were deliberately centralized and the approved admin CSS ceiling is 28672 bytes (28 KiB); other ceilings remain unchanged. Full branch against main 5d4f2e75d7e6fb9660138f23518cd1f311e3be6c: 77 ahead / 0 behind, 145 files, including earlier server changes and five migrations. Release acceptance must account for that larger diff. Do not infer mixed-version compatibility or live panel/payment acceptance from frontend checks.

### Source-reviewed cross-wave contracts

| Area | Checked source and conclusion |
| --- | --- |
| Action hierarchy | audit-actions.mjs enforces shared Button/Disclosure Contour, excludes compact triggers, explicitly reviews native auth navigation exceptions, literal quiet admin controls and List action coverage. Do not duplicate the shared primitives or equate ordinary navigation and protected actions. |
| Record structure | records.tsx exposes common identity, exact reference, content, facts, action and details slots; density changes spacing. audit-records.mjs preserves approved original slices and only two protected local support dl sites. AdminWorkspace.tsx and actions.tsx use record-local commands for managed keys, staff invitations/recovery, refunds, offers, inventory and findings. Bulk actions remain separately scoped. |
| Session semantics | views.tsx SessionCards and client SecurityPage.tsx reuse SessionRecord. Admin groups distinguish active/current/history/unknown, active-only network details, and read availability; client describes cabinet login sessions separately from VPN device limits and hides actions on failed reads. Expanded client vs collapsed admin and role-specific network context are intentional. |
| Status and facts | admin and client status-presentation.ts use contextual registries rather than raw cross-domain status inference. Preserve entitlement, delivery, payment, configuration, observations and command outcome distinctions. diagnostic-presentation.ts allowlists worker readiness and bounded panel version; DashboardServices denies cached/fallback observations on explicit denial. |
| Read safety | List passes actionsAvailable only on usable non-stale reads; inventory and managed-record adapters check it together with permission. Detail hides its children on error, while PlanDetail/panel access/refunds use guarded retained data. Action uses a live readUnavailable ref before preparation, dispatch and after step-up; saved replays remain governed by existing recovery. Do not globally replace these deliberately distinct recovery modes. |
| Scope and confirmation | InventoryFindingRecords binds exact row id and approval token, remounts review on token change, and renders only reviewed dates/rights; PanelAccessActions displays current before latest operation; job Detail binds recheck to revision; Refunds binds individual intent to exact refundId and uses server status. Proof and server revalidation are not presentation concerns to simplify away. |

### Findings / next pass

- CWA-F01 (review): RegistrationRecords supplies cancellation and registration review through RecordCard details rather than the explicit action zone used by other staff/operational cards. Inspect the full registration review composition and rendered hierarchy before moving anything; this is a source-level difference, not an established layout defect.
- CWA-F02 (review): client individual session exit/revoke controls use quiet buttons whereas destructive bulk uses danger, and admin uses protected Action. Inspect visual prominence and owner-approved semantics before changing; do not equate self-service logout with administrative revocation or add proof requirements.
- CWA-F03 (known deferred): refund intent listing remains first-page only; separate API/pagination scope, not a cosmetic normalization.
- CWA-F04 (review): job revision guard is row.revision !== null && row.currentRevision === row.revision. Check actual server projection and malformed/unknown-revision coverage before considering stronger fail-closed presentation. No proven production failure claimed.
- No new blocking defect established in this first source slice. Lexical guards are not semantic proof, and the 862 PNG files have not been individually viewed. GitHub connector confirms artifact metadata and logs but does not deliver the binary ZIP here. Physical Safari, owner live review and external integrations remain open.

### Remaining audit plan

CWA-02: inspect cross-screen action hierarchy, registration and security record composition, including CWA-F01/F02; verify actual server/fixture revision shape for F04. Only correct demonstrated inconsistencies in small passes, using existing Foundation and negative-path tests. CWA-03: cross-screen state/format/empty/loading/diagnostics and geometry review, including protected original and shared status checks; identify remaining differences rather than blanket-normalizing. CWA-04: final evidence and release-boundary report after any corrections; full PNG only at final acceptance. Actual PNG/physical Safari and owner acceptance are independent gates. No main merge, publication or deployment without owner approval.

CWA-01 is a documentation-only checkpoint; CI for this documentation commit is pending. Existing accepted evidence refers to the exact W05 candidate, not this new commit.

## CWA-02 — Action & Record Consistency candidate

CWA-01 accepted on [Toolchain CI 49707223987](https://github.com/skrskr7799-design/Vpnshop/actions/runs/49707223987) at e89925cbe824f156638971ab6f9475e38b0b7ef9. Reviewed RegistrationReview, RegistrationRecords, shared record/disclosure CSS, owner SecurityPage and confirmation, job DTO (read.routes.ts), Prisma Subscription revision default 0 and server job.requeue/scheduleRevisionVerification. Decisions:

- F01: use the existing hybrid disclosure ActionRail in the explicit record action zone for registration activation/cancellation. Multiple-claims warning remains visible in the card body under its exact existing permission/state/policy conditions; reference-free action remains restricted to multipleClaims === false. Exact operation, target, version, labels, proof, reason, independent verification, ordering and server policies unchanged. Tests cover strict/ambiguous/allowed cases and the existing ten-width matrix.
- F02: ordinary current-session logout remains Quiet. Revocation of a different session is a critical operation (existing critical ConfirmDialog), so use shared Danger/Contour on its individual trigger, matching existing bulk revocation without changing confirmation, request or auth semantics. Synthetic second-session fixture exercises both variants at 320/390/1440 and confirms cancellation sends no mutation. No visual equivalence between owner and admin authority implied.
- F03: refund pagination explicitly deferred; no change.
- F04: server DTO emits integer revisions or null; prior equality predicate would accept two missing values or equal malformed strings. Add narrow read-projection predicate requiring a nonnegative safe integer and exact equality (zero remains valid). No change to job command, authorization, server revalidation or scheduling. Unit cases and browser missing/obsolete/current-recovery checks. No observed real production occurrence claimed.

No new components, CSS, dependencies, API, database, workflow or budgets. Existing intermediate PNG-off policy retained. Full CI pending. Physical Safari and manual pixel review remain open; this is source-based refinement, not verified visual acceptance. No main/release change.

## CWA-03 — State & Visual Consistency candidate

CWA-02 accepted on [Toolchain CI 49712690164](https://github.com/skrskr7799-design/Vpnshop/actions/runs/49712690164) at 915675830d2e3e666965c100668c3f1805b145cb, job 153136782462: 797 unit + 65 API contract + 460 PostgreSQL = 1322 tests; 450 web + 900 admin viewport checks, PNG off. Geometry 166 files/146 declarations/0 violations, 31/31 protected originals, six format blobs and hero unchanged; zero new/unclassified error sites (eight existing exclusions). Gzip bytes: admin entry JS 143244, CSS 25728; web entry JS 135059, CSS 17638. Controlled CI LCP web login/OAuth/dashboard 1636/1632/2424ms, admin login/dashboard 1532/2404ms; CLS .0138/.0074/.0000/.0228/.0072.

Reviewed shared contextual status registries and admin/owner adapters, RecordFacts date role, empty-state semantics, ProcessingProgress, RequestState, List/ReadListToolbar cached/denied states, owner security query states and both diagnostic screens. Preserve role-specific copy, pending vs empty vs stale vs denied, independent entitlement/payment/delivery/configuration domains, unknown progress fraction, original illustrations and recovery behavior. Three source-confirmed refinements:

- CWA-F05: admin device list now uses the owner empty-state distinction between authoritative zero registered devices and an empty returned list, including the existing compact Monitor glyph. Server subscriptionDevices returns total independently of items; retain totals, bulk eligibility and stale/denied read handling. Browser tests exercise positive-total empty, confirmed zero and recovery.
- CWA-F06: add staff idleExpiresAt (session-page.ts) and lastActivityAt (read.routes.ts) to explicit shared admin timestamp fields; Russian idle expiry label. No new clock or formatting implementation; preserve null/invalid fallback. Unit classification and real staff technical disclosure browser checks.
- CWA-F07: dashboard and Operations service observation titles use one narrow projector for panel/worker, with neutral fallback for unknown keys including inherited object properties (constructor/toString). Existing payment/job metric titles remain separate; no new registry or provider status inference. Unit tests and a synthetic unknown-service fixture across both surfaces, with existing DOM redaction/denial/recovery retained.

No new component, CSS, status code, dependency, backend/DB, permission, command, polling, budget or workflow change. Full CI pending, intermediate PNG off. Manual screenshot/physical Safari remain open; no main or release change. CWA-04 final evidence follows a green candidate.

## CWA-03B — Owner Refinement / quick sign-in candidate

CWA-03 accepted at e0d01c4dfc06173b0b38788429767842abd401c0, [Toolchain CI 49715951046](https://github.com/skrskr7799-design/Vpnshop/actions/runs/49715951046), job 153147594568: 798 unit + 65 API contract + 460 PostgreSQL = 1323 tests, 1350 viewport checks, 31/31 originals, geometry 0 violations. Entry gzip bytes web JS 135059/CSS 17638, admin JS 143246/CSS 25728.

Owner approved icon-only fixed-size controls below the email form: Passkey, Telegram, then Google if enabled. Existing ActionRail, secondary buttons, original provider assets, fingerprint and selected-surface palette; equal 54px squares, no reordering, no glow or animation. Recent marker is visual context, not pressed/selected semantics, and keeps accessible action names and native title/description. First entry, email, missing/invalid/unavailable method: no highlighted alternative. Passkey is remembered through the existing storage key only after final confirmed matching session; OAuth confirmation remains unchanged. Password stage keeps the existing Passkey alternative but does not introduce OAuth there. Registration and admin retain their prior presentations; no new auth policy or endpoint. Native title is the existing lightweight hint mechanism; no new JS tooltip dependency.

Added recent-marker unit check, browser matrix for first/email/Telegram/Passkey/disabled Google/invalid, three available methods, actual confirmed WebAuthn storage, existing OAuth error/redirect tests; three full responsive visual states for final PNG. Existing intermediate capture-off policy; CI and owner visual approval pending. No main/deployment/release or CWA-04 without owner approval.
