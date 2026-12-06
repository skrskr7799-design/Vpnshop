# MF-02D — MZT Action & Confirmation design contract

Owner approved all six concepts after geometry C2: Hierarchy, Cluster, Portal, Confirmation Bridge, Impact Preview and Living Action. C2 CI 47639589423 passed. No main/production/release change authorized.

## Hierarchy and cluster (D1)
Separate visual priority (primary / secondary / quiet) from impact (ordinary / attention / critical). Critical maps to existing danger variant; attention is new. This mapping is presentation only; existing button labels, native type, disabled/loading behavior, auth, idempotency and confirmation policies remain unchanged. Do not infer policy from variant or color. Quiet and secondary remain legitimate alternatives. Never use color alone: explicit verbs and named icon buttons. No high-saturation full red fills. Preserve MZT palette and geometry, 44px minimum target, 12px control radius, existing motion/reduced-motion and forced colors.

ActionRail gets three appearances, individual default, unified (one neutral frame, independent native controls) and hybrid (one main action plus compact utilities). Not a tablist, radio group or pressed-selection widget; no persistent fake selection. Wrap without clipping, preserve DOM and focus order. Do not group destructive actions without explicit labels. D1 pilots unified rails in web/admin support pagination only; hybrid API available but not migrated until actual use case reviewed.

## Portal (D2)
Extend existing CommandDock and disclosure primitives, not a competing menu system. Preserve mounted hidden content, controlled/uncontrolled open state, lock while active, Escape and focus restoration, role checks at existing callers. Design grouped action rows with icon, verb, optional description, impact and continuation affordance only where it leads to another surface. Review desktop anchor/mobile sheet before implementation; do not turn disclosure into ARIA menu without matching keyboard behavior. No new action permissions.

## Confirmation Bridge and Impact Preview (E)
Inline confirmation only for explicitly reviewed bounded operations, not as a shortcut around server step-up or authorization. Full dialog for financial, high-impact, protected and multi-object operations. Native submit, cancel, busy, focus and Escape behavior. Impact Preview extends existing FactComparison where useful, current vs proposed, actual target, version, units and server-confirmed consequences. Unavailable information stays unknown. Never expose passwords, proof or one-time outputs in preview. One-shot confirmation/re-auth behavior remains governed by server. No automatic retries.

## Living Action (F)
Presentation phases: ready, pending, acknowledged, rejected, unknown, external-waiting where supported. Distinguish acknowledgement from completed effect, partial result, refresh failure, external waiting. Never infer success from elapsed time or a resolved transport alone. Keep button size stable, preserve accessible names, announce outcome once, respect reduced motion; unknown uses Mineral Royal and check-result advice. Reconciliation/idempotency protocol issue from MF-01 requires separate evidence and tests before policy change. No visual-state-based retry or authorization.

## Acceptance
Both apps, all approved variants, keyboard/focus/disabled/loading, touch targets, forced colors, reduced motion, 320–1920px responsive checks, existing bundle budgets, no dependencies, screenshot review and physical Safari acceptance. D1 does not complete Portal, Confirmation or Execution. Existing command presentation remains authoritative for its current visual flags until reviewed migration. Atelier icon replacement remains separate.

### D2 pilot scope

Support ticket docks use in-flow Portal rows on mobile and desktop; no overlay or mobile modal yet. This intentionally preserves existing form and nested-dialog behavior. Security stays rail. D3 reviews more call sites, including customer management, and any anchored/sheet variant; do not replace navigation tabs with action rows or expose unavailable operations. Portal impact colors are presentation metadata, not permission or confirmation policy.

### D3A correction: design preservation

D2 support pilot withdrawn following owner review. Original rail restored in both apps; Portal remains opt-in library capability. Existing Tabs/SectionCapsule, PlatformSelector, auth capsule and security CommandDock remain distinct and unchanged. [Placement map](MF-02D3_ACTION_PLACEMENT.md) governs further migration; no new production placement before screen-specific review. D2 pilot description above is historical, not current behavior.

## Design Preservation / Evidence of improvement

Owner decision: preserve a previously approved design by default, but replace it when a new solution demonstrably improves the whole screen. Neither old nor new has priority merely because of age. Compare the same data, roles, viewport and tasks: discoverability, navigation clarity, density, number of steps, accessible focus, responsive behavior, current/unknown outcomes and design coherence. A green CI is necessary but not visual acceptance. Record the rationale, retain a reversible migration, and require screen-specific visual acceptance before broad adoption. No duplication of capsule navigation or command policy.