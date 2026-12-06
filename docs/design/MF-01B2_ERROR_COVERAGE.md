# MF-01B2 — expanded error coverage

Baseline 7669d4e, Toolchain CI 47608405880 success. Reviewed targeted second batch of server error sites in admin authentication, staff, audience, read/store routes, OAuth, commerce, fulfillment, subscription holds, compensation, payments, notification and Passkey modules. Also checked dynamic refresh codes INVALID_SESSION/REFRESH_RACE. The full repository-wide fetch exceeded connector call limit; no claim of exhaustive inventory. The next step is a local CI-side AST inventory to classify remaining codes (including dynamic and non-AppError paths) without fetching each file. No server behavior or public contract changes.

## Added contextual definitions

### auth (12)

| Code | Category | Description |
|---|---|---|
| `INVALID_SESSION` | authentication | Сеанс завершён или недействителен. Войдите снова. |
| `SESSION_CHANGED` | authentication | Сеанс изменился. Проверьте текущий вход. |
| `VERIFICATION_SESSION_REQUIRED` | authentication | Для подтверждения требуется действующий сеанс. Войдите снова. |
| `EMAIL_UPDATE_UNAVAILABLE` | restriction | Изменение адреса почты сейчас недоступно. |
| `INVALID_PROVIDER` | restriction | Этот способ входа недоступен. Выберите другой. |
| `RATE_LIMIT_EXCEEDED` | rate | Подождите перед следующей попыткой. |
| `ALREADY_SIGNED_IN` | conflict | В этом браузере уже есть действующий сеанс. Проверьте текущий аккаунт. |
| `LAST_LOGIN_METHOD` | restriction | Нельзя отключить последний доступный способ входа. Сначала подключите другой. |
| `REFRESH_RACE` | waiting | Сеанс обновляется. Проверьте состояние входа. |
| `NOT_FOUND` | missing | Запись недоступна. Обновите страницу. |
| `FORBIDDEN` | restriction | Действие недоступно для этого аккаунта. |
| `MZT_NAME_REQUIRED` | validation | Выберите имя для своего аккаунта. |

### account (14)

| Code | Category | Description |
|---|---|---|
| `CHANNEL_UNAVAILABLE` | restriction | Выбранный способ оплаты недоступен. Проверьте доступные варианты в заказе. |
| `FORBIDDEN` | restriction | Действие недоступно для этого аккаунта. |
| `INVALID_READ_CURSOR` | conflict | Список изменился. Откройте его заново. |
| `INVALID_SESSION` | authentication | Сеанс завершён или недействителен. Войдите снова. |
| `SESSION_CHANGED` | authentication | Сеанс изменился. Проверьте текущий вход. |
| `MZT_NAME_REQUIRED` | validation | Выберите имя для своего аккаунта. |
| `MZT_PURCHASE_NAME_REQUIRED` | validation | Перед покупкой выберите имя для аккаунта. |
| `NOT_FOUND` | missing | Запись недоступна. Обновите данные. |
| `OFFER_NOT_FOUND` | missing | Предложение недоступно. Откройте список тарифов. |
| `PLAN_NOT_FOUND` | missing | Тариф недоступен. Откройте список тарифов. |
| `PLAN_INACTIVE` | restriction | Этот тариф сейчас недоступен для покупки. |
| `RATE_LIMIT_EXCEEDED` | rate | Подождите перед следующим запросом. |
| `UNAUTHENTICATED` | authentication | Войдите снова, чтобы продолжить. |
| `ACCOUNT_BLOCKED` | restriction | Аккаунт заблокирован. Обратитесь в поддержку. |

### admin (33)

