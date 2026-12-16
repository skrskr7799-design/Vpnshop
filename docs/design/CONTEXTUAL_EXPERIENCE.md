# MZT — Contextual Experience / Foundation Evolution

## Baseline and boundary

Owner approved the Forma + Claude selection and incremental implementation, with the existing Foundation as the single source of design/interaction semantics. CWA-04 exact commit c337dba08e6bfd2f71b6893eeeadb33e8711373c, [Toolchain CI 49779221987](https://github.com/skrskr7799-design/Vpnshop/actions/runs/49779221987), job 153357768739: success, 1329 unit/contract/PostgreSQL tests, 1380 viewport checks, 31/31 originals, geometry 166 files/154 declarations/0 violations, 880 PNG evidence files; [artifact 16993207377](https://github.com/skrskr7799-design/Vpnshop/actions/runs/49779221987/artifacts/16993207377), 174328843 bytes. No manual pixel or physical Safari acceptance inferred. New work branch based on that exact commit; previous branch and main remain unchanged.

## Roadmap (approved direction, individual acceptance still required)

| Stage | Scope |
| --- | --- |
| FE-01 | №39 Living Action morph pilot; Motion System policy |
| FE-02 | №8 Switch deformation, №103 full-width SectionCapsule finger preview/commit |
| FE-03 | №22 Disclosure/RecordCard details, №28 local loading, №35 statistics composition |
| FE-04 | №109 Genesis-only LivingInput focus treatment |
| CX-01 | Form Lifecycle and №90 real shared offer preview |
| CX-02 | Context Pocket and №45 swipe-to-reveal |
| CX-03 | Operation Center, real export/progress, №51 operation island, №83 event feed, №108 notification stack |
| CX-04 | №61 secret CopyField, №77 device limit, №82 expiry reminder |
| CX-05 | №89 editable support templates, №91 audit diff |
| CX-06 | №107 route-preserving card-to-screen, №114 mobile PageHeader |
| CX-07 | Full integration/visual/performance acceptance |

No duplicate standalone UI framework; each change extends existing shared components. CWA deferred refund pagination remains separate. Scope of each stage must be audited before implementation; no invented capabilities or server data.

## Motion policy

Reuse existing --mz-fast (140ms), --mz-motion-content (180ms), --mz-motion-feedback (200ms), --mz-motion-slide (280ms), --mz-motion-ease. Existing Forma deck 360/400ms and protected brand motion unchanged. Prefer existing tokens; future spatial 400–500ms only after motion experiment and budget evidence. No library for micro-interactions, no JS frame loop for decorative motion, no repeated off-screen animation, no synthetic operation success, no reset-to-zero on refreshing metrics. Preserve Reduced Motion (OS and project setting), Forced Colors, native semantics, stable layout and keyboard alternatives. Existing bundle ceilings unchanged; admin budget increase requires separate measured decision.

## FE-01 candidate — Living Action morph

Claude laboratory №39 demonstrates width collapse into a spinner then check using demonstration timers. Adapt as an opt-in presentation of existing LivingActionButton, restricted initially to ordinary secondary variant, using one decorative surface inside the native stable button. The outer slot reserves ready/working label sizes and keeps full hit target; 14px centralized control radius, 48px compact surface, existing 280ms motion/easing. Existing primary/Contour/secure actions remain as before. Disabled and aria-busy semantics remain native; verified completion is controlled, disabled until caller explicitly resets it, and never inferred from a working transition, generic acknowledgement, unknown, external-waiting or failed refresh. No runtime success timer.

Pilot: embedded segment.create form in Audiences. Server source apps/api/src/modules/admin/audience.ts returns committed segment id/revision, migration default revision 1. Existing parseCommandReceipt checks SUCCEEDED, exact target and command receipt. Require domain id, positive safe integer revision, successful cache refresh, mounted caller, no replay and unchanged edit revision before showing verified. Editing while pending disqualifies completion for the new draft; any subsequent edit restores ready. Existing error/recovery policy unchanged. Repeated submit of unchanged verified draft prevented, intentionally; editing re-arms. The result section retains existing feedback/diagnostics; its appearance may naturally move following content, but the morph itself does not resize the button slot. No backend/dependency/protected original/style.css/geometry changes.

SSR tests for opt-in, phase distinctions, busy/disabled, verified glyph and non-secondary exclusion. Admin browser smoke covers real bundled form with controlled synthetic server response, measured stable width/height, 48px surface and 14px radius, edit reset and in-flight edits. Full exact-commit CI, bundle measurements, real Safari and manual visual review pending. This is a pilot, not blanket migration of all async actions or acceptance of the remaining roadmap.

### FE-01 — retain the in-flight form correction

[CI 49793681430](https://github.com/skrskr7799-design/Vpnshop/actions/runs/49793681430), job 153407475211, failed at admin browser smoke line 1612 waiting for the pilot submit button's working phase. All 805 unit + 65 contract + 460 PostgreSQL tests (1330), 31 protected originals, geometry 166 files/155 declarations/0 violations, and 480 storefront viewport checks had passed. Source inspection identified a runtime integration defect: execute stores the immutable attempt in saved.current before its POST; the generic outstanding branch therefore replaced the original form with recovery controls during the initial request, removing the morph surface and discarding uncontrolled draft fields. This is not an obsolete expectation. Narrow correction retains the original form only while an initial opted-in segment request is pending (prepared edit revision present). Clear that revision in finally; ambiguous outcomes and retries still use the original recovery branch, immutable envelope, idempotency key and guards. No changes to command transport, auth, step-up, error classification or backend. Browser checks now explicitly require original form/button DOM identity, preserved field values, and duplicate native requestSubmit suppression while pending; subsequent edit-in-flight remains unverified. Added diagnostics on timeout; no relaxed geometry or phase assertion. Previous candidate gzip web JS 135692/CSS 18559; admin JS 143649/CSS 26645; within unchanged budgets. Full exact correction CI pending; diagnosis from logs/source, not a locally executed full-app reproduction.

## FE-02 — Tactile Controls candidate

FE-01 accepted at b65e50a33dd4a3a09f38054bd70a3c360aefb275, [CI 49796425839](https://github.com/skrskr7799-design/Vpnshop/actions/runs/49796425839), job 153416975292: 1330 tests, 1380 viewport checks, 31/31 originals, geometry 166 files/155 declarations/0 violations. Gzip web JS 135692/CSS 18559; admin JS 143649/CSS 26645; no ceiling changes.

№8: existing native Switch 48x28 track, 48x44 hit target, 20px resting thumb; on active press expand to 28px toward destination, checked offset 23→15px, then return to 20px. CSS only, --mz-fast and --mz-ease, no state or form changes; disabled and reduced-motion controls do not deform. №103: remove SectionCapsule's count-based maximum width; fill parent content width, preserve 44px minimum targets and 18/14 central geometry. Pointer gesture restricted to touch/pen and primary buttons. Horizontal threshold 8px; vertical scroll/pinch remain native. Continuous fractional indicator position via logical inset, no route change or aria-pressed mutation until release over a primary button; cancel/leave/desktop/selection changes restore committed value. More remains explicit tap, no swipe-triggered modal. Native click/keyboard and desktop tabs untouched, bottom sheet preserved. No animation loop, no new dependencies. Updated exact approved capsule slice fingerprint 1f5ae26d2c088eb7/9078 (four other protected slices unchanged) and reviewed style blob 32fd158fd035e0c4e9c23aa126dad30b04690608; no guard bypass. Added SSR and real browser checks for full width, native switch press both directions, reduced motion, continuous touch preview, cancel, release-only commit. Existing fixed radius, focus, permission and overflow assertions retained. Full CI, real Safari and manual visual acceptance pending. No changes to floating CommandDeck, backend or main.

FE-02 follow-up source review: touch has implicit pointer capture on the initial button. Transferring capture to the rail can emit a bubbling lostpointercapture from that button; ignore that child event, cancel only on actual loss by the rail. Updated the same protected slice fingerprint to 7ebfecdb20c7af46/9275; existing real-touch test exercises transfer. No changes to the acceptance checks. This is a preventive source correction, not a confirmed CI failure.

### FE-02 — wait for controlled tab commit

[CI 49800620327](https://github.com/skrskr7799-design/Vpnshop/actions/runs/49800620327), job 153431513948, reached admin browser smoke line 1190. Native Switch press deformation tests, continuous capsule touch preview, cancellation and release navigation to #subscription had passed their preceding assertions. The immediate pressed-state assertion still read Обзор after the URL predicate succeeded. CustomerDetails derives the controlled selected tab from React Router's useLocation; History URL mutation is not proof of completed React render. Narrow test correction waits for the URL, drag and preview removal, exact one pressed primary button, matching caption and visible subscription action portal together; retains the final explicit assertion, adds state diagnostics if convergence fails. No runtime changes, fixed sleep, removed assertion or loosened geometry. Diagnosis from exact logs and source; full correction CI required to confirm convergence. Candidate had 806 unit + 65 contract + 460 PostgreSQL = 1331 tests, 480 storefront viewport checks, 31/31 originals, 166 geometry files/155 declarations/0 violations, gzip web JS 135688/CSS 18722 and admin JS 144165/CSS 26782, all within existing ceilings. FE-03 remains gated on green FE-02.
