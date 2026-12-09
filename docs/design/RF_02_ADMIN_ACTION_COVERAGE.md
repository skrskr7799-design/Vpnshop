# RF-02 — Admin action coverage inventory

Source audit at 2d8bee8cb65cfddc20161b00589a44640219c068. All 12 non-test TSX files under apps/admin/src reviewed for routes, List/Table call sites and standalone action/disclosure/read surfaces. Lexical totals: 21 List call sites in AdminWorkspace; seven Table call sites in views/actions/Audiences (one is inside List, six independent); 34 Route declarations in AdminWorkspace and three in App (includes wrappers and fallback, not 37 distinct screens). This is a source inventory, not a completed browser or real-device visual acceptance.

## 21 shared List sites

RF-02A supplies the common read toolbar to all of these by composition; integration CI and per-screen verification are not implied by coverage. Each site needs a permission/data/empty/pending/error/desktop/mobile review. Only existing capabilities should be surfaced; do not add fictitious search/filter/create actions.

| Site | Source | Remaining review |
|---|---|---|
| /users | Users | Manual registration disclosure, compact Identity rows, exact lookup/reset, return focus |
| /users/registrations | workspace routes | Registration-specific commands and permissions, filters, count |
| /users/:id/periods | workspace routes | Nested records, title, field density |
| /users/:id/notices | workspace routes | Notice list/actions, retain write permission |
| /users/:id/sessions | workspace routes | SessionCards, revoke proof and state |
| /orders | workspace routes | Exact lookup, finance-gated lookup kinds, filters, order identity |
| /orders/:id/finance | OrderFinance | Financial facts, return navigation, filters |
| /payments | workspace routes | Transactions, finance permission, financial navigation |
| /payments/attempts | workspace routes | Attempt filters, navigation and status |
| /payments/cases | workspace routes | Review case status and filters |
| /subscriptions | workspace routes | Subscription records, filter/refresh |
| /jobs | workspace routes | Fulfillment filters, pending/overdue semantics |
| /plans | workspace routes | PlanCreate as contextual action (plans:write), compact tariff composition |
| /support | SupportCaseList | Existing ticket composition, assignee filter, polling |
| /audit | workspace routes | EventLog, actual filter/read actions, no unnecessary field toggle |
| /staff | workspace routes | StaffOnboarding invite/create, compact identity, staff permissions |
| /staff/:id/sessions | workspace routes | SessionCards and revoke actions |
| /security | OwnSessions | Embedded session list; preserve locked TOTP/recovery flow |
| /operations/inventory | Inventory | History list; separately scoped start/cancel/apply commands |
| /operations/inventory/:id | workspace routes | Findings, row actions and permission gating |
| /operations/panel-access | workspace routes | Operation history and review actions |

## Independent surfaces outside List

| Surface | Source | Decision / acceptance |
|---|---|---|
| Offer versions | views.tsx PlanDetail | Compact read toolbar where appropriate; preserve immutable history, publication and pagination |
| Scheduled publications | actions.tsx PlanActions | Review existing table and ActionRail; keep explicit publish/schedule recovery |
| Refund intents | actions.tsx Refunds | Review read/list controls; retain refund confirmation, idempotency and finance permission |
| Recipient preview | Audiences.tsx Confirmation | Review density/pagination/read controls; never obscure recipient count or proof |
| Campaign results | Audiences.tsx CampaignResults | Compact result controls and pagination |
| Per-client outcomes | Audiences.tsx Audiences | Local outcomes, no fake refresh; preserve result count |
| Saved segments / recent campaigns | Audiences.tsx Audiences | Review independent list navigation; keep audience selection, preview and batch operation semantics |
| Notification center | NotificationCenter.tsx | Compact contextual controls only where existing actions warrant them; preserve per-notice acknowledgment, unread state, cursor and dialog |
| Ticket side rail | AdminWorkspace.tsx SupportRail | Review list header/refresh if useful; preserve selected ticket, filter context, approved identity |
| Ticket detail | views.tsx SupportDetail | Existing independent ActionRails for message/history navigation; preserve conversation and command composition |
| Services / inventory summary | AdminWorkspace.tsx Operations/Inventory | Review standalone read controls and freshness timestamps; keep diagnostic detail disclosures, explicit start/cancel/adoption and navigation |
| Dashboard | views.tsx Dashboard/RecentUsers | Shared client identity and redundant glyph removal; no artificial filter toolbar on metrics |
| Staff passkeys | StaffPasskeys.tsx / OwnSessions | Review compact add/read controls without changing proof, supported state, or locked recovery |
| Customer detail / staff detail / settings | AdminWorkspace.tsx, actions.tsx | Keep protected capsules, ActionPortal, CommandDock, semantic section actions; review only genuine redundant controls |
| Global exact client search | AdminWorkspace.tsx CustomerSearch | Keep independent command palette and keyboard shortcut; not a list filter |
| Auth/entry and execution/recovery | App, session, commands, publication-recovery, WorkspaceOpening, main | Exclude from list toolbar migration; preserve explicit confirmations and existing status semantics |

