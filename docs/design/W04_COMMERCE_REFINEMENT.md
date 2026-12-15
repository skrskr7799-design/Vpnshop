# Wave 04 — Commerce Refinement

## Baseline

Wave 03 automatic acceptance: [Toolchain CI 49481511612](https://github.com/skrskr7799-design/Vpnshop/actions/runs/49481511612) at 671ac36c667c0ea1b70b0eca0762f42ab9b37aa2. [Full visual artifact](https://github.com/skrskr7799-design/Vpnshop/actions/runs/49481511612/artifacts/16853820191) is available; manual inspection and physical Safari remain separate gates. Intermediate PNG collection remains off by owner request.

## W04-01 — Source audit and scope

Reviewed admin order detail, finance navigation, order finance, payment transactions, attempts, cases, refund intents, current offers, publication schedule/history, and client commerce composition. Existing Foundation first.

| Surface | Finding / decision |
| --- | --- |
| Order detail | Shared Facts and Timeline, separate payment/period/delivery evidence. Preserve these distinctions; review composition in W04-04. |
| Payment movements and attempts | Shared adaptive Table, contextual status, money formatting, allocation details. Keep ledger and attempt tables distinct. Never imply an attempt is confirmed money. |
| Payment cases | Detail Facts and one contextual Action. No detached row approval here. |
| Refund intents | Table plus detached approval commands; actual GET returns EXPIRED but refundApprovalStatus lacked it. Reuse shared RecordCard/List/Facts, contextual status and exact existing financial preview. |
| Current offers | Existing overview displays prices/status/device limits; individual retire operations detached in management. Audit currentOffers and publication recovery before moving them; retain bulk action separately. |
| Publication schedule/history | Table + cancellation, retained publication recovery. Review action association, preserve editor/history and scheduling semantics. |
| Client orders, plans and subscriptions | Already use shared RecordCard/Facts and distinct execution/entitlement states. No blanket replacement. |

Server review: refund.request reserves against the confirmed capture; refund.approve rejects the initiator, expired/already approved intent and insufficient refundable balance. Approval is not provider execution. GET refunds exposes exact amount/currency, initiator, approval and expiry status. No UI inference of financial settlement.

## Plan

- W04-01: source audit and constraints (complete for scoped surfaces).
- W04-02: refund intent record-local actions, registry coverage and financial proof/negative paths.
- W04-03: tariff offers and publication-related action hierarchy; preserve recovery and protected editor.
- W04-04: cross-screen financial consistency; keep appropriate tables, inspect details and role boundaries.
- W04-05: full acceptance, unchanged entry budgets, source guards, API/DB and responsive matrix, full PNG only at final acceptance.

## W04-02 candidate

Refunds now use RecordList/RecordCard/Facts with an amount title from existing financialPreviewAmount (unknown never becomes zero), full ID, currency, expiry, and centralized refundApprovalStatus including EXPIRED. Individual approval belongs only to eligible record; existing action title, refundId, order version, financialFacts, retainWhileActive, activity callbacks, permission and stale-read protection retained. Reservation remains a separate order-level action. No provider execution, API, backend, policy, dependency, protected CSS or budget changes. Existing first-page read scope remains unchanged; pagination of refund intents is a separate follow-up if needed.

Expanded synthetic browser fixture includes other-initiated, self-initiated, expired and approved-awaiting-provider records and asserts exact card association and status. Existing reserve form and role checks remain. CI pending; no PNG collection. No main merge or release.

### W04-02 status lab correction

CI [49486223999](https://github.com/skrskr7799-design/Vpnshop/actions/runs/49486223999) stopped at the UI unit test: 159 original lab rows vs 160 runtime registry entries after adding refundApprovalStatus.EXPIRED. Preserve the original HTML and SVG geometry. Explicitly separate the one reviewed post-baseline entry from historical parity; keep all 159 historical rows, unique identities, exact labels/tones/symbols and all original geometry checks. The generated Atelier lab still covers the entire runtime registry and specifically verifies the new expired status. No production, budget, dependency or workflow changes in this correction. Full CI pending.

## W04-03 candidate

W04-02 accepted on green [49491835060](https://github.com/skrskr7799-design/Vpnshop/actions/runs/49491835060) at 81a22fa2667a993226dc9867bdd12f5bb9b02d22. Reuse existing published offer composition; one PlanOfferAction rendered inside each current offer through PlanDetail's offerAction slot. Keep original command titles, plan revision, offer ID, stale read state and retainWhileActive. Bulk retirement remains separate and still available for an active plan even with no current offers. Schedule uses RecordList/Card/Facts with contextual offerPublication status, existing fields and cancel action on the same first pending record (existing eligibility preserved). Publication editor, historical tables, schedule editor, API, permissions, protected CSS and publication recovery store unchanged. The existing recovery store tracks publish/schedule/draft update; retire/cancel keep their existing Action-local command recovery. Add 10-width row association and role-negative checks; no PNG on this pass. CI pending.

## W04-04 candidate

W04-03 accepted on [Toolchain CI 49496009356](https://github.com/skrskr7799-design/Vpnshop/actions/runs/49496009356) at 6cd74dc2cbc1d804f1147886d8d30acd2e30c2bd. Cross-screen review: finance navigation already uses NavLink; order detail retains independent attempt/allocation/period/fulfillment timeline; payment and movement journals remain adaptive tables. Allocation disclosure label now explicitly describes its content rather than implying navigation to an order. Client confirmed refunds are read-only shared RecordCard/List/Facts in a distinct section, outside checkout controls. Confirmed captures remain within the associated payment attempt Timeline and reuse RecordFacts. Only actual server-confirmed facts are rendered; no new inference of settlement or amount calculations. Existing payment handlers, order states, permissions, protected components and CSS unchanged. Visual fixture supplies one confirmed refund and capture and exercises separation on all existing viewport widths. Existing first-page admin refund read scope remains a documented follow-up; no pagination redesign. No PNG collection; full acceptance next.

## W04-05 — Final acceptance candidate

W04-04 accepted on [Toolchain CI 49499907263](https://github.com/skrskr7799-design/Vpnshop/actions/runs/49499907263) at 1078a8f0cbc66cad1a49bdef09203b163fadf569. Verified job 152387429547: 774 unit (65 shared + 115 API + 390 UI + 142 admin + 62 web), 65 contract, 460 PostgreSQL integration = 1299 passing tests. 440 web + 830 admin viewport checks = 1270. Geometry: 166 files, 146 radius declarations, 0 violations. 31/31 protected originals; six format blobs + hero unchanged. Zero new error gaps or unclassified sites. Finance record browser checks passed.

Entry gzip bytes vs W03 reference: admin CSS 25728 / 28672 (0), web CSS 17638 / 25600 (0), admin JS 143244 / 153600 (-4), web JS 135055 / 153600 (-4). No ceiling changes. CI median LCP web login/OAuth/dashboard 1636/1636/2460 ms, admin login/dashboard 1552/2432 ms; CLS .0138/.0074/.0000/.0228/.0071. Small LCP variation vs W03 is observed, not a claimed field performance improvement.

Final candidate changes test/evidence/documentation only. Add dedicated refund records and protected approval review to existing admin visual matrix, verifying exact intent, amount, provider distinction, mandatory proof and no execution during preview. Add a focused client confirmed-refunds viewport capture without replacing order overview. Check required commerce PNGs at 320/390/1440 and refund form-end evidence using existing captureEnd. Full PNG enabled by [visual-qa], no workflow change. Final CI and manual PNG review/physical Safari remain separate gates. Existing first-page refund read scope remains deferred. No main merge/release; Wave 05 follows acceptance.
