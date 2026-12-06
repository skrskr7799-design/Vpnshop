# MF-01A — MZT Error Inventory (baseline)

Baseline `d631d03b0c0b4c43f9e80910e49be4b13bf851f9`, published v2.1.3. Owner confirmed installed release works so far. Scope: exact three frontend literal dictionaries + targeted 13 API files (including error-handler). This is not full API coverage: literal `new AppError(number, "CODE")` only; indirect, dynamic, validation, OAuth redirects, browser, framework, provider and worker codes need separate inventory. No runtime changes. Preserve domain and audience distinctions, not global raw-code labels.

- Auth: 33; owner/account: 26; admin: 54. Total 113 literal entries, 99 distinct codes, 13 repeated codes.
- Sampled API: 71 distinct literal codes, 17 without explicit entry in any of the three maps. Some have HTTP fallback or special handlers; this is not a count of broken UI cases.
- API AppError and centralized handler already emit safe code envelope. Zod validation issues, web/admin HTTP adapters, Passkey helper, local UI errors and motion boundary remain distinct. Admin adapter currently ignores issue array; customer adapter exposes it. No error raw detail should enter public UI.

## Current frontend messages (verbatim snapshot)

| Code | Auth | Owner | Admin |
|---|---|---|---|
| `ACCESS_EXPIRED` | — | Действующий период отсутствует. | — |
| `ACCESS_HELD` | — | Доступ приостановлен. | — |
| `ACCESS_NOT_READY` | — | Выдача ещё не подтверждена. Попробуйте позже. | — |
| `ACCOUNT_BLOCKED` | Аккаунт заблокирован. Напишите в поддержку. | — | Сначала восстановите доступ к аккаунту. |
| `ACTIVATION_PENDING` | Аккаунт ожидает активации. Подтвердите адрес или обратитесь к оператору магазина. | — | — |
| `ATTEMPT_IN_PROGRESS` | — | По заказу уже есть платёжная попытка. | — |
| `AUDIENCE_PREVIEW_CHANGED` | — | — | Сформируйте новый предпросмотр перед подтверждением. |
| `AUDIENCE_TOO_LARGE` | — | — | Выберите сегмент из не более 200 клиентов. |
| `BAD_ORIGIN` | Запрос отклонён. Обновите страницу и повторите. | — | — |
| `BINDING_UNVERIFIED` | — | — | Привязка к Remnawave ещё не подтверждена. |
| `CAMPAIGN_TOO_LARGE` | — | — | Для рассылки выберите сегмент из не более 5 000 клиентов. |
| `CASE_CHANGED` | — | — | Обращение обновилось. Прочитайте новые сообщения перед ответом. |
| `CASE_RESOLVED` | — | Обращение завершено. Обновите страницу, чтобы увидеть доступные действия. | — |
| `CASE_STATUS_CONFLICT` | — | Статус изменился. Обновите обращение и повторите действие. | — |
| `CODE_TAKEN` | — | — | Этот код тарифа уже занят. Укажите другой код или сгенерируйте новый. |
| `COMPENSATION_POLICY_PENDING` | — | — | Политика компенсаций ожидает допуска. |
| `DEVICES_UNAVAILABLE` | — | Список устройств временно недоступен. Повторите позже. | — |
| `EMAIL_NOT_VERIFIED` | Почта в этом аккаунте Google не подтверждена, войти с ней нельзя. | — | — |
| `EMAIL_UNAVAILABLE` | Подтверждение по почте сейчас недоступно. | — | Почтовая отправка отключена. |
| `EVIDENCE_PENDING` | — | — | Дождитесь подтверждения финансовой операции. |
| `EXPLICIT_LINK_REQUIRED` | Войдите существующим способом и подключите Google в разделе «Безопасность». | — | — |
| `HOLD_ALREADY_RELEASED` | — | — | Ограничение уже снято. Обновите данные. |
| `HOLD_NOT_MANAGED` | — | — | Это ограничение нельзя снять данной операцией. |
| `IDEMPOTENCY_CONFLICT` | — | Запрос уже связан с другим действием. Обновите данные и проверьте результат. | Этот ключ уже связан с другой операцией. |
| `IDENTITY_TAKEN` | Этот аккаунт уже привязан к другому профилю. | — | — |
| `INCIDENT_ALREADY_COMPENSATED` | — | — | За этот инцидент компенсация уже начислена. |
| `INELIGIBLE_PERIOD` | — | — | Нет подходящего оплаченного периода для начисления. |
| `INVALID_ASSIGNEE` | — | — | Выберите доступного ответственного сотрудника. |
| `INVALID_CODE` | — | — | Код неверен или уже использован. Дождитесь следующего кода. |
| `INVALID_CREDENTIALS` | Неверная почта или пароль. | — | Проверьте имя пользователя и пароль. |
| `INVALID_SCHEDULE_TIME` | — | — | Проверьте время запланированной публикации. |
| `INVALID_STAGE` | — | — | Этап входа истёк. Начните заново. |
| `INVALID_SUBSCRIPTION_TERM` | — | — | Новая дата должна менять срок в выбранном направлении. |
| `INVALID_TOKEN` | Ссылка недействительна или устарела. | — | — |
| `LAST_ADMIN` | — | — | Операция оставит систему без доступного администратора. |
| `LAST_OWNER` | — | — | Должен остаться действующий владелец с постоянным паролем. |
| `LEGACY_ACCESS_UNVERIFIED` | — | Данные прежней подписки требуют сверки. Обратитесь в поддержку. | — |
| `LINK_CONFLICT` | Не удалось подключить аккаунт. Повторите попытку. | — | — |
| `LOGIN_SESSION_UNCONFIRMED` | Не удалось подтвердить вход. Повторите попытку. | — | — |
| `MAINTENANCE_MODE` | Магазин на техническом обслуживании. Попробуйте позднее. | Магазин на техническом обслуживании. | — |
| `MZT_NAME_FIXED` | Имя уже закреплено за аккаунтом. | — | — |
| `MZT_NAME_PANEL_UNAVAILABLE` | Проверка имени временно недоступна. Повторите позже. | — | — |
| `MZT_NAME_TAKEN` | Имя недоступно. Выберите другое. | — | — |
| `NOT_REFUNDABLE` | — | — | Возврат для этой операции недоступен. |
| `NO_VERIFIED_ATTEMPT` | — | — | Нет подтверждённой попытки оплаты для сверки. |
| `OAUTH_DENIED` | Вход отменён. Попробуйте ещё раз. | — | — |
| `OAUTH_FAILED` | Не удалось войти через внешний сервис. Повторите позже или используйте другой способ. | — | — |
| `OAUTH_STATE` | Время входа истекло или страница была открыта повторно. Начните вход заново. | — | — |
| `OFFER_ALREADY_SCHEDULED` | — | — | Для тарифа уже есть ожидающая публикация. |
| `OFFER_CHANGED` | — | Предложение изменилось. Проверьте актуальную цену и выберите тариф снова. | — |
| `OFFER_SCHEDULE_CHANGED` | — | — | Запланированная публикация изменилась. Обновите данные. |
| `OFFER_UNAVAILABLE` | — | Предложение больше недоступно. Выберите другой тариф. | — |
| `ORDER_CLOSED` | — | Окно оплаты заказа закрылось. | — |
| `PANEL_ACCESS_PENDING` | — | Дождитесь сверки предыдущей операции. | — |
| `PANEL_ACCESS_WRITES_DISABLED` | — | Изменение данных подключения сейчас недоступно. | — |
| `PANEL_ADOPTION_ALREADY_REQUESTED` | — | — | По этому профилю уже есть запрос. |
| `PANEL_ADOPTION_DISABLED` | — | — | Принятие профилей отключено в конфигурации стенда. |
| `PANEL_ADOPTION_PREVIEW_CHANGED` | — | — | Условия изменились. Перепроверьте конфликт и подтвердите новый результат. |
| `PANEL_CANDIDATE_STALE` | — | — | Нужен актуальный завершённый отчёт панели с однозначным совпадением. |
| `PANEL_INVENTORY_RUNNING` | — | — | Сверка уже выполняется. Откройте список запусков. |
| `PANEL_RECONCILIATION_ACTIVE` | — | Покупки временно недоступны. Повторите позже. Уже принятые платежи обрабатываются. | — |
| `PANEL_ROTATION_LIMIT` | — | Самостоятельные перевыпуски исчерпаны. Обратитесь в поддержку. | — |
| `PANEL_ROTATION_PENDING` | — | Новая ссылка появится после сверки операции. | — |
| `PANEL_UNAVAILABLE` | — | Подключение временно недоступно. Попробуйте позже. | — |
| `PASSKEY_ALREADY_REGISTERED` | Этот ключ уже добавлен. | — | Этот ключ уже добавлен. |
| `PASSKEY_DISABLED` | Ключи доступа сейчас недоступны. | — | Ключи доступа сейчас недоступны. |
| `PASSKEY_EXPIRED` | Время подтверждения истекло. Начните заново. | — | Время подтверждения истекло. Начните заново. |
| `PASSKEY_FAILED` | Не удалось подтвердить ключ или запрос больше недействителен. Начните заново или выберите другой способ входа. | — | Не удалось подтвердить ключ или запрос больше недействителен. Начните заново или войдите с паролем. |
| `PASSKEY_LIMIT` | Достигнут лимит ключей. Отзовите один из существующих. | — | Достигнут лимит ключей. |
| `PASSWORD_MUST_CHANGE` | Выберите пароль, отличный от временного. | — | Выберите пароль, отличный от временного. |
| `PASSWORD_NOT_CONFIGURED` | — | — | У клиента нет подключённого пароля. |
| `PASSWORD_RESET_UNAVAILABLE` | — | — | Для отправки письма нужен подтверждённый email и доступный вход. |
| `PAYMENTS_DISABLED` | — | Оплата пока недоступна. | — |
| `PROVIDER_ALREADY_LINKED` | К вашему профилю уже подключён другой аккаунт этого сервиса. | — | — |
| `PROVIDER_DISABLED` | Этот способ входа сейчас недоступен. | — | — |
| `PROVIDER_EVIDENCE_REQUIRED` | — | — | Для сверки необходимо подтверждение платёжного провайдера. |
| `PROVISIONING_UNAVAILABLE` | — | Подключение новых подписок временно недоступно. | — |
| `REAUTH_FAILED` | Не удалось подтвердить вход. Проверьте пароль или способ входа. | — | — |
| `REAUTH_REQUIRED` | Подтвердите действие заново. | Подтвердите вход повторно. | — |
| `REFUND_LIMIT` | — | — | Эта сумма превышает доступный остаток возврата. |
| `REGISTRATION_CLOSED` | Новая регистрация временно закрыта. Вход в существующий аккаунт доступен. | — | — |
| `REGISTRATION_REFERENCE_MISMATCH` | — | — | Номер не соответствует этой заявке. Проверьте его с клиентом. |
| `RETRY_REQUIRED` | — | Сессия обновилась. Подтвердите действие ещё раз. | — |
| `SAME_APPROVER` | — | — | Требуется другой администратор. |
| `SEGMENT_NAME_TAKEN` | — | — | Сегмент с таким названием уже существует. Выберите другое название. |
| `SPECIFY_ATTEMPT` | — | — | Укажите идентификатор попытки оплаты. |
| `STAFF_DEACTIVATED` | — | — | Сотрудник деактивирован. |
| `STAFF_USERNAME_IN_USE` | — | — | Это имя пользователя уже занято. |
| `STALE_REVISION` | — | — | Задача относится к прошлой ревизии. Откройте текущую подписку. |
| `STEP_UP_REQUIRED` | — | — | Подтверждение истекло или не соответствует команде. Подтвердите заново. |
| `SUBSCRIPTION_LINK_DISABLED` | — | Получение ссылки отключено. Обратитесь в поддержку. | — |
| `SUBSCRIPTION_NOT_EDITABLE` | — | — | Для изменения нужна подтверждённая привязка подписки. |
| `SUPPORT_DISABLED` | — | Приём новых обращений временно прекращён. | — |
| `TELEGRAM_FRESH_PROOF_UNAVAILABLE` | Telegram не подтвердил свежий вход. Повторите подтверждение в Telegram. Для управления ключами требуется свежий вход. | — | — |
| `TELEGRAM_PROFILE_MISSING` | Telegram не передал данные профиля. Разрешите доступ к профилю и повторите. | — | — |
| `UNAUTHENTICATED` | Войдите, чтобы подключить аккаунт. | — | — |
| `USER_EMAIL_IN_USE` | — | — | Аккаунт с таким адресом уже существует. |
| `VALIDATION_ERROR` | Проверьте введённые данные. | Проверьте введённые данные. | Проверьте введённые данные. |
| `VERSION_CONFLICT` | — | — | Объект изменился. Обновите данные и проверьте действие. |