## Work sequence

RF-02B: contextual creation (manual registration, PlanCreate, staff invite/create), compact clients/staff/tariffs and dashboard Identity. RF-02C: validate all 21 List sites and address independent table/list surfaces, notifications, audiences, service and support rails. RF-02D: cross-screen acceptance: 0/1/multiple actions, 44px touch targets, responsive layout, keyboard/accessible names and focus, filter/search persistence, draft/confirmation state, no denied-data exposure, stable real refresh, pagination, nested list scope, desktop full fields, OWNER/ADMIN/SUPPORT capabilities from actual fixtures, no duplicate headings; final full visual archive at RF-05. For every surface record implemented/excluded with reason and exact CI evidence. Do not force a capsule onto all controls: contextual actions and read controls are independent from tabs, security proof, financial/critical mutations and irreversible confirmations. The explicit owner rule remains one action = standalone button, multiple actions = capsule. Do not mark RF-02 complete solely because common List changed.

### RF-02A validation correction

Run 47996191669 stopped during admin browser smoke due to a DOM-valued applied-filter assertion returned by value via CDP. Explicit Boolean assertion and per-width capsule control bounds added. The shared component is not accepted until the new run is green; all individual coverage rows still require RF-02B/C/D verification. Desktop singleton after mobile all-fields control is hidden uses a standalone visual treatment.

RF-02A correction 2 (CI 47997485678): previous fix progressed through real refresh lifecycle. Later registration test used a removed list-header selector; now checks actual toolbar, results, and registration order, including absence of duplicate heading. Full admin CI acceptance still pending; no additional surface marked accepted.

RF-02A shared component CI 47998871486 green. RF-02B1 implements creation panel for users, plans and staff plus first identity/record layout pass and dashboard glyph removal. All three route rows remain pending new CI and final per-screen review. Independent surfaces unchanged.

RF-02B1 lint correction: CI 48001356432 passed all TypeScript checks but stopped on four redundant escapes in two new test expressions. Fixed without weakening lint. Added compact plan row browser assertion. All RF-02B surfaces remain pending full CI.

RF-02B1 accepted by CI 48005412136. RF-02C1: offer history, services snapshot and support side rail implemented with ReadListToolbar; reuse refresh control in shared List. All three await new CI; remaining independent surfaces untouched. No claims of visual acceptance.

### Whole-admin scope and RF-02C2A candidate

Owner explicitly requires every admin screen, including nested routes, dialogs, all card variants and unstyled action buttons (LIVE-21/22/23 in RF_LIVE_REFINEMENT.md). Audit actual computed variants as well as source primitives; preserve intentional links and protected command/confirmation/navigation components. Main ticket queue and side rail require separate record consistency pass, without changing approved ticket detail/conversation. RF-02C1 CI 48010338117 passed. RF-02C2A: notification read controls, segment creation/read controls, campaign list/results with shared processing progress, compact independent recipient/outcome/refund records and CSV action variant implemented; exact new CI and per-screen review pending. Recipient preview remains a protected confirmation surface (no fake refresh or cursor), per-client local outcomes have no fake refresh; scheduled publication, passkeys and remaining independent panels still to review. No blanket claim of card or action acceptance.

RF-02C2A correction: CI 48031438246 passed 505 unit tests and all pre-browser gates; browser smoke stopped on invalid numeric CSS attribute selector. Correct native progress property assertion and strengthen actual cursor read verification. Per-screen acceptance remains open; no tests disabled.

