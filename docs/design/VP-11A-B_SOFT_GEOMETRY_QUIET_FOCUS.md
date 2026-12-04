# VP-11A / VP-11B — MZT Soft Geometry & Quiet Focus

Approved owner concept, 2026-12-04. Follow the existing MZT V5 palette and preserve large cut surfaces.

- Mobile SectionCapsule: rail #211B2B, radius 18px, 4px padding; each target 44–49px wide and at least 46px high, painted indicator 2px narrower and 38px high, radius 13px, #BAA0E4 fill, #21162F icon. Full-width track translation, 280ms shared motion, plain #C9BBDD caption, no decorative border or shadow. Preserve section IDs, overflow dialog and desktop tabs.
- Quiet Focus: controls retain their existing accessible border, 9px radius, focused background #282033, 180ms background transition, single inset 2px accent line for :focus-visible (error color for invalid). Buttons use an internal currentColor line; sidebar shell controls keep a thin inset keyboard outline. Links and uncustomized focusable elements retain visible focus. Switch focus stays within track. Forced-colors restores explicit system outlines. No global removal of focus.
- Composer: focus belongs to the wrapper (#2A2138); textarea has no independent outline or shadow. VP-11C replaces the draft-dependent grid with a stable two-column layout. A noninteractive mirror measures wrapped text, so the live textarea transitions only to a new height (44–144px, 200ms shared motion) without being reset to zero. Tools stay aligned to the lower edge, with 44px targets and radius 13px. The wrapper uses radius 18px. Preserve native submission, hint, maxlength, pending/disabled and focus semantics; reduced motion disables the height transition. No API, permission or passkey changes.
- Regression coverage: actual mobile rail geometry and keyboard focus, public/admin composer focus, first character geometry, multiline growth, maximum height and scroll, and clearing the draft. Physical Safari remains manual acceptance; do not claim it from Chromium.

## VP-11D — shared control ownership (first consistency pass)

Legacy admin/account rules deliberately style controls without an `mz-*` class. SectionCapsule previously emitted unclassified buttons, allowing the fallback to override its transparent surface, border, padding and radius. Assign explicit shared classes to the rail, overflow choices and mobile navigation more button. Do not remove fallback styling from unrelated legacy controls. Keep the composer send surface solid in all interactive states and the active admin field label consistent with Quiet Focus. Browser assertions report exact computed geometry and paint at each width, including the absence of per-button borders. The rest of the visual consistency audit remains open until this regression gate passes.

## VP-11D — second consistency pass

Migrate the remaining plain visible form controls in admin record search/filter and the customer new support case to shared Input/Select/Textarea, preserving names, defaults, native constraints and submission. Audience pagination uses shared secondary Button. Fix the login surface specificity so the focused field background is #282033 in both login views; idle background remains unchanged. Use shared 18/13px geometry in platform selection (existing icon art, selected dark surface, moving indicator and platform behavior unchanged), 13px compact action icons and inset keyboard focus for disclosures. Test actual fields, platform radii and the existing workflows. No brand asset, global card, API, or security changes.

## Final gate

VP-11D completed successfully on 533e2cf (CI 47351448938); VP-12 visual acceptance at ccae5f5 and TX-01 green CI 47360912261 supersede the interim open audit statement above. See [current design lock](MZT_DESIGN_LOCK.md) and [acceptance record](VP-12_VISUAL_ACCEPTANCE.md).
