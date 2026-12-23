# OC-01 · MZT Operations Center

Stacked draft on work/rm-02-worker-scheduling at 2b5ac7496396442d4ca8ae1316326e06b853e7dc (PR 31). Implementation through 01fe03331044d3c62c49226cc401d1ce1c7264f0. For the final documentation-inclusive SHA use the draft head and the check suite for that exact commit. No merge or release authorization.

## Boundaries

The existing AdminWorkspace loads /observability only for OWNER, independently of /operations. Six query-string views keep the dashboard, commands and operational diagnostics intact. Only the session guard owns authorization. The lazy route uses the existing QueryClient, keys by principal and live session, consumes abort signals and uses zero inactive cache lifetime. Closing or hiding the view removes the observers. Going offline unmounts readings. Network restoration mounts fresh queries. A denied fetch invalidates the principal. Browser revocation detection depends on the next request or session check.

Single and Split Core share the existing internal admin-metrics segment. admin-api calls only http://prometheus:9090/api/v1 via Docker DNS. Incoming API requests addressed to the metrics-facing IP 172.30.77.11 are rejected except health and readiness. Preserve that address when deploying. No new ports, cross-network bridge, Edge route to monitoring, secrets, background process or Public API grants. The installed V2 CLI derives OPERATIONS_MONITORING=true for its mandatory Single/Core monitoring profile. Direct manual Compose defaults false and requires explicit opt-in when monitoring is enabled. A configured but unreachable target reports unavailable. No SQL business-table fallback. No schema, retention, process collection, command or scheduling changes.

## API and complete metric mapping

All paths below are GET under /api/operations/metrics. The same live admin cookie, IP boundary, rate limit, no-store and explicit OWNER test precede every aggregate read. Strict query keys. No redirects, caller URLs, selectors or PromQL. Upstream labels and error bodies never pass through. Only aggregate values cross the boundary.

|Path|Result|
|---|---|
|capabilities|monitoring, panel and SMTP flags, periods in seconds, point limit and definitions with fixed dimensions, source, unit, group and cadence|
|snapshot|One instant query, at and readings keyed by id with observedAt (scrape), lastSuccess (group success when available), status and nullable value|
|history|metric from exact registry and period in 900, 3600, 21600, 43200, 86400. Aligned Unix start, step, end and nullable points on success. Unavailable and disabled return an empty array|
|pulse|Four fixed scrape targets, last 30 slots every 30 seconds. No per-host labels|
|tiles|Four overview series with twelve five-minute slots|

[Registry](../apps/api/src/modules/admin/routes/metrics.registry.ts) is the executable full mapping, including the [31 allowed relations](../apps/api/src/lib/operational-metrics.ts), exact route templates, result classes, units and dimensions. [Presentation map](../apps/admin/src/center/data.ts) assigns each definition to a view. [RM-05 catalog](V2_RM05_METRICS_CATALOG.md) defines the source semantics. The 373 definitions expand as follows.

|Family|Mapping and meaning|
|---|---|
|regular, slow, growth|mzt_ plus id on postgres-operations, with growth ids suffixed by the selected relation and the corresponding fixed relation label. One group success flag and timestamp per cache. 30/300/900 s. Table and index bytes separate. Tuple estimates do not measure bloat|
|exporter|postgres_up, disk_used_ratio on proof volume, panel_enabled, backup_enabled, three proof ages, TLS seconds by origin. Unknown proof does not establish failure|
|up_*|Prometheus up for the five named targets. A failed scrape is distinct from a failed business operation|
|worker and panel|Worker progress, fallback, admission, route and verification metrics at 10 s. Global cooldown maximum and count remain unscoped. REVIEW is a separate state|
|public, admin, panel, smtp|Five-minute rate and increase over requests or attempts. p50/p95/p99 from histogram_quantile after summing bucket rates by le. Fixed result rates including limited for 429. HTTP route error share uses 5xx rate over measured traffic. No traffic yields unknown. Webhook counters by API|
|recording rules|SMTP sends and retries per minute, database growth slope in B/s, preserving negative growth. SMTP retry total is a counter|

Historical steps respect collection intervals with ≤720 points and up to 24 hours. Five-minute increases use non-overlapping windows. Missing slots stay null, including holes outside retained data. No history from orders or payments. A negative sentinel is unknown, zero remains valid. Known stale values are suppressed. Unavailable means acquisition failed, disabled means configuration, loading belongs to the client. A missing last good timestamp remains unknown. Shared reads use a 5 s cache capped at 32 entries, four concurrent flights per API process, no queue, four-second Prometheus timeout, 4.5 s abort and 512 KiB response limit. Identical callers share a flight until the last disconnect. No credentials in the cache. The frontend groups refreshes every 30 s with slower catalog, KPI and history refresh as appropriate.