## Sampled server literal codes

- `apps/api/src/lib/error-handler.ts`: no direct literal AppError constructors
- `apps/api/src/modules/auth/auth.service.ts`: `400:INVALID_TOKEN`, `401:INVALID_CREDENTIALS`, `401:UNAUTHENTICATED`, `401:VERIFICATION_SESSION_REQUIRED`, `403:ACCOUNT_BLOCKED`, `403:ACTIVATION_PENDING`, `403:REAUTH_REQUIRED`, `403:REGISTRATION_CLOSED`, `409:EMAIL_NOT_VERIFIED`, `409:EMAIL_UPDATE_UNAVAILABLE`, `409:MZT_NAME_TAKEN`, `429:RATE_LIMIT_EXCEEDED`, `503:EMAIL_UNAVAILABLE`, `503:MAINTENANCE_MODE`
- `apps/api/src/modules/auth/authenticate.ts`: `401:SESSION_CHANGED`, `401:UNAUTHENTICATED`, `403:MZT_NAME_REQUIRED`
- `apps/api/src/modules/auth/session.service.ts`: `401:INVALID_SESSION`, `401:UNAUTHENTICATED`, `403:ACCOUNT_BLOCKED`, `404:NOT_FOUND`
- `apps/api/src/modules/commerce/orders.ts`: `409:IDEMPOTENCY_CONFLICT`, `409:OFFER_UNAVAILABLE`
- `apps/api/src/modules/commerce/purchase-admission.ts`: `409:MZT_PURCHASE_NAME_REQUIRED`, `503:PANEL_RECONCILIATION_ACTIVE`
- `apps/api/src/modules/payments/attempts.ts`: `404:NOT_FOUND`, `409:ATTEMPT_IN_PROGRESS`, `409:CHANNEL_UNAVAILABLE`, `409:IDEMPOTENCY_CONFLICT`, `409:ORDER_CLOSED`
- `apps/api/src/modules/payments/payments.routes.ts`: `404:NOT_FOUND`, `503:PAYMENTS_DISABLED`
- `apps/api/src/modules/support/support.service.ts`: `400:INVALID_READ_CURSOR`, `404:NOT_FOUND`, `409:CASE_RESOLVED`, `409:CASE_STATUS_CONFLICT`, `409:IDEMPOTENCY_CONFLICT`, `409:INVALID_ASSIGNEE`
- `apps/api/src/modules/admin/commands.ts`: `401:INVALID_CODE`, `401:INVALID_CREDENTIALS`, `401:UNAUTHENTICATED`, `403:FORBIDDEN`, `403:STEP_UP_REQUIRED`, `404:NOT_FOUND`, `409:IDEMPOTENCY_CONFLICT`, `409:VERSION_CONFLICT`
- `apps/api/src/modules/admin/store-commands.ts`: `400:INVALID_SCHEDULE_TIME`, `400:INVALID_TARGET`, `404:NOT_FOUND`, `404:OFFER_NOT_FOUND`, `409:ACCOUNT_BLOCKED`, `409:ALREADY_DECIDED`, `409:BINDING_UNVERIFIED`, `409:CODE_TAKEN`, `409:EVIDENCE_PENDING`, `409:HOLD_ALREADY_RELEASED`, `409:HOLD_NOT_MANAGED`, `409:INVALID_SUBSCRIPTION_TERM`, `409:LEGACY_JOB_REVIEW_REQUIRED`, `409:MZT_NAME_TAKEN`, `409:NOT_REFUNDABLE`, `409:NO_VERIFIED_ATTEMPT`, `409:OFFER_ALREADY_SCHEDULED`, `409:OFFER_SCHEDULE_CHANGED`, `409:PASSWORD_NOT_CONFIGURED`, `409:PASSWORD_RESET_UNAVAILABLE`, `409:PLAN_INACTIVE`, `409:PROVIDER_EVIDENCE_REQUIRED`, `409:REFUND_LIMIT`, `409:REGISTRATION_REFERENCE_MISMATCH`, `409:SAME_APPROVER`, `409:SPECIFY_ATTEMPT`, `409:SUBSCRIPTION_NOT_EDITABLE`, `409:USER_EMAIL_IN_USE`, `409:VERSION_CONFLICT`, `429:RATE_LIMIT_EXCEEDED`, `503:EMAIL_UNAVAILABLE`, `503:PANEL_ACCESS_WRITES_DISABLED`
- `apps/api/src/modules/passkeys/passkey.service.ts`: `401:PASSKEY_EXPIRED`, `401:PASSKEY_FAILED`, `404:NOT_FOUND`, `404:PASSKEY_DISABLED`, `409:PASSKEY_ALREADY_REGISTERED`, `409:PASSKEY_LIMIT`
- `apps/api/src/modules/oauth/oauth.service.ts`: `400:INVALID_PROVIDER`, `401:UNAUTHENTICATED`, `403:ACCOUNT_BLOCKED`, `403:OAUTH_STATE`, `409:EXPLICIT_LINK_REQUIRED`, `409:IDENTITY_TAKEN`, `409:LINK_CONFLICT`, `409:PROVIDER_ALREADY_LINKED`

