# MF-02G1 — Final acceptance evidence pass

Baseline: ff960a6, Toolchain CI 47687876719 success. 724 unit/contract/integration tests, 780 viewport checks (web 380, admin 400), geometry lab 12 viewport/DPR combinations, forced-colors fallback. 130 source files / 119 radius declarations / zero lexical geometry violations. Native auth navigation exceptions remain deliberate. No PNGs on this work-branch run.

| Metric | Web | Admin |
|---|---:|---:|
| Entry JS gzip (build display, decimal kB) | 153.14 | 139.25 |
| Entry CSS gzip (decimal kB) | 16.31 | 22.76 |
| Login median LCP | 1592 ms | 1508 ms |
| Login median CLS | 0.0139 | 0.0009 |
| Dashboard median LCP | 2260 ms | 2172 ms |
| Dashboard median CLS | 0.0016 | 0.0000 |

Existing entry budget 153600 bytes remains unchanged. OAuth login fixture median CLS 0.1026 exceeds the 0.1 review target; current mandatory gate covers ordinary web login only. Do not claim all routes meet CLS target. Gather shift sources for all measured routes over target; printed class/tag/rect metadata only. Investigate before changing layout or broadening mandatory gates.

G1 adds real browser measurement of both inline confirmation controls during a held synthetic access response, 1 CSS px tolerance, 44 px minimum, busy lock, duplicate click and Escape guard. Existing unknown/replay and exact request count checks retained. The actual application styles are used; no production execution or CSS change. Request full PNG evidence using [visual-qa] commit marker. Compare actual screenshots against approved geometry/action contracts; do not infer pixel acceptance from CI. Physical Safari, unsupported shape fallback on actual devices and visual owner acceptance remain open. Real payments disabled and cross-reload/relogin recovery explicitly deferred; no expansion of F scope. G1 CI pending.

Next: review G1 evidence, identify OAuth CLS source and make a narrowly scoped correction if reproducible. Complete G acceptance only with documented remaining limitations. MF-03 format system remains next after acceptance; no main or release change.

## MF-02G2 — OAuth callback layout stability

G1 CI 47689410419 passed: 724 tests, 780 viewport checks, 468 screen PNGs plus geometry lab, actual pending bounds/lock/Escape check passed. Artifact 16004637533 (102320533 bytes). Entry JS remains 153.14/139.25 kB gzip. Normal login median CLS 0.0141, OAuth callback 0.1026 (three reproductions). Shift evidence: signature panel grew 206→478→521 px, its top moved about 370→234→213, brand 264→127→106 at 390×844; first shift ~0.0875, second ~0.015. Narrow client callback layout anchor based on router location; preserve normal centered login, auth policy, lazy error registry, form availability and existing session handling. Anchor uses 632px nominal final scene height, responsive viewport/safe-area padding, natural vertical scroll; shorter callback variants may sit above center intentionally. Do not set fixed panel height, hide content or exclude shifts from metrics. Browser asserts anchor persists after URL consumption and ordinary login remains centered; wait for actual callback error before screenshot/performance capture. Add mandatory OAuth median CLS <=0.1 alongside ordinary login; no budget increase. New CI/full PNG requested. Physical Safari and manual pixel/owner acceptance still open; previous archive existence and logs verified, images not inspected in this environment. No new dependency/API/DB/main/release changes.

## MF-02 — automated technical acceptance

G2 Toolchain CI 47735575351 on 89e58c6 passed all steps. Geometry inventory 130 sources/119 radius declarations/zero violations; 12 lab width/DPR combinations and forced-colors fallback; Living Action actual pending bounds/lock/Escape passed; 780 responsive checks and 468 screen PNGs plus lab. Web/admin entry JS gzip 153.22/139.27 decimal kB (budget 153600 bytes). Web login LCP 1560 ms / CLS .0139; OAuth 1544 ms / .0075 (previous .1026, ~92.7% reduction); dashboard 2200 ms / .0016. Admin login 1488 ms / .0009; dashboard 2096 ms / .0000. Artifact 16024037095 (102326538 bytes). Automated MF-02 scope accepted; manual review of actual PNGs and physical Safari/WebKit remain release gates, not claimed complete. Durable/relogin recovery deferred; actual payment provider flow not enabled. No release or merge authorization. MF-03 design/audit may proceed independently.