## Component ledger

Private Forma commit b57d950e87be061ee5721dc5cf4358e56cad9c50. Files under oc01-sources verified by Git blob. Sources opened locally in Chromium. No lab files, demo timers, external chart runtime or private screenshots in the repository. Paths below relative to apps/admin/src/center. All use MZT colors, typography, geometry tokens and shared buttons. Range controls provide keyboard alternatives to pointer selection. Hidden views unmount, reduced motion removes transitions and snaps spring targets. Each row describes a port under review, without a claim of pixel equivalence.

### Astra Data & Telemetry · telemetry.html · 14ce626dddbb5a8bfdda2a43bc01bee29ef77c3c

Original selector for each is D with the exact title in column one.

|Title|Implementation|Mapping and adaptations|
|---|---|---|
|Пульс сервисов|Center.tsx Pulse|4 × 24 blocks, cross for failed scrape, selected row, grey for unknown. 30 s slots|
|Ошибки API|Figures.tsx Errors|Four route bars capped at 5%, full selected route above, compact mobile labels|
|Пул PostgreSQL|Figures.tsx Pool|84/77 ring, radius 58, server ceiling, separate lock waiters. No simulated wait queue or editable limit|
|Плотность событий|History.tsx Density|Rebin complete five-minute increases. Finest supported bin is five minutes|
|Возраст показаний|History.tsx Freshness|Last point pin and shaded missing tail relative to visible range. No fake delay slider|
|Сад очередей|Figures.tsx Garden|Original 336 × 158 trunk and alternating buds. Ready jobs, available mail, due access, due adoption and pending recipients remain independent. At most eight buds per branch, rounded up and exact count above. Unknown is a question mark|
|Масштаб всплеска|History.tsx Chart|Zoom around measured maximum with fixed vertical scale, clipping at range ends. Units are sample steps|
|Состав часа|History.tsx Density|12 hours and six ten-minute bins on sufficiently long event history. Heights scaled to measured totals|
|Точки в линию|History.tsx Morph|19 points, changing line widths and opacity. Slider or click. Negative series excluded|
|Счётчик пакетов|History.tsx Chart|Ten observed five-minute increments, no demo tick or extrapolated counter total|
|Пропуски сигнала|History.tsx Gaps and Trace|Split paths at absent points. No interpolated display toggle|

### Claude · claude.html · 638f0c39e15b4fe71051390763338dc39612b5b1

|Title and selector|Implementation|Mapping and adaptations|
|---|---|---|
|Что требует внимания .axh .ax|Center.tsx Dashboard|Persistent signals and counts. Details navigate without dismissal|
|Публичный статус сервисов .stp3|Center.tsx Pulse|Private collector state and 30 slots, no public uptime claim|
|Карточка раскрывается в экран .sx|Figures.tsx Expansion|Measured button rectangle to containing screen, radius transition, content reveal, URL back, Escape, focus restoration|
|Плитки показателей .kpi|Center.tsx Tiles|2 × 2, real sparklines, status in place of unsupported trend claims|
|Сегментное кольцо .seg40|Figures.tsx Ring|40 staggered strokes for proof volume utilization. No selectable demo values|
|Пружинный скраббер .scr|History.tsx Spring|0.12 attraction and 0.78 damping. Stop at rest, keyboard and pointer target local samples|
|График с периодами .ch2|History.tsx History and Trace|Period buttons, reveal and split fill, no bridging gaps|
|Таблица с сортировкой и графиками .tbl|Center.tsx Table and Mini|Sort grouped by unit. Relation history loads only for expanded row|
|Таблица с раскрывающимися строками .xrt|Center.tsx Table|Button disclosure, source, cadence, success and drill-down, shared with sortable table|
|Индикаторы статуса .stt|Center.tsx Dashboard|Attention count with static signal, no perpetual pulse|

### Astra Forma · forma.html · 7703b42b0749cc354e825b78ba907930582c2fdb

