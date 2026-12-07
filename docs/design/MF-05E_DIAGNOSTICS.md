# MF-05E — Diagnostics

Scope: compose existing Facts, Format, ErrorSignal and Status; do not introduce backend probes or redesign. API authority remains unchanged. Read-only diagnostics must never expose raw arbitrary data, secrets, request bodies, provider errors or invented measurements.

E1: centralize reviewed operational reason captions; unknown reasons show neutral fallback without arbitrary raw code. Restrict service detail fields to current /operations/status contract (panel release version, worker ready), product technical details to typed feature/configuration fields and runtimeConfigVersion. Keep existing permission boundaries and observation timestamps. Do not modify credential enrollment, subscription links/QR or legitimate explicit recovery codes. Projection is defense in depth, not server-side redaction. Backend dashboard.routes.ts inspected at 55ec7d3.

E2: audit remaining diagnostic call sites, check unknown/absent values and responsive disclosure layout; verify CI. Do not widen scope to unrelated business records or change protected brand/chronograph/capsules.