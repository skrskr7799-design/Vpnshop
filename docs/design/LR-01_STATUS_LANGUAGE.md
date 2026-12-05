# LR-01 — MZT Status Language / v2.1.3

Baseline: published v2.1.2, `e981d8de72b436e139e653d447f55ae00a7a2efe`. Owner approved Semantic SVG (variant C), centralized architecture with separate domain sets, and isolated experiments with a reversible baseline. LR-01A/B only; existing page rendering remains unchanged. Support short copy is approved; other labels are reviewable initial baseline.

## Architecture and scope

- 16 independently imported modules, 33 contextual registries, 149 entries (including contextual duplicates and UI-only states).
- Ten persisted status/result enums (56 entries) plus support priority checked against Prisma; shared DTO enums checked against Zod. Local projection codes (EXPIRING, ROTATING, LINK_DISABLED, VERIFIED, etc.) are not new API values.
- Each record carries short copy, detailed description, optional role override, tone and semantic symbol key. Explicit domain registry, typed getStatus, safe lookupStatus. Unknown never implies success.
- Use existing MZT CSS tokens. No root runtime mega-registry, no React or runtime shared dependency in registry data. Separate package subpaths.
- No schema, API, dependency, transition, access, business or production changes. Existing UI unchanged.
- LR-01C: implement 14–16px SVG symbols, semantic/compact/detailed component, static no-JS Status Lab and isolated alternatives. LR-01D/E: integrate by domain, preserve filters, histories, context, accessibility and reason details. LR-01F: visual and performance checks. LR-02: compact support header and observed layout defects.
- Open inventory follow-ups: dynamic admin command results, provider histories, discovery reason codes, raw diagnostics and generic valueText. Audit consumers before integration. Events, error codes, roles and identifiers are not automatically status enums. Keep literal user strings literal. Never infer readiness, payment failure or access from unrelated success.
- Experiments stay in lab until approved; preserve baseline, performance budgets and existing visual lock.

## Registry review

### supportStatus · 5

| Code | Label | Admin override | Tone | Symbol |
|---|---|---|---|---|
| `OPEN` | Ожидание | Ждёт поддержки | waiting | clock |
| `WAITING_CUSTOMER` | Нужен ответ | Ждёт клиента | attention | message |
| `IN_PROGRESS` | В работе | — | working | progress |
| `RESOLVED` | Решено | — | success | check |
| `CLOSED` | Закрыто | — | neutral | lock |

### supportPriority · 4

| Code | Label | Admin override | Tone | Symbol |
|---|---|---|---|---|
| `LOW` | Низкий | — | neutral | priorityLow |
| `NORMAL` | Обычный | — | working | priorityNormal |
| `HIGH` | Высокий | — | attention | priorityHigh |
| `URGENT` | Срочный | — | danger | priorityUrgent |

### orderStatus · 6

| Code | Label | Admin override | Tone | Symbol |
|---|---|---|---|---|
| `PENDING` | Ждёт оплаты | — | waiting | clock |
| `PAID` | Оплачен | — | success | wallet |
| `FULFILLED` | Выдан | — | success | check |
| `EXPIRED` | Истёк | — | neutral | hourglass |
| `CANCELED` | Отменён | — | neutral | cancel |
| `REFUNDED` | Возвращён | — | waiting | refund |

### orderState · 5

| Code | Label | Admin override | Tone | Symbol |
|---|---|---|---|---|
| `OPEN` | Открыт | — | waiting | folder |
| `ALLOCATED` | Зачтён | — | success | check |
| `EXPIRED` | Истёк | — | neutral | hourglass |
| `CANCELED` | Отменён | — | neutral | cancel |
| `LEGACY` | Архив | — | neutral | archive |

### paymentStatus · 12