|Title and factory|Implementation|Mapping and adaptations|
|---|---|---|
|Память сервера study|Figures.tsx Storage|240 × 108 area split into two columns and a stacked pair. Top four selected sizes, area shares within selection, small labels moved to detail|
|Прищепка диапазона study|History.tsx Chart|Symmetric jaws, drag and range input crop loaded samples|
|Сводка до чека pattern|Figures.tsx Receipt|2 × 2 relation and storage type pivot, row shares, aggregate detail with history. No individual receipts|
|Раскрытие карточки add|Center.tsx ReliabilityNote|Plus/minus explanation with aria-expanded|
|Хронология add|Center.tsx Timeline|Selectable group timestamps, no inferred sequence of processing|

Deferred Forma Плиссе времени requires a signal distinguishing silence from missing samples. Переплёт задач requires a defensible synchronized flow mapping. Claude Живая лента событий lacks an authorized event feed. Пробный релиз belongs to future release management.

## Acceptance record

- PASS source identity, lazy build, geometry, actions, records, fields, format and Atelier including 31/31 originals. Admin entry gzip 140009 B JS and 25673 B CSS. Lazy Center approximately 12.04 kB JS and 2.66 kB CSS gzip.
- PASS local initial PostgreSQL 17 integration, 577 tests including owner, anonymous and lower roles, role change and session revocation. Tests subsequently extended to pulse, tiles and failure handling. Check final CI for final scope. Targeted flight and bucket tests passed. Promtool 3.16.0 checked 373 expressions plus the combined instant expression and ran synthetic up and zero queue samples. Live Docker Prometheus deployment INCOMPLETE due to disk exhaustion during image extraction.
- PASS synthetic Chromium smoke for six views at widths 320/360/375/390/430/768/1024/1360/1920, document width, Escape focus return, simulated tab hide, offline/reconnect, disabled and ADMIN redirect. Reproduce after building admin with Python Playwright and Chromium using `python ops/research/oc01/browser.py /tmp/oc01-results` from repository root. Use an empty private output directory. The lab intercepts browser requests, never contacts a live shop and runs outside CI.
- PARTIAL visual evidence in private owner archive only. 28 initial and 17 interactive source captures, 18 comparison pairs plus expansion sequence and mobile samples. Matched garden and storage distributions. Different fixtures on several charts, controls and text. Exact interpolation, touch, reduced motion, themes, collapse sequence and all-state matching remain outstanding.
- PARTIAL resource evidence. Cold overview issued one capabilities, snapshot, tiles, pulse and history request in the synthetic browser. One heap sample after navigation was 9741137 bytes. Disabled reload added capabilities only. ADMIN added no metrics requests. This does not measure server resource parity. Matched baseline, multi-session, long tasks, ongoing hidden and closed traffic, CPU, RSS/PSS, SQL, upstream payload and latency under Worker load remain INCOMPLETE.
- INCOMPLETE live Single/Split reachability and fault matrix, production-like Prometheus data correlation, customer cookie isolation and independent review. Keep draft pending final checks, technical and visual owner acceptance.

[RM-06](V2_RM06_EXTERNAL_RUNTIME_QUALIFICATION.md) inherits every unclosed RM-05 qualification with unchanged thresholds. The failed numerical envelope and incomplete soaks remain open. Verified upgrade of the signed v2.6.7 distribution remains a separate release gate.

## OC-01 Extended corrective pass

- Live panel observation/discovery/inventory and mail-ready age are disabled according to transport configuration. Durable outstanding jobs, contact reviews, mail queue counts and global cooldown evidence remain observable even when dispatch is disabled; these are not proof of a live integration.
- Snapshot duplicate keys invalidate only affected readings/source/group. Historical expressions require exactly one active configured target per job at each evaluation. Pulse/tiles reject ambiguous returned series per source/metric. No arbitrary replica aggregation.
- The supported installed Single/Core CLI always includes the monitoring profile; its derived capability cannot be overwritten by inherited shell variables. Direct manual Compose requires explicit OPERATIONS_MONITORING=true with monitoring enabled. No new deployment mode.
- Attention includes current-value portions of existing alert rules and explicit review/backlog signals. It does not claim Alertmanager firing state, nor infer an outage from missing evidence.
- Claude period ink and graph cursor restored; original spring timing, pointer values and gaps retained. Full matched browser comparison, all interactive states and deployed resource qualification are still open. This pass does not close RM-05/RM-06 or authorize release.

## OC-01F — deployed acceptance harness