RF-02C2A accepted in CI 48050713715 on 18498064dbac6077425e1dc0fbeb57d2e12b4556: 505 unit tests, 820 viewport checks. RF-02C3A: shared compact ticket card in main mobile list and nested support rail, name then existing authorized email, 32px avatar, ellipsis and fallback; desktop table and mobile full fields retained, original focus/filter/pagination semantics. Source guard and browser tests added; CI pending. The approved ticket detail and conversation remain protected. Full nested/card/action inventory and RF-03 still open.

RF-02C3A correction: [CI 48053822966](https://github.com/skrskr7799-design/Vpnshop/actions/runs/48053822966), job 147434054005, stopped at admin typecheck TS2559 (views.tsx:207). Generic Row uses an unknown-valued index signature and does not explicitly declare the optional identity properties. Pass customer/customerIdentities explicitly into the narrow presentation adapter; retain unknown validation, masking, strict typing, design and all tests. New CI required; previous run did not reach browser or unit acceptance.

RF-02C3A correction #2: [CI 48057336078](https://github.com/skrskr7799-design/Vpnshop/actions/runs/48057336078), job 147446139709, passed typecheck, lint, source guards, build, 507 unit tests, API contracts, PostgreSQL integration and 410 web viewport checks (web dashboard CLS 0.0000/LCP 2360ms). Admin smoke reached line 1208 after successful four-width compact record checks, mobile full mode, desktop table, selected nested rail and fit check. Failure was test text mismatch: SupportDetail already exposes “К обращениям”, not generic Detail's “К списку”. Preserve existing UI and use actual accessible text. Add explicit compact mobile return-focus assertion alongside desktop focus; no thresholds or tests relaxed. Full admin smoke and physical device acceptance still open.

RF-02C3A green: CI 48060027135, 507 unit/820 responsive checks, shared ticket record and focus verified. RF-02C3B: shared inventory ProcessingProgress with unknown counts, publication and offer-history compact records without fictitious refresh, staff passkey shared records and scoped actual actions; protected proof and command flows unchanged. New CI pending. Still review remaining nested finance, diagnostic and generic records, actual visual action variants and all per-screen acceptance in RF-02D/RF-03.

RF-02C3B green: CI 48064110393, job 147469509890, 507 unit/820 viewport checks. RF-02C3C: common List ordinary table-based routes now use existing recordCards mobile geometry; customer/staff/plan/ticket/audit/session special renderers excluded. Nested finance and inventory finding full-fields mode, actionable diagnostic groups and explicit navigation, no new read endpoints. Existing flat service observations deliberately retained per browser no-outline guard. Browser/source coverage added, candidate CI pending. Whole-admin RF-02D and RF-03 visual action audit still open.

RF-02C3C accepted in CI 48066888527, 507 unit/820 viewport checks. RF-02D1 matrix (OWNER, pending CI): 21 List routes with 22 states (finance transactions/attempts), 10 widths, 220 explicit action checks; zero pending and single real refresh tested separately. Existing visual QA grows to 46 admin states / 460 widths. The following expectations are source-derived, not yet browser-accepted for this commit:

| Screen | Mobile actions | Desktop actions |
|---|---|---|
| users | Поиск записи; Фильтры; Обновить список; Все поля; Ручная регистрация | Поиск записи; Фильтры; Обновить список; Ручная регистрация |
| user-registrations | Обновить список | Обновить список |
| user-periods | Обновить список | Обновить список |
| user-notices | Обновить список | Обновить список |
| user-sessions | Обновить список | Обновить список |
| orders | Поиск записи; Фильтры; Обновить список; Все поля | Поиск записи; Фильтры; Обновить список |
| order-finance | Фильтры; Обновить список; Все поля | Фильтры; Обновить список |
| order-finance-attempts | Фильтры · применены; Обновить список; Все поля | Фильтры · применены; Обновить список |
| payments | Фильтры; Обновить список; Все поля | Фильтры; Обновить список |
| payment-attempts | Фильтры; Обновить список; Все поля | Фильтры; Обновить список |
| payment-cases | Фильтры; Обновить список; Все поля | Фильтры; Обновить список |
| subscriptions | Фильтры; Обновить список; Все поля | Фильтры; Обновить список |
| fulfillment | Фильтры; Обновить список; Все поля | Фильтры; Обновить список |
| plans | Фильтры; Обновить список; Все поля; Создание тарифа | Фильтры; Обновить список; Создание тарифа |
| support | Фильтры; Обновить список; Все поля | Фильтры; Обновить список |
| audit | Фильтры; Обновить список | Фильтры; Обновить список |
| staff | Фильтры; Обновить список; Все поля; Добавление сотрудника | Фильтры; Обновить список; Добавление сотрудника |
| staff-sessions | Обновить список | Обновить список |
| security | Обновить список | Обновить список |
| panel-inventory | Обновить список; Все поля | Обновить список |
| panel-adoption | Обновить список; Все поля | Обновить список |
| panel-access-review | Фильтры; Обновить список; Все поля | Фильтры; Обновить список |

Independent read controls, role-specific permission states (ADMIN/SUPPORT) and whole-admin visual action audit are not covered by this OWNER matrix alone. Existing protected navigation and proof components unchanged. RF-02D2/RF-03 remain open.

RF-02D1 accepted in CI 48072664075, 507 unit / 870 viewport checks, 220 scoped action checks (OWNER fixture). RF-02D2 candidate: actual server permission arrays in separate ADMIN/SUPPORT matrix, 22 List scenarios for each role, permitted visible actions at 320/390/1280 and denied direct routes without protected GET; keyboard and independent read controls. Earlier restricted permission tests retained, role-actions.json records evidence. Candidate not accepted until CI passes. Next RF-03 secondary actions/fields, then RF-03N mobile navigation (owner concept pending), RF-04 Atelier, RF-05 final acceptance. No sidebar redesign in this pass.

RF-02D2 accepted: CI 48075976151, job 147510958670; 507 unit / 870 viewport / 220 OWNER capsule checks / 102 role-evidence entries, including ADMIN/SUPPORT allowed/denied routes and keyboard/independent controls. RF-03A now addresses LIVE-04/17/18 without changing globally protected capsule styles. RF-03B residual action audit, RF-03N mobile navigation, Atelier and final physical/visual verification remain open.

RF-03A green: CI 48078855859, 507 unit / 870 viewport / 220 scoped capsule / 102 role evidence checks. RF-03B candidate: residual standalone secondary actions and shared navigation in notifications, recovery, staff, finance, TOTP cancel, independent density; zero/one/two support pagination styling; exact admin quiet literal inventory and browser affix month/day coverage. Physical Safari and final visual/nonempty pagination review pending. RF-03N follows after candidate CI acceptance and owner concept approval.

RF-03B accepted on CI 48085604383. RF-03C candidate: residual nested client security, explicit connection/device read states, one retry surface where real refresh already exists, tariff return/focus and source-read command guard, denied support heading/acknowledgement, shared count grammar. RF-03D visual/nested state acceptance follows, then RF-03N owner mobile concept. No backend or navigation redesign now; CI pending.

RF-03C accepted on CI 48093343214, job 147572666195. RF-03D candidate expands visual evidence to 65 admin states, including all customer/settings tabs, expanded forms, stale/denied device reads, three pages of support pagination and filtered return context. PNG enabled via existing [visual-qa] marker. Visual acceptance awaits inspection; physical Safari pending.

RF-03D automated acceptance on CI 48102150277 (650 admin viewport checks, 390 admin PNGs, full list/role matrix). Visual residual candidate: fix inherited desktop minimum widths (not scrollbar hiding), add inner-table/cell/status bounds regression checks; localize subscription fields, align fixture with actual DTO; capture form-end evidence. No visual or physical-device acceptance until evidence reviewed.

RF-03D residual accepted on CI 48108127320. Owner approved RF-03N MobileCommandDeck V1 for both shells. Shared component candidate only; integration and real browser acceptance follow. Existing List and protected navigation contracts retained.

RF-03N shared component green on 48120910684. Admin-only integration candidate: permission-filtered mobile deck, header, inert shell, route focus, keyboard clearance; updated real browser smoke. Desktop and client unchanged. CI pending; client migration follows after green.