| Code | Category | Description |
|---|---|---|
| `ALREADY_DECIDED` | conflict | Решение уже принято или срок подтверждения истёк. Обновите данные. |
| `FORBIDDEN` | restriction | У вашей роли нет разрешения на это действие. |
| `INVALID_TARGET` | validation | Проверьте выбранный объект операции. |
| `LEGACY_JOB_REVIEW_REQUIRED` | waiting | Задача прежнего формата требует ручной сверки. |
| `NOT_FOUND` | missing | Запись не найдена или недоступна. |
| `OFFER_NOT_FOUND` | missing | Предложение не найдено. Обновите данные. |
| `PLAN_INACTIVE` | restriction | Тариф неактивен. Проверьте его состояние. |
| `RATE_LIMIT_EXCEEDED` | rate | Лимит запросов достигнут. Подождите перед следующей попыткой. |
| `ALREADY_ENROLLED` | conflict | Двухфакторная защита уже настроена. Обновите данные. |
| `ACCOUNT_LOCKED` | rate | Подтверждение временно ограничено. Подождите перед следующей попыткой. |
| `ENROLLMENT_NOT_STARTED` | restart | Настройка двухфакторной защиты не начата или уже завершена. Проверьте её состояние. |
| `PANEL_UNAVAILABLE` | unavailable | Панель временно недоступна. Проверьте состояние интеграции. |
| `PANEL_INVENTORY_FINISHED` | conflict | Сверка уже завершена или недоступна для изменения. Обновите данные. |
| `INVALID_RANGE` | validation | Проверьте начало и конец периода. Диапазон должен соответствовать ограничениям фильтра. |
| `AMBIGUOUS_REFERENCE` | validation | Найдено несколько совпадений. Уточните идентификатор. |
| `SELF_ROLE_CHANGE` | restriction | Нельзя изменить собственную роль этим действием. |
| `STAFF_ADDRESS_IN_USE` | validation | Этот адрес уже используется. Укажите другой. |
| `UNAPPROVED_RECOVERY` | restriction | Нет согласованного запроса на восстановление доступа. |
| `INVITE_INVALID` | restart | Приглашение недействительно или срок его действия истёк. Запросите новое. |
| `PANEL_ACCESS_NOT_IN_REVIEW` | conflict | Операция больше не находится на сверке. Обновите данные. |
| `PANEL_ADOPTION_ACTOR_REVOKED` | restriction | Полномочия инициатора больше не подтверждены. |
| `PANEL_ADOPTION_PROOF_CHANGED` | conflict | Данные подтверждения профиля изменились. Проверьте результаты сверки. |
| `PANEL_ADOPTION_LOCAL_RIGHTS` | restriction | Локальные права подписки не позволяют принять профиль. |
| `PANEL_ADOPTION_REVISION_BUSY` | waiting | Для подписки уже обрабатывается изменение. Проверьте результат перед продолжением. |
| `HOLD_SOURCE_CONFLICT` | conflict | Источник ограничения конфликтует с существующей записью. Проверьте историю. |
| `HOLD_NOT_FOUND` | missing | Ограничение не найдено. Обновите данные. |
| `HOLD_PROOF_REQUIRED` | restriction | Для снятия ограничения требуется подходящее подтверждение. |
| `HOLD_REASON_REQUIRED` | validation | Укажите причину ограничения длиной до 500 символов. |
| `INVALID_HOLD_SOURCE` | validation | Источник ограничения не соответствует допустимому формату. |
| `SUBSCRIPTION_NOT_FOUND` | missing | Подписка не найдена. Обновите данные. |
| `UNAUTHENTICATED` | authentication | Сеанс завершён. Войдите снова. |
| `MZT_NAME_TAKEN` | validation | Имя уже занято. Проверьте данные клиента. |
| `PANEL_ACCESS_WRITES_DISABLED` | restriction | Изменение данных подключения отключено в настройках. |

Total 172 entries across 141 unique codes: auth 45, account 40, admin 87. Public text does not include internal admin-only adoption/hold diagnostics. No raw server error message reflected. Previously sampled gaps now classified in relevant contexts. Some codes such as INVALID_READ_CURSOR and INVALID_PROVIDER may have additional call-site restrictions; registry presence alone is not proof of presentation coverage. Runtime still uses old adapters; no claims of completed migration. Preserve unknown write outcome before known-code lookup. No automatic retries.

## Next

MF-01B3: source-level inventory/coverage check, explicit browser errors and validation boundary, review existing recovery copy and contextual scopes. MF-01C: auth/account adapters with safe read/write distinction, lazy imports, no shared admin eager catalog, exact bundle budget. Field motion retained from B1.
