# MZT V5 — мастер-план визуальной полировки V2.0.2

Дата: 2026-12-03. Базовый коммит: 56ece171f0c75c9a3b38fb190afeda274d82896d.
Исходные артефакты: [текущий](https://github.com/skrskr7799-design/Vpnshop/actions/runs/47026326819/artifacts/15681418345), [предыдущий](https://github.com/skrskr7799-design/Vpnshop/actions/runs/46937644227/artifacts/15640146283).

## Объём и ограничения
- Текущие 372 PNG (34 admin + 28 web, 6 ширин: 320/390/768/1024/1440/1920) визуально сопоставлены на обзорных листах. Восемь проблемных кадров дополнительно проверены в исходном масштабе. Не каждый PNG проверен попиксельно, содержимое за пределами viewport и интерактивность не проверены.
- Прочитаны оба qa.json: 620 записей responsive на 10 ширинах, reported accessibility checks; это не полная ручная проверка WCAG. Chromium, синтетические данные.
- Не меняем бизнес-логику, API, конфигурацию авторизации, RBAC/step-up, денежную арифметику, бренд, фоновую концепцию, main. POLISH-01 частично реализован; текущий код сохраняем.
- Кнопки 44–46 px, radius 8px, иконки 16–18px, gap 8px, Manrope 600–650; срезы у крупных контейнеров; reduced motion. Общие компоненты прежде локальных стилей. Приоритеты H/M/L — рабочее предложение.

## Реестр
| ID | Приоритет | Наблюдение / доказательство (PNG из текущего архива) | Источник / направление |
|---|---|---|---|
| VIS-01 | H | admin/support-thread-320: сведения/история оформлены как крупные карты с native marker | views.tsx SupportDetail, commands.tsx Action; общий disclosure, сохранить семантику |
| VIS-02 | M | admin/plans-390, staff-details-390, segments-390: нет смысловых иконок; inventory.cancel уже имеет stop | commands.tsx Action, packages/ui/src/icons.tsx; типизированная карта операций, нейтральный fallback |
| VIS-03 | H | admin/dashboard-320 vs web/dashboard-320: меню без рамки vs рамка, поиск в другом стиле | AdminWorkspace.tsx Shell/CustomerSearch, admin global.css, account.tsx AccountShell; одинаковые hit targets и визуальные варианты |
| VIS-04 | H | admin/users-320 vs orders-320: сжатая строка vs столбец | views.tsx List: admin-users-search только для users; общий адаптивный search layout, проверить также 768–1920 |
| VIS-05 | H | admin/user-periods, order-finance, plans, staff, inventory: scroll table vs cards в users/payments/support на 320–768 | views.tsx Table/priority, admin global.css; единая политика мобильных приоритетных полей, сохранить осмысленный scroll у сравнительных таблиц |
| VIS-06 | H | admin/payment-case-details-390 nextCheckAt, subscriptions-390 nextBoundaryAt, audit-details-390 entityId/commandId, audit-390 plan.publish | views.tsx labels/label fallback/Facts/valueText; локализовать подписи, сохранить raw IDs и audit codes при необходимости |
| VIS-07 | M | admin/order-details-320, staff-details-320, panel-inventory-320: длинные detail stacks | views.tsx Facts, shared DetailList; компактные безопасные пары полей без потери информации |
| VIS-08 | H | admin/offer-confirmation-320/390: длинное сравнение, подтверждение ниже viewport; порядок полей в двух карточках отличается | commands.tsx, admin .command-comparison, shared Dialog; одинаковый порядок полей, компактное сравнение, доступные действия, не обходить step-up |
| VIS-09 | H | admin/dashboard-320, payments-320, order-details-320: разные форматы валют и minor units | views.tsx currencyMovement/valueText, account.tsx amount; проверить семантику суммы/валюты, XTR, BigInt, отрицательные/длинные числа, raw minor units только если явно нужны |
| VIS-10 | H | admin/security-320, staff-sessions-320, panel-inventory-390: завершение сессий и остановка визуально неоднородны | Action + обычные кнопки; согласованный опасный вариант, не менять разрешения/подтверждения |
| VIS-11 | M | admin/user-details-320/390: вкладки выходят за видимую область (прокрутка может быть намеренной) | shared Tabs, AdminWorkspace CustomerDetails; видимый scroll affordance, выбранная вкладка доступна |
| VIS-12 | M | admin/plans-1920, not-found-1920: широкие короткие формы/панели | admin workspace CSS; ограничить ширину коротких форм, не сжимать data tables; визуальная рекомендация |
| VIS-13 | H | web/support-320: «Поддер/жка» | shared PageHeader + style.css flex: 1 1 0 и overflow-wrap:anywhere; перенос действий целиком на следующую строку |
| VIS-14 | H | web/dashboard-320, subscription-first-device-320, subscription-expiring-320, subscription-320: три строки устройства/подсказка | CommercePages SubscriptionHero, account.css .mzt-hero-devices flex-wrap; единая сетка, сохранить 44px target |
| VIS-15 | M | web/dashboard vs subscription (все ширины): разная позиция хронографа; subscription не получает dashboard layout | CommercePages SubscriptionHero, account.css .mzt-dashboard .mzt-subscription-summary; общая компоновка с обоснованными вариантами |
| VIS-16 | H | web/order-320: «подтверждени/я» | shared Badge/StatusIndicator, style.css .mz-badge + account facts; перенос по словам, узкий fallback без overflow |
| VIS-17 | M | web/connection-320: platform buttons 2/2/1/1 | ConnectionPage, .mzt-platform; равномерная сетка, адаптивное переключение |
| VIS-18 | M | web/orders-390, subscription-390, support-thread-390: native disclosure triangle | CommercePages, SupportPages, ConnectionPage, shared disclosure style; различать форму, сведения и меню |
| VIS-19 | M | web/dashboard-320: длинный fixture username разрывается | PageHeader / dashboard typography; сохранить полное имя, продумать безопасное отображение без обрезки |
| VIS-20 | H (проверка) | web/plans-320, support-thread-320, admin/user-details-320: fixed nav пересекает видимый контент; статичный кадр не доказывает недоступность | shared MobileNavigation + shell CSS; проверить scroll-to-bottom, safe area, keyboard, focus |
| VIS-21 | L | web/support-closed-320/390: legal links и длинный контакт хаотично переносятся | ProductLinks / account CSS; единая wrap layout, не менять наличие юридических документов |
| VIS-22 | H | web/qa.json login median CLS 0.2315446557104966 во всех 3 замерах; LCP 1516ms | LoginPage/AuthShell/AuthPage/OAuthButtons, shared SignatureScene; причина пока неизвестна, записать layout-shift trace, зарезервировать размеры, цель CLS <=0.1 |

## Последовательность
- POLISH-01B: VIS-01,02,10,18. Общий disclosure/иконки/варианты действий; проверка всех операций без изменения бизнес-логики.
- POLISH-02: VIS-03,04,11,13,20. Shell, поиск, заголовки, вкладки и нижняя навигация.
- POLISH-03: VIS-05,06,07,09,12,14,15,16,17,19. Таблицы, локализация, данные, карточки и адаптивность. Разделить на admin и web при необходимости.
- POLISH-04: VIS-08,21; дополнительно проверить EmptyState/ErrorState/LoadingIndicator, диалоги и фокус, не выдавать непроверенные состояния за дефекты.
- POLISH-05: VIS-22; измерения загрузки, фоновую графику не менять без подтверждённой необходимости.
- FINAL QA: все 62 сценария x 6 ширин; responsive 10 ширин, интерактивные сценарии (keyboard, focus, esc, touch, scroll, 200% zoom, reduced motion, role/permission/step-up), реальные браузеры/устройства по возможности; сохранить новый артефакт и сравнить с baseline.

## Критерии приёмки
Каждый проход: тесты общих компонентов и адаптивных состояний, обе CI зелёные, скриншоты до/после затронутых экранов, нет горизонтального overflow документа, таблицы прокручиваются локально, длинные данные доступны, сохранены hit targets/контраст/focus; no main merge до согласованной финальной приёмки.
Текущий qa.json: web login/dashboard LCP 1516/2000ms, CLS 0.23154/0.001589; admin login/dashboard LCP 1404/1868ms, CLS 0.000898/0. Статичные отчёты не подтверждают работу платежей/провайдеров в production. 

## Implementation log
- POLISH-01B: cc4403c — shared Disclosure, operation presentation and danger styles. First Toolchain CI failed because admin did not declare Vitest. Corrected admin test script and dependency using existing locked workspace version; no test skipped.
- POLISH-02: shared mobile toolbar control geometry, consistent customer/order search, responsive PageHeader, wrapping customer tabs, shared keyboard-aware mobile navigation and bottom clearance. Code implementation; CI and screenshot/interactive acceptance pending. No claim of device-level keyboard verification.

- POLISH-02 CI: da68923 deployment passed, Toolchain visual check failed on web dashboard at 320px (372px document viewport). Restore zero-basis shrinkable heading when no actions, constrain dashboard grid track, retain stacked actions at narrow widths. Root cause hypothesis pending browser verification. Expanded overflow diagnostics and disclosure target checks.
- POLISH-03A: shared status text wrapping, shared subscription hero layout and device row, regular platform grid, human-readable admin field names and mobile priority fields for plans/staff/payment cases/jobs/inventory/sessions. Full table remains available. Financial formatting, dense detail cards, desktop width and full visual acceptance remain for POLISH-03B. No monetary semantics or API changes.

- POLISH-03A CI: deployment success; Toolchain CI failed in admin browser smoke because the old test required horizontal tab scrolling after tabs were deliberately changed to wrap. Updated the test to require keyboard selection, associated panel and fully visible selected tab without horizontal overflow; no check skipped.
- POLISH-03B: shared exact minor-unit formatter (RUB/USD/XTR, bigint, negative/zero/large values), customer symbol vs explicit admin code, known money fields in details and tables, untruncated detail identifiers, compact scalar facts and bounded wide-screen short forms. Monetary calculations and API values unchanged. Added unit coverage for money edge cases. Pending CI and visual acceptance.

- POLISH-04: VIS-08 and VIS-21 — aligned field-by-field offer comparison, preserved both versions and the reason, shared dialog action layout and sticky close header, compact loading/error/empty-state presentation and narrow legal/support links. Required step-up, retry/idempotency, Escape and focus semantics retained; added component tests and browser assertion for both prices and required step-up. No new legal URLs, no changes to authentication or payments. CI and visual acceptance pending. Prior POLISH-03B CI was still running when this pass started.

- POLISH-05: VIS-22 — found nested full-viewport PageStatus inside centered login panel and sequential public capability/config requests after session check. Scoped placeholder height to initial form, start public queries concurrently on /login without gating auth; unchanged endpoint contracts and motion assets. Added actual session-window CLS, legacy cumulative metric, bounded non-text layout-shift source geometry, independent median CLS and OAuth login measurement; enforce <=0.1 median CLS for web login after writing qa.json. Baseline 0.23154 was cumulative, not standard session-window CLS; compare cumulative as well. Cause/effect still require measured confirmation. Background SVG already uses opacity animation, document visibility pause, and reduced motion; retained existing animation design. No claim of FPS or device-level profiling. Previous deployment CI passes; Toolchain results pending at start.

## FINAL QA — first inspection
- Both CI for 3fbd556 and 58eae6d completed successfully. Baseline 56ece17 and 58eae6d visual archives matched 372 PNG names and passed ZIP integrity checks; 620 responsive entries in each. Latest POLISH-05 visual archive not available at inspection start. Initial mobile contact sheets and native-width detail pairs confirm compact offer comparison, unified disclosures, support heading, platform grid, device row, legal links and wrapped tabs. At 320px the payment badge still split its last word and the dashboard name split inside a word. Added preferred separator breaks without modifying the name and wider payment status value column; added visual assertions and bottom navigation clearance checks for selected mobile routes. New CI and complete final archive still required. On 1c85ffd the deployment CI passed; PostgreSQL integration step failed while browser job was in progress, log unavailable at inspection time. No cause attributed without logs. No production/device acceptance and no main merge.

## FORM-FEEDBACK — pre-merge extension approved by owner
- Apply muted form error text and borders (#CE9DA9) across web and admin, remove local red overrides, keep distinct danger statuses/actions and security confirmations. Common FormFeedback observes new/changed accessible alerts and invalid fields, native validation and repeated invalid form submits; 280ms damped local shake, no focus/submit/API changes, honors both reduced-motion preferences. Existing login-specific shake classes remain compatible. No tooltip/brand asset redesign. New CI required; previously accepted 952019d remains the baseline, no merge until explicit approval.

- FORM-FEEDBACK follow-up: remove redundant login-local animation classes, preserve attempt keys; centralized feedback restarts on repeated validation, uses independent CSS translate, and respects both motion preferences. Added browser assertions for native required staff login field, rejected TOTP palette, registration password mismatch and repeat animation / reduced motion. CI pending; native validation bubbles remain browser-owned. No changes to server logic or tooltip locations.

- Pre-release CI ae0bb30: deployment success; Toolchain failed twice within the same job: search-scale fixture beforeAll exceeded 120s (259/268 passed, 9 not executed) and web registration feedback combined assertion returned false without field-level diagnostics. Retain all 600,000 rows, all nine search cases and p95 <2000ms. Log each setup stage, recheck disposable DB guard inside bulk transaction, bound only fixture setup to 300s / transaction to 180s. Explicitly set and await reduced-motion media state, wait for committed validation/paint, assert each color and motion condition separately. No UI requirement removed; exact browser failure remains to be confirmed in next run. Release after approved merge via Publish authorized VPNShop release on main (see docs/RELEASE_PROCESS.md), not a manual unverified tag. Verify predecessor, migration/recovery, notes, protected registry environment, scan, attestation, all four release assets, and live staging acceptance limitations. No merge/publication yet.