| Code | Label | Admin override | Tone | Symbol |
|---|---|---|---|---|
| `PENDING` | Ожидание | — | waiting | clock |
| `PAID` | Оплачен | — | success | wallet |
| `CREATED` | Создан | — | neutral | plus |
| `SUBMITTING` | Отправка | — | working | send |
| `AWAITING_CUSTOMER` | Ждёт оплаты | — | attention | wallet |
| `PROCESSING` | Обработка | — | working | progress |
| `UNKNOWN` | Уточняется | — | attention | search |
| `SUCCEEDED` | Подтверждён | — | success | check |
| `FAILED` | Ошибка | — | danger | cancel |
| `EXPIRED` | Истёк | — | neutral | hourglass |
| `CANCELED` | Отменён | — | neutral | cancel |
| `REFUNDED` | Возвращён | — | waiting | refund |

### paymentAttemptStatus · 10

| Code | Label | Admin override | Tone | Symbol |
|---|---|---|---|---|
| `CREATED` | Создана | — | neutral | plus |
| `SUBMITTING` | Отправка | — | working | send |
| `AWAITING_CUSTOMER` | Ждёт оплаты | — | attention | wallet |
| `PROCESSING` | Обработка | — | working | progress |
| `UNKNOWN` | Уточняется | — | attention | search |
| `SUCCEEDED` | Подтверждена | — | success | check |
| `FAILED` | Ошибка | — | danger | cancel |
| `EXPIRED` | Истекла | — | neutral | hourglass |
| `CANCELED` | Отменена | — | neutral | cancel |
| `LEGACY` | Архив | — | neutral | archive |

### refundApprovalStatus · 2

| Code | Label | Admin override | Tone | Symbol |
|---|---|---|---|---|
| `AWAITING_APPROVAL` | Ждёт одобрения | — | attention | clock |
| `APPROVED_WAITING_PROVIDER` | Ждёт провайдера | — | waiting | clock |

### financeCaseStatus · 3

| Code | Label | Admin override | Tone | Symbol |
|---|---|---|---|---|
| `OPEN` | Открыт | — | attention | folder |
| `INVESTIGATING` | Проверка | — | attention | search |
| `RESOLVED` | Решён | — | success | check |

### moneyStatus · 8

| Code | Label | Admin override | Tone | Symbol |
|---|---|---|---|---|
| `WAITING` | Ждёт оплаты | — | waiting | clock |
| `UNKNOWN` | Уточняется | — | attention | search |
| `CAPTURE_RECORDED` | Оплачено | — | success | wallet |
| `LATE_CAPTURE` | Поздняя оплата | — | attention | clock |
| `REFUNDED` | Возвращено | — | waiting | refund |
| `PARTIAL_REFUND` | Частичный возврат | — | waiting | refund |
| `REVIEW` | Проверка | — | attention | search |
| `LEGACY` | Архив | — | neutral | archive |

### subscriptionRight · 6

| Code | Label | Admin override | Tone | Symbol |
|---|---|---|---|---|
| `ACTIVE` | Активна | — | success | check |
| `HELD` | Приостановлена | — | attention | pause |
| `SCHEDULED` | Запланирована | — | waiting | calendar |
| `EXPIRED` | Истекла | — | neutral | hourglass |
| `EMPTY` | Нет подписки | — | neutral | minus |
| `LEGACY_REVIEW` | Нужна сверка | — | attention | search |

### subscriptionWarning · 1

| Code | Label | Admin override | Tone | Symbol |
|---|---|---|---|---|
| `EXPIRING` | Скоро истечёт | — | attention | hourglass |

### deliveryStatus · 7

| Code | Label | Admin override | Tone | Symbol |
|---|---|---|---|---|
| `NOT_REQUESTED` | Не начата | — | neutral | minus |
| `SCHEDULED` | Запланирована | — | waiting | calendar |
| `WAITING` | Ожидание | — | waiting | clock |
| `READY` | Готово | — | success | link |
| `HELD` | Приостановлено | — | attention | pause |
| `EXPIRED` | Истекло | — | neutral | hourglass |
| `REVIEW` | Проверка | — | attention | search |

### panelAccessStatus · 5

