# VP-11A / VP-11B — MZT Soft Geometry & Quiet Focus

Approved owner concept, 2026-12-04. Follow the existing MZT V5 palette and preserve large cut surfaces.

- Mobile SectionCapsule: rail #211B2B, radius 18px, 4px padding; each target 44–49px wide and at least 46px high, painted indicator 2px narrower and 38px high, radius 13px, #BAA0E4 fill, #21162F icon. Full-width track translation, 280ms shared motion, plain #C9BBDD caption, no decorative border or shadow. Preserve section IDs, overflow dialog and desktop tabs.
- Quiet Focus: controls retain their existing accessible border, 9px radius, focused background #282033, 180ms background transition, single inset 2px accent line for :focus-visible (error color for invalid). Buttons use an internal currentColor line; links and uncustomized focusable elements retain visible focus. Switch focus stays within track. Forced-colors restores explicit system outlines. No global removal of focus.
- Composer: focus belongs to the wrapper (#2A2138); textarea has no independent outline or shadow. This pass intentionally leaves data-expanded, autosizing and action placement intact for VP-11C. No behavior, API, permission or passkey changes.
- Regression coverage: actual mobile rail geometry and keyboard focus, public/admin composer focus. Physical Safari remains manual acceptance; do not claim it from Chromium.
