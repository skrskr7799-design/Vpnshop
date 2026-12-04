# VP-12 — Visual acceptance, v2.1.1

Baseline 533e2cf: Toolchain CI 47351448938 succeeded (web 300 + admin 360 responsive checks; PostgreSQL 286 tests). Work-branch evidence contained metrics only, not screenshots. This pass opts in to PNG capture with [visual-qa]; ordinary work-branch pushes remain metrics-only.

## Findings addressed
- Customer summary reused the generic state map, rendering EMPTY as raw text. Use subscription-right vocabulary for all six account right states, neutral unknown fallback; new responsive empty-subscription fixture and unit test.
- Quiet Focus token contrast is now measured for focused fields, error/marker, capsule icons and composer marker; existing thresholds and geometry checks retained.
- Tooltips use the shared 9px radius, wrap long strings and are checked for viewport containment.

## Acceptance still required
- Confirm CI and inspect its new PNG evidence (not yet reviewed at this commit).
- Physical Safari: touch focus, 320–390px widths, scrolling/last message, software keyboard, animated composer, platform selection and overflow sheet; verify passkey enrollment/login and synchronized devices separately.
- No release, tag, merge, migration, credential or production changes in this pass.