| Code | Label | Admin override | Tone | Symbol |
|---|---|---|---|---|
| `QUEUED` | В очереди | — | waiting | clock |
| `DISPATCHED` | Отправлено | — | working | send |
| `REVIEW` | Сверка | — | attention | search |
| `CONFIRMED` | Подтверждено | — | success | check |
| `CANCELED` | Отменено | — | neutral | cancel |

### connectionState · 9

| Code | Label | Admin override | Tone | Symbol |
|---|---|---|---|---|
| `EMPTY` | Нет подписки | — | neutral | minus |
| `HELD` | Приостановлено | — | attention | pause |
| `EXPIRED` | Истёк срок | — | neutral | hourglass |
| `SCHEDULED` | Запланировано | — | waiting | calendar |
| `ROTATING` | Обновление | — | working | refresh |
| `LINK_DISABLED` | Ссылка отключена | — | neutral | lock |
| `READY` | Готово | — | success | link |
| `REVIEW` | Проверка | — | attention | search |
| `NOT_READY` | Не готово | — | waiting | clock |

### linkPolicy · 3

| Code | Label | Admin override | Tone | Symbol |
|---|---|---|---|---|
| `INHERIT` | По умолчанию | — | neutral | layers |
| `ALLOW` | Разрешено | — | success | shield |
| `DENY` | Запрещено | — | danger | lock |

### userStatus · 2

| Code | Label | Admin override | Tone | Symbol |
|---|---|---|---|---|
| `ACTIVE` | Активен | — | success | user |
| `BLOCKED` | Заблокирован | — | danger | lock |

### staffStatus · 3

| Code | Label | Admin override | Tone | Symbol |
|---|---|---|---|---|
| `ACTIVE` | Активен | — | success | user |
| `BLOCKED` | Заблокирован | — | danger | lock |
| `DEACTIVATED` | Деактивирован | — | neutral | lock |

### registrationState · 3

| Code | Label | Admin override | Tone | Symbol |
|---|---|---|---|---|
| `AWAITING_PASSWORD` | Нужен пароль | — | attention | key |
| `AWAITING_REVIEW` | На проверке | — | waiting | user |
| `EMAIL_CONFIRMATION` | Ждёт письма | — | waiting | mail |

### accountActivation · 3

| Code | Label | Admin override | Tone | Symbol |
|---|---|---|---|---|
| `PENDING` | Ждёт активации | — | attention | clock |
| `MANUAL` | Ручная | — | success | check |
| `ACTIVE` | Активирован | — | success | check |

### sessionState · 3

| Code | Label | Admin override | Tone | Symbol |
|---|---|---|---|---|
| `ACTIVE` | Активен | — | success | monitor |
| `EXPIRED` | Истёк | — | neutral | hourglass |
| `REVOKED` | Отозван | — | neutral | lock |

### emailState · 2

| Code | Label | Admin override | Tone | Symbol |
|---|---|---|---|---|
| `VERIFIED` | Подтверждена | — | success | mail |
| `UNVERIFIED` | Не подтверждена | — | attention | mail |

### credentialState · 3

| Code | Label | Admin override | Tone | Symbol |
|---|---|---|---|---|
| `ENROLLED` | Подключён | — | success | key |
| `NOT_ENROLLED` | Не подключён | — | neutral | key |
| `REVOKED` | Отозван | — | neutral | lock |

### offerPublication · 4

| Code | Label | Admin override | Tone | Symbol |
|---|---|---|---|---|
| `SCHEDULED` | Запланирован | — | waiting | calendar |
| `PUBLISHED` | Опубликован | — | success | check |
| `CANCELED` | Отменён | — | neutral | cancel |
| `SUPERSEDED` | Заменён | — | neutral | layers |

### offerSale · 2

| Code | Label | Admin override | Tone | Symbol |
|---|---|---|---|---|
| `ACTIVE` | В продаже | — | success | check |
| `INACTIVE` | Не в продаже | — | neutral | archive |