The existing V2 deployment smoke job now reuses its locally built candidate images in `ops/scripts/oc01_acceptance.py`. Runs only on an exclusive GitHub-hosted disposable runner, using preflight-derived Single and Split Core private-link Compose configurations, temporary secrets, local TLS and actual OWNER bootstrap/2FA. Checks the HTTP boundary, no published monitoring ports, real stable aggregate correlation, zero and historical availability, disabled integration semantics, upstream outage/recovery, explicit Monitoring OFF and session logout. The 35-second closed/open controls use the same candidate and equal scheduled /api/me workload, with cgroup CPU/memory/I/O observations, database transaction deltas and descriptive request latencies. No asserted PSS, statement counts, worker drain, host-wide 2 vCPU/4 GiB enforcement, full remote Edge link or six-hour endurance. Existing Single/TLS/standalone checks remain unchanged. The smoke job timeout is extended to accommodate two short disposable deployments, not to weaken a product budget. Result remains pending until CI executes this harness on the exact candidate. Full visual fidelity, multi-role live cookie proof beyond existing PostgreSQL suite, loaded worker drain and matched baseline qualification remain open. No RM-05/RM-06 threshold or release gate changes.

## OC-02 — visual completion candidate

The source-pinned three deferred studies are now implemented in the lazy Operations Center: Forma 109 (TimePleat), Forma 110 (TaskBraid) and Claude feed (LiveFeed). No additional endpoint, query, dependency, polling timer, SQL or permission. TimePleat uses only existing five-minute event increases, the last 40 windows, preserves nulls and compresses only observed zero geometrically; the displayed duration never changes. TaskBraid retains the original 92-point three-lane interpolation; exact current ready/access/adoption counts are displayed separately, decorative intersections do not assert task dependencies. LiveFeed records bounded changes of fixed aggregate snapshot readings only since mounting the overview, with original dot/row/entry motion, filters and hover hold plus explicit pause; no personal payment event or inferred event time. Six displayed rows, 24 retained changes; no data persisted. This is an aggregate observation feed, not an authorized business event log. Initial readings establish a baseline. The earlier deferral of raw events/dependency evidence remains applicable; these are explicit data-safe adaptations, not literal business-event equivalence. Original geometry widths restored for expansion/scrubber. Unit tests cover zero vs missing, bounded observations and lane endpoints; browser script includes responsive and interactive captures. Final rendered comparisons, full CI and resource remeasurement are pending; no visual PASS or release approval is claimed.

OC-02 browser acceptance is also wired into Toolchain CI via `apps/admin/scripts/center-browser-smoke.mjs`. It uses the real built application, closed registry fixture, actual snapshot cadence, pause/filter checks, keyboard sliders, missing samples, responsive widths, reduced motion, hidden/OFF and non-OWNER guard. Captures go to the existing opt-in visual artifact under `oc02/`. No new browser dependency. Await exact-head CI before interpreting this as PASS.

### OC-02 review and corrective candidate

Exact previous head `bcead8563e233c82284e5bfdd916bd6173e770fd`: all six workflows PASS, including real-bundle browser acceptance and Single/Core deployed functional acceptance. Push Toolchain run 51106191507, deployed run 51106212624. Center lazy gzip JS 14.55 kB / CSS 3.04 kB; admin entry remains 140.01 kB. Six measured containers, 35-second open window: Single CPU 3.56→3.30% of one core, Core 3.55→3.57%; Admin API memory 73.46→74.71 MiB and 74.02→73.17 MiB; p95 5.459→5.853 ms and 5.681→5.972 ms; eight HTTP reads in both runs. Different runners and short windows: descriptive, not a matched client CPU or production capacity test.

Reviewed actual OC screenshots from artifact 17570290935 (desktop and mobile). Timestamp dashes traced to milliseconds in browser fixture; fixed to Unix seconds with explicit formatted-time assertions, invalid epoch guard and shared chronograph clock role for feed. Pleat duration is exact minutes. Forma study spring 220 / exp(-19dt) / 32 ms cap and click/drag surface restored, with existing keyboard range, reduced motion and frame cleanup. Storage selection follows object identity as samples reorder; zero size distinct from no samples. The browser scenario now covers all six views × nine widths, actual pointer click, reduced motion and a full hidden refresh interval. Dedicated small OC screenshot artifact opt-in via [oc-visual]; full existing visual suite and guards remain unchanged. Source waveform data are intentionally different from the lab's invented speech/task values. Raw business events and dependency graph still out of scope. Visual pixel equivalence across all components, loaded resource qualification and owner review remain open; this corrective candidate requires fresh CI and screenshot review.
