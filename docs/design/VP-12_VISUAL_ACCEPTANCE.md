# VP-12 — Visual acceptance, v2.1.1

Baseline 533e2cf: Toolchain CI 47351448938 succeeded (web 300 + admin 360 responsive checks; PostgreSQL 286 tests). Work-branch evidence contained metrics only, not screenshots. This pass opts in to PNG capture with [visual-qa]; ordinary work-branch pushes remain metrics-only.

## Findings addressed
- Customer summary reused the generic state map, rendering EMPTY as raw text. Use subscription-right vocabulary for all six account right states, neutral unknown fallback; new responsive empty-subscription fixture and unit test.
- Quiet Focus token contrast is now measured for focused fields, error/marker, capsule icons and composer marker; existing thresholds and geometry checks retained.
- Tooltips use the shared 9px radius, wrap long strings and are checked for viewport containment.

## Acceptance record

- VP-12 commit ccae5f5343f9b446c1e704fc5b15d00add6aa421: [CI 47354317275](https://github.com/skrskr7799-design/Vpnshop/actions/runs/47354317275) succeeded. [Artifact 15850479980](https://github.com/skrskr7799-design/Vpnshop/actions/runs/47354317275/artifacts/15850479980) contains 402 matrix PNGs plus four registration PNGs, 67 states and 670 responsive checks.
- Reviewed mobile/desktop contact sheets and selected 320px screens in the acceptance conversation. Visual acceptance with minor sticky capsule caption overlap observation; automated acceptance passed. This is Chromium synthetic evidence, not a physical-device test.
- TX-01 commit 59766348c07f16a95fa5f5740090f9b05c855b80: [CI 47360912261](https://github.com/skrskr7799-design/Vpnshop/actions/runs/47360912261) succeeded. Owner authorized merge after green CI; repeat full manual visual review not requested for copy-only changes.

## Remaining external gates
- Physical Safari: touch focus, 320–390px widths, scrolling/last message, software keyboard, animated composer, platform selection and overflow sheet; verify passkey enrollment/login and synchronized devices separately.
- No release, tag, merge, migration, credential or production changes in this pass.