### fulfillmentJob · 9

| Code | Label | Admin override | Tone | Symbol |
|---|---|---|---|---|
| `PENDING` | В очереди | — | waiting | clock |
| `RUNNING` | Выполняется | — | working | progress |
| `DONE` | Завершено | — | neutral | archive |
| `FAILED` | Ошибка | — | danger | cancel |
| `CONFIRMED` | Подтверждено | — | success | check |
| `RETRY_WAIT` | Ждёт повтора | — | attention | refresh |
| `VERIFY_PENDING` | Сверка | — | attention | search |
| `NEEDS_REVIEW` | Нужно решение | — | attention | alert |
| `SUPERSEDED` | Заменено | — | neutral | layers |

### observationState · 3

| Code | Label | Admin override | Tone | Symbol |
|---|---|---|---|---|
| `FRESH` | Актуально | — | success | check |
| `STALE` | Устарело | — | attention | clock |
| `UNAVAILABLE` | Недоступно | — | danger | unplug |

### integrationConfig · 4

| Code | Label | Admin override | Tone | Symbol |
|---|---|---|---|---|
| `DISABLED` | Отключено | — | neutral | power |
| `CONFIGURED_UNVERIFIED` | Не проверено | — | attention | settings |
| `CONTRACT_BLOCKED` | Не допущено | — | danger | shield |
| `OBLIGATIONS_WITHOUT_PROVIDER` | Есть обязательства | — | attention | alert |

### featureAvailability · 3

| Code | Label | Admin override | Tone | Symbol |
|---|---|---|---|---|
| `ENABLED` | Включено | — | success | power |
| `DISABLED` | Отключено | — | neutral | power |
| `MAINTENANCE` | Обслуживание | — | attention | settings |

### panelInventory · 5

| Code | Label | Admin override | Tone | Symbol |
|---|---|---|---|---|
| `QUEUED` | В очереди | — | waiting | clock |
| `RUNNING` | Сканирование | — | working | progress |
| `COMPLETED` | Завершено | — | success | check |
| `CANCELED` | Отменено | — | neutral | cancel |
| `FAILED` | Ошибка | — | danger | cancel |

### audienceDelivery · 5

| Code | Label | Admin override | Tone | Symbol |
|---|---|---|---|---|
| `PENDING` | В очереди | — | waiting | clock |
| `SENT` | Доставлено | — | success | check |
| `CHANGED` | Данные изменены | — | attention | refresh |
| `NO_CONSENT` | Нет согласия | — | neutral | shield |
| `AUTHORIZATION_REVOKED` | Нет полномочий | — | danger | lock |

### noticeReadState · 2

| Code | Label | Admin override | Tone | Symbol |
|---|---|---|---|---|
| `READ` | Прочитано | — | neutral | check |
| `UNREAD` | Не прочитано | — | waiting | message |

### audienceResult · 4

| Code | Label | Admin override | Tone | Symbol |
|---|---|---|---|---|
| `REVOKED` | Сеансы завершены | — | success | lock |
| `COMPENSATED` | Начислено | — | success | check |
| `ALREADY_COMPENSATED` | Уже начислено | — | neutral | check |
| `INELIGIBLE` | Не подходит | — | neutral | minus |

### auditOutcome · 3

| Code | Label | Admin override | Tone | Symbol |
|---|---|---|---|---|
| `SUCCEEDED` | Выполнено | — | success | check |
| `DENIED` | Отклонено | — | danger | shield |
| `FAILED` | Ошибка | — | danger | cancel |

## LR-01C — Semantic SVG and Status Lab

Independent `@vpn/ui/status`, `@vpn/ui/status/style.css`, typed registry input and explicit dynamic boundary; 34 SVG geometries, 14/16/20 px compact/semantic/detailed modes. Existing MZT tokens, no animation or root import. The [standalone Status Lab](MZT_Status_Lab.html) shows all 149 entries with short copy, role overrides, tone, symbols, contextual demo screens, symbol atlas and isolated signal/capsule/monochrome and wording experiments. Detailed example uses registry description; full explanations remain in source. Native details and anchors only; no scripts or external resources. Tests check source/HTML labels, tone and SVG parity. No production consumers switched yet. CI and physical mobile review pending; experiments are proposals, approved support copy unchanged.