## Explicit-map gaps in sample

- `ALREADY_DECIDED`
- `CHANNEL_UNAVAILABLE`
- `EMAIL_UPDATE_UNAVAILABLE`
- `FORBIDDEN`
- `INVALID_PROVIDER`
- `INVALID_READ_CURSOR`
- `INVALID_SESSION`
- `INVALID_TARGET`
- `LEGACY_JOB_REVIEW_REQUIRED`
- `MZT_NAME_REQUIRED`
- `MZT_PURCHASE_NAME_REQUIRED`
- `NOT_FOUND`
- `OFFER_NOT_FOUND`
- `PLAN_INACTIVE`
- `RATE_LIMIT_EXCEEDED`
- `SESSION_CHANGED`
- `VERIFICATION_SESSION_REQUIRED`

## Risks and follow-up

- Distinguish unknown mutation outcome from confirmed rejection; HTTP 5xx/timeout/connection loss alone cannot prove no side effect. No blanket mutation retry. Existing idempotency, step-up, version conflict, refresh and session isolation retained.
- Auth credentials vs step-up, account blocked customer vs admin, email send vs verification require contextual copy. Generic unknown fallback never echoes raw code, exception message, input, token or upstream body. Passkey-specific request reference only if validated and authorized; no generic browser error dump.
- `QuietSignal`, `ErrorState`, `FormField`, login-specific error and `FormFeedback` share some visual semantics but not a common error contract. `[role="alert"]` globally sets red; separate accessibility announcement from severity and visual tone in later phase.
- Do not collapse domain statuses into errors. Pending payment/rotation remains domain status; a transport failure can leave mutation outcome unknown. Distinguish cancellation, validation, restriction, conflict, network/availability and uncertain outcome.
