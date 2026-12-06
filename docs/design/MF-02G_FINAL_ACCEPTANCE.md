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