## LR-01D — Customer integration

Owner selected the base Semantic SVG variant; alternatives stay isolated in Status Lab. Customer support list/header/dock/history, order facts/list/overview, payment attempts, subscription summary and connection card, access operation result and email verification now use contextual registries. Previous context-free customer label map removed. Support header geometry intentionally unchanged until LR-02. Presentation distinguishes entitlement from observed delivery, uncertainty, expiry and link readiness without changing authorization, requests, payment flows or actions. Browser smoke and visual geometry assertions follow the semantic component. Remaining secondary badges (identity usability, unread counters, current period/device) and admin integration are separately reviewed; counters and identifiers are not states. CI pending.

### LR-01D CI correction

Run 47534984555 passed build, type checks, UI/web/API and PostgreSQL integration (286 tests), then failed in the new Chromium assertion: the fixture has order.moneyStatus WAITING and a separate payment attempt UNKNOWN. The test searched for the attention icon inside the order facts. Scope the unknown assertion to the payment-attempt history and independently assert the waiting order-money label, tone and SVG. No production code, fixture state or test gates changed. Full rerun pending.

## LR-01E1 — Admin contextual integration

Primary list/filter/detail paths now resolve explicit source + field registries. Support summary/list/dock/history and status choices, account summary, finance cases, order/payment/job projections, staff, sessions, publication and audit outcomes use Semantic SVG. API values and permissions remain unchanged. Admin order delivery is a fulfillment job projection, not owner delivery; tests distinguish both. Literal fields remain literal. Explicit command labels take precedence. Legacy generic valueText, source freshness/configuration, settings, enrollment, dynamic command results, audience/notification states and discovery diagnostics are scheduled for LR-01E2 before full acceptance. No blanket raw-code substitution. CI pending.

### LR-01E1 CI correction

Run 47538013727 passed build, type checks, unit and database integration (286 tests), customer Chromium smoke and 380 viewport checks, but admin Chromium failed at the former HIGH priority SVG selector. The new Semantic SVG has no legacy data-priority attribute. Keep client identity, avatar and profile assertions; separately require the HIGH priority chip's known attention status, label, visible SVG and exact priorityHigh path. Scope OPEN support status to the summary top and verify its waiting tone and label. No production code, fixture data or CI gates changed. Full rerun pending.

## LR-01E2 — Special admin status surfaces

Prior CI 47539161768 succeeded. Service freshness, disabled observation, provider configuration, feature availability and maintenance, registration/link permissions, own 2FA, refund intents, access operations, audience delivery and operation results, and urgent notification priorities now use shared contextual registries. Removed the generic states map and duplicated case/subscription dictionaries; kept non-status category/role/reason vocabulary. Unknown unclassified diagnostic fields retain their source value; known domains retain the safe fallback. Raw preview eligibility text returned by the API is not an enum. Command results receive context only for classified operations. Existing backend/actions/permissions/filters unchanged. Browser selectors follow the new semantic nodes and tests separate configuration, observation, permissions and delivery. Remaining QA: check actual enrollment, panel binding/discovery and provider diagnostic DTOs and any residual metric/legacy symbols before declaring full status coverage. No additional registry entries or experimental variants introduced. CI pending.

## LR-01F1 — Global status audit and coverage corrections

Baseline ec0862d: CI 47540830334 success, 576 tests (19 shared + 97 UI + 28 admin + 26 web + 110 API + 10 additional toolchain tests + 286 PostgreSQL), 780 viewport checks, 468 screenshots. Initial web/admin JS 152.96 / 134.48 kB gzip. Added 4 contextual registries (10 entries, total 37 registries / 159 entries), synced standalone lab and parity tests. Staff enrollment DTO is ENROLLED/PENDING/REVIEW; old browser fixture used CONFIRMED, corrected to actual API value. Panel adoption worker states QUEUED/REVIEW/ADOPTED are distinct from inventory execution. Identity usability is not necessarily identity verification; use neutral wording about usability. Notice read status is separate from delivery. Metric attention is a derived threshold state. Removed last explicit legacy status renderer from admin dashboard; added cross-app regression guard. Audience compensation cannot report successful session revocation; unknown command/operation sources are not guessed. Audience result details remain visible. Email status is contextual in admin profile. Provider PanelObservation.status is a remote diagnostic string, not health/freshness. PanelBinding has no status enum in the actual DTO; timestamps, blockedReason and revision remain explicit diagnostics. Inventory finding code/adoptionCode, command outcomes not carrying statuses, roles, counts, period identity and security illustrations remain separate. No backend/schema/permission changes. New CI and physical Safari review pending. Global audit continues with source guard, screenshot review and any further discovered edge cases before LR-02.

### staffEnrollment · 3

| Code | Label | Admin override | Tone | Symbol |
|---|---|---|---|---|
| `ENROLLED` | Подключён | — | success | key |
| `PENDING` | Не подключён | — | neutral | key |
| `REVIEW` | Нужна проверка | — | attention | search |

### identityUsability · 2

| Code | Label | Admin override | Tone | Symbol |
|---|---|---|---|---|
| `USABLE` | Доступен | — | success | key |
| `UNUSABLE` | Недоступен | — | attention | lock |

### metricAttention · 2

| Code | Label | Admin override | Tone | Symbol |
|---|---|---|---|---|
| `ATTENTION` | Требует внимания | — | attention | alert |
| `INTERVENTION` | Нужно вмешательство | — | danger | alert |

### panelAdoption · 3

| Code | Label | Admin override | Tone | Symbol |
|---|---|---|---|---|
| `QUEUED` | В очереди | — | waiting | clock |
| `REVIEW` | Сверка | — | attention | search |
| `ADOPTED` | Принят | — | success | check |

LR-01F1 follow-up: browser checks now verify actual enrollment in the staff table and the unread-to-read transition with semantic label, tone and SVG. The baseline test total was corrected from 566 to 576. No production code changed in this follow-up.

## LR-01F2 — Mineral Royal status palette

Owner approved Mineral Royal #91C7C1 after comparing Current, Titanium and Mineral variants. Baseline e8b4bd8 CI 47542942209 passed. Scope is exclusively semantic waiting tone: new dedicated --mzt-status-waiting / --mz-status-waiting token; general informational blue #9DBFE8 remains intact. Other five tones, registry codes, symbols, labels, brand geometry, API and database unchanged. Status Lab mirrors the new token. Calculated WCAG relative-luminance contrast on 13 existing solid surface tokens: 8.02–10.40:1. Automated tests protect contrast, unchanged colors and computed waiting color on both browser clients. Contrast results do not certify blended surfaces or color-vision discrimination; symbols and labels remain independent of color. Full CI and final visual review pending.

## LR-01 automated acceptance / LR-02A handoff

Final status baseline e83cee8, CI 47545501437 completed successfully: 598 tests (19 shared, 118 UI, 26 web, 29 admin, 110 API, 10 toolchain, 286 PostgreSQL), 780 responsive checks and 468 generated screenshots. Initial web/admin JS 152.96 / 134.13 kB gzip. Visual artifact 15944380580 exists; full screenshot archive has not been manually reviewed in this session. Physical iOS Safari and color-vision/blended-surface review remain open. Automated status acceptance completed; do not claim physical visual acceptance. LR-02A starts with the reported customer thread header and reply control: mobile-only CSS places status and update on the same metadata row, keeps reference and full subject, preserves desktop and admin layout, adds targeted geometry and composer navigation clearance assertions. No API, message behavior, status meanings, color or global navigation changes. New CI pending.
