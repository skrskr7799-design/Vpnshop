# MZT / VPNShop — согласованный перечень изменений после v2.4.0

База реализации: опубликованный v2.4.0, `5f02cfb4cedee243a92fa2d5528599ce1c0aeea6`. История наблюдений: [V2_OPERATIONAL_AUDIT.md](V2_OPERATIONAL_AUDIT.md). Этот документ содержит только повторно обсуждённые и согласованные решения, а не весь прежний backlog. Не считать отсутствие пункта разрешением на реализацию старой версии задания. Согласование требований не разрешает менять main или публиковать релиз. Код не изменён.

## Review 01 — TECH-01 / TECH-02 (согласовано владельцем 2026-12-12)

### TECH-01 — предотвращение повторной выдачи существующему клиенту

**Классификация:** подтверждённый исходниками риск, не доказанный случай реального дубликата. P0 до выдачи существующим клиентам/платных продаж.

Сейчас OAuth создаёт локальную учётную запись независимо от панели. Фоновая инвентаризация ограничена частотой и зависит от доверенного тега. Перед первым create worker проверяет имя и knownPanelProfile из последнего завершённого отчёта; отсутствие baseline либо подходящего finding не доказывает отсутствие профиля по контакту.

**Согласовано:** сохранить независимость входа от Remnawave и фоновую инвентаризацию. Перед первой выдачей нового remote-профиля обязательно установить отсутствие уже существующего профиля по проверенной identity, используя проверенный контракт панели. При найденном профиле не создавать дубликат: передать в TECH-02. При неоднозначности, неполном ответе, недоступности или непроверенном контракте не выполнять create; дать понятный pending/review и сохранить уже возникшие локальные права/денежные факты. Не выполнять новый поиск всей панели на каждом входе или продлении привязанного профиля.

**Не менять:** существующие binding identity, instance/origin, unique constraints, leases, markDispatch/read-back, защиту неизвестного результата create и повторов, RBAC, историю покупок. Не применять новый pre-create guard как способ блокировать восстановление уже отправленной операции; отдельно проверить reconciliation. Не присваивать профиль по username. Поиск по контактам сейчас exposed только при allowAdoption+discoveryTag, uses contains и limit 10; отсутствие точного совпадения в неполном или неподдерживаемом ответе не доказательство отсутствия. Проверить поддержку и полноту lookup для реально установленной версии; не расширять права записи ради read-only lookup.

**Приёмка:** новый клиент; существующий с другим username; нет baseline, старый/неполный отчёт, untrusted/неактивный профиль, дубли Telegram ID, конфликт контактов, отсутствие доказанной identity, недоступная панель, гонка двух выдач/импорта, потерянный ответ create, уже привязанный профиль. Новых remote create при неопределённости нет; существующие права и платёжные факты сохранены. Внешние гонки с ручным созданием в Remnawave отдельно документировать: локальный lock не даёт атомарности внешней панели.

### TECH-02 — автоматическое принятие однозначного существующего профиля

**Классификация:** согласованное расширение, не дефект текущей политики. P1, зависимость TECH-01. Текущий operator-reviewed adoption защищён намеренно и уже поддерживает preview/approval при существующих локальных правах, проверку уникальности контакта, сохранение сроков и read-back.

**Согласовано:** автоматизировать принятие профиля при однозначном подтверждённом Telegram ID и выполнении проверенных условий доверия, без индивидуального ручного подтверждения каждого клиента. Переиспользовать существующий adoption/assignment pipeline, не переписывать его. Локальный вход не ждёт панель. При реальном конфликте, неполных доказательствах, неоднозначности, уже выданных несовместимых правах или неизвестной привязке — существующая ручная проверка и предпросмотр. Сохранить существующий remote ID, username, UUID/ссылку, дату, лимиты, squads, историю и оплаченные права. Не пересоздавать профиль, не менять remote реквизиты/условия ради импорта и не создавать фиктивный платёж.

**Границы:** владелец 2026-12-12 подтвердил достоверность всех Telegram ID в своей существующей базе Remnawave; это утверждённая предпосылка для MZT, не независимая проверка данных и не гарантия любой сторонней инсталляции. Наличие тега/описания и правила доверия для реальных legacy-профилей отдельно не подтверждены. Не считать сам факт совпадения ID достаточным при недостоверной записи; перед автоматическим adoption проверить provenance реальной базы и согласовать замену/сохранение marker/tag gates, статус, null/0 device limit, squads. Не массово изменять поля панели. Автоматический actor/policy должен быть явно разрешён, аудируем и отзываться; не имитировать действие сотрудника. Existing paid-overlap preview, hold, manual disable и защита от чужой привязки сохраняются. Бессрочность согласована как дата 2099+ в предыдущем обсуждении, но полная спецификация TECH-05 ещё проходит отдельный review.

**Приёмка:** уникальное доверенное совпадение принимается один раз, без ручной кнопки и без remote create/update/rotate/disable; повторный вход не создаёт второй grant; конфликт/дубликат/неполное доказательство остаётся review; существующий оплаченный срок не теряется. Проверить отключение policy, конкурентное изменение identity, lease, устаревший preview, несовместимые лимиты/squads и реальные read-only lookup на тестовом профиле. Сохранять безопасное отображение неизвестного состояния и возможность входа/поддержки. Live-тест и новый прогон не выполнялись в ходе review.

### Источники Review 01

- [Проектный контракт Remnawave](https://github.com/skrskr7799-design/Vpnshop/blob/5f02cfb4cedee243a92fa2d5528599ce1c0aeea6/docs/remnawave-integration.md#L262-L304)
- [Фоновое обнаружение](https://github.com/skrskr7799-design/Vpnshop/blob/5f02cfb4cedee243a92fa2d5528599ce1c0aeea6/apps/api/src/modules/fulfillment/panel-discovery.ts)
- [Первичная выдача](https://github.com/skrskr7799-design/Vpnshop/blob/5f02cfb4cedee243a92fa2d5528599ce1c0aeea6/apps/api/src/modules/fulfillment/revision.processor.ts#L68-L110)
- [Принятие профиля](https://github.com/skrskr7799-design/Vpnshop/blob/5f02cfb4cedee243a92fa2d5528599ce1c0aeea6/apps/api/src/modules/fulfillment/panel-adoption.ts)
- [Адаптер lookup](https://github.com/skrskr7799-design/Vpnshop/blob/5f02cfb4cedee243a92fa2d5528599ce1c0aeea6/apps/api/src/modules/remnawave/remnawave.client.ts#L110-L123)
- [Существующие интеграционные тесты](https://github.com/skrskr7799-design/Vpnshop/blob/5f02cfb4cedee243a92fa2d5528599ce1c0aeea6/apps/api/src/modules/fulfillment/revision.int.test.ts#L225-L316)

## Review 02 — TECH-03 / TECH-04 (согласовано владельцем 2026-12-12)

### TECH-03 — настраиваемое ручное подтверждение email-регистрации

**Классификация:** согласованное расширение существующей защитной политики, не дефект авторизации. OWNER использует ручную регистрацию для исключительных случаев и хочет выбирать режим в админке.

**Согласовано:** добавить отдельную настройку режима ручной активации заявки: (1) номер заявки обязателен — существующий механизм, (2) разрешить ручную активацию без номера заявки. Только OWNER меняет режим; существующие полномочия на активацию заявки сохраняются (OWNER/ADMIN), SUPPORT не получает их. Переключатель не включает закрытую регистрацию, не активирует заявки сам, не отменяет отдельные правила email verification и не относится к Telegram/Google login. Сохранить строгий режим по умолчанию и для обновления существующих установок.

**Инженерные границы:** использовать AdminOperationalSettings, существующий versioned command/audit и защищённое подтверждение. settings:write доступен ADMIN, поэтому отдельное OWNER-only разрешение/проверка на сервере обязательны; исключить обход через generic settings.update/settings.registration и прямой API. Сервер проверяет актуальный режим атомарно при активации (согласовать общий lock с изменением политики), не доверяет UI или устаревшей форме. В строгом режиме неизменны approvalHash/reference, expiry, version, lockRegistration, emailInUse, MZT-name reservation и перенос конкретной заявки. В режиме без номера оператор явно выбирает конкретную заявку и самостоятельно проверяет личность заявителя независимым способом; не считать указанный email подтверждённым, не выбирать автоматически последнюю заявку и не активировать по одному адресу. При нескольких заявках и невозможности отличить настоящего клиента — сохранить review и использовать строгий режим/независимое подтверждение. Показать предупреждение о риске подтверждения заявки с чужим паролем. Не раскрывать reference, passwordHash, tokenHash; сохранять факт использованного режима, решение, actor, target и audit без секретов. Точные поля DTO, схема optional reference и способ независимой проверки в exceptional режиме — инженерные детали для проверки, не готовая реализация. Если номер представлен, не игнорировать неверный номер молча. Не переделывать OAuth, recovery, постоянные пароли клиентов, email ownership.

**Приёмка:** отсутствие настройки/миграция = строгий режим; действующий правильный/неправильный/отсутствующий reference, два разных claimant на один email, expired/canceled заявка, конкурентная активация и переключение режима, смена роли, ADMIN/SUPPORT denial на переключатель, прямой API, восстановление строгого режима без перезапуска, неподтверждённая почта остаётся неподтверждённой, Telegram/Google и закрытая регистрация не изменены. Сохранить исходный тест независимо проверенной заявки и добавить отдельные сценарии relaxed policy. Не открывать режим автоматически.

### TECH-04 — первичная бесплатная выдача подписки OWNER

**Классификация:** согласованная недостающая функция. Владелец одобрил OWNER-only первую бесплатную выдачу; существующие полномочия ADMIN на управление существующей подпиской не менять.

**Согласовано:** отдельное действие «Выдать подписку» для подходящего существующего локального клиента без права. Выбор продолжительности или даты окончания, лимита устройств и основания; бессрочный режим после TECH-05. Проверить TECH-01/02 до remote create; при найденном профиле не создавать новый, не выдавать второй grant автоматически. Использовать существующие PeriodGrant adminCommandId (источник ADMIN), createSubscription/lockSubscription/projectAssignment/worker и protected commands, без фиктивного заказа, нулевого платежа или записи ledger. Сохранить текущие EXTEND/SHORTEN/DEVICES, compensation, paid allocation, grants, holds, legacy restrictions, panel access gates. Не выдавать ссылку до подтверждения текущей привязки и доступности. Вопрос о судьбе истёкшей/пустой/legacy подписки решать через существующую модель, не создавать вторую Subscription. Выбор разрешённых squads — существующая политика конфигурации, не произвольный доступ. Первичная выдача должна быть idempotent, атомарна и защищена от конкурентной покупки/импорта; не считать успешную постановку задачи подтверждённым доступом. История показывает административный источник и срок.

**Приёмка:** новый активный USER без подписки, отказ ADMIN/SUPPORT/USER, blocked/activationRequired/legacy, существующая привязка или профиль, повтор команды/гонка, недоступная панель, закрытый gate, допустимые сроки/лимиты, подтверждённая выдача, отсутствие Order/Payment/ledger, сохранение оплаченной истории и обычного продления, аудит, failure/recovery. В UI — существующие защищённые действия и MZT-компоненты; показанный концепт не утверждён как финальная вёрстка.

### Источники Review 02

- [Регистрация email](https://github.com/skrskr7799-design/Vpnshop/blob/5f02cfb4cedee243a92fa2d5528599ce1c0aeea6/apps/api/src/modules/auth/auth.service.ts#L57-L99)
- [Ручная активация](https://github.com/skrskr7799-design/Vpnshop/blob/5f02cfb4cedee243a92fa2d5528599ce1c0aeea6/apps/api/src/modules/admin/store-commands.ts#L138-L196)
- [Текущие настройки](https://github.com/skrskr7799-design/Vpnshop/blob/5f02cfb4cedee243a92fa2d5528599ce1c0aeea6/apps/api/src/modules/admin/store-commands.ts#L373-L394)
- [Регрессионный тест защиты заявки](https://github.com/skrskr7799-design/Vpnshop/blob/5f02cfb4cedee243a92fa2d5528599ce1c0aeea6/apps/api/src/modules/admin/admin.v2.int.test.ts) — "reserves email without a credential and approves only the independently verified claim"
- [Административные периоды](https://github.com/skrskr7799-design/Vpnshop/blob/5f02cfb4cedee243a92fa2d5528599ce1c0aeea6/apps/api/prisma/migrations/20261202000800_subscription_operations/migration.sql)
- [Команды подписки](https://github.com/skrskr7799-design/Vpnshop/blob/5f02cfb4cedee243a92fa2d5528599ce1c0aeea6/apps/api/src/modules/admin/store-commands.ts#L406-L449)

## Review 03 — TECH-05 (согласовано владельцем 2026-12-12)

### TECH-05 — бессрочная подписка без реконструкции модели периодов

**Классификация:** согласованное расширение семантики и поведения, не дефект существующей finite-date модели. P1; зависит от TECH-01/02 для импорта и TECH-04 для первичной выдачи.

**Согласовано:** любая дата окончания от 1 января 2099 года включительно, в том числе 2100+, означает бессрочность в политике MZT. Сохранять конкретные даты начала/окончания, существующий PeriodGrant, источники права, историю, календарь, boundary scheduler и Remnawave assignment. Не вводить отдельный бесконечный entitlement, nullable endAt или автоматическое поддержание технического горизонта без доказанной необходимости и нового согласования. При фактическом достижении технической даты действуют штатные проверки истечения и доступности. Это продуктовая конвенция, не гарантия математически бесконечного доступа.

**Семантика:** единая серверная функция/проекция типа срока, не повторять date heuristic на фронтендах и не вводить глобальный флаг пользователя. Учитывать эффективные границы (включая adminEndAt/adjustment), действующее непрерывное покрытие и отдельный будущий период; не считать дальний разорванный будущий grant действующим бессрочным правом. Null/unknown/empty не означает infinity. Предпочтительно расширить DTO совместимо, сохранить технические даты; необходимость миграции обосновать отдельно. Точную UTC-границу и timezone проверить на используемом контракте панели; новая административная бессрочная выдача следует наблюдаемому preset Remnawave (текущие день, месяц и время с годом 2099), корректно обработать 29 февраля и пограничные даты. Не менять существующие remote сроки ради нормализации.

**Операции:** импорт доверенного профиля сохраняет исходный срок и права; переход между датами 2099+ не меняет тип срока. Срочная→бессрочная и обратно через существующие авторизованные действия, preview/version/audit; не сокращать оплаченные права молча, не сдвигать и не удалять исторические grants. Изменение срока в панели не является разрешением на бесконтрольное изменение локального права: сохранить существующие drift/extension import guards. Приостановка/hold/ручное отключение/unknown delivery не теряют семантику срока и не дают разрешения на enable или выдачу ссылки. Лимиты устройств, трафика и squads независимы. Уже оплаченные периоды сохраняют даты и условия; бессрочность не создаёт автоматический возврат.

**Покупки:** бессрочному клиенту не предлагать и не разрешать ненужное платное продление. Проверить renewal preview, checkout, payment attempt, allocation и конкурентную смену срока; обеспечить серверную защиту с существующими транзакциями/locks, не ломать idempotent replay уже принятого запроса. Если оплата существующего заказа поступила после смены срока, сохранить подтверждённый денежный факт и направить незачтённый платёж в существующий финансовый review/reconciliation, не добавлять автоматически месяцы после 2099, не создавать фиктивный refund. Уже аллоцированные покупки не пересматривать. Не менять periodTail/ordinary calendar и политику возвратов TECH-24 ради этой функции.

**Отображение:** единый серверный тип срока для кабинета, admin registry/detail/history, уведомлений и будущих bot/Mini App. Символ ∞ и текст «Бессрочно»; фактическая дата доступна в диагностике. Сохранить оригинальную геометрию хронографа, лабиринт, анимации и Atelier; отдельное состояние без фиктивных дней/процента оставшегося времени. Не показывать ненужное продление и уведомления о скором истечении бессрочного права, предоставить фильтр/статистику бессрочных с корректной серверной выборкой; не смешивать term type с rightStatus/delivery. История отдельных периодов сохраняет их фактическую семантику. Концепт интерфейса не является утверждением новой геометрии.

**Приёмка:** 2098/2099/2100+, граница timezone и leap day, null/invalid, expiry при достижении технической даты, effective shortening/refund, непрерывные/разорванные будущие периоды, held/disabled/review, import без remote writes, выдача и смена типа, сохранение device limit и paid history, race/retry checkout/attempt/allocate/import, late capture без потери ledger, обычные срочные покупки и календарь без регрессии. Фильтры до pagination, parity проекций, хронограф/уведомления/CTA; отдельная live-приёмка. Код и тесты не изменены.

### Источники Review 03

- [Проекция подписки](https://github.com/skrskr7799-design/Vpnshop/blob/5f02cfb4cedee243a92fa2d5528599ce1c0aeea6/apps/api/src/modules/account/projections.ts#L18-L66)
- [Границы, хвост и assignment](https://github.com/skrskr7799-design/Vpnshop/blob/5f02cfb4cedee243a92fa2d5528599ce1c0aeea6/apps/api/src/modules/subscriptions/store.ts#L49-L112)
- [Аллокация capture](https://github.com/skrskr7799-design/Vpnshop/blob/5f02cfb4cedee243a92fa2d5528599ce1c0aeea6/apps/api/src/modules/subscriptions/allocation.ts#L44-L109)
- [Renewal preview](https://github.com/skrskr7799-design/Vpnshop/blob/5f02cfb4cedee243a92fa2d5528599ce1c0aeea6/apps/api/src/modules/commerce/commerce.routes.ts#L91)
- [Checkout](https://github.com/skrskr7799-design/Vpnshop/blob/5f02cfb4cedee243a92fa2d5528599ce1c0aeea6/apps/api/src/modules/commerce/orders.ts#L13)
- [Payment attempt](https://github.com/skrskr7799-design/Vpnshop/blob/5f02cfb4cedee243a92fa2d5528599ce1c0aeea6/apps/api/src/modules/payments/attempts.ts#L12)
- [Изменение срока](https://github.com/skrskr7799-design/Vpnshop/blob/5f02cfb4cedee243a92fa2d5528599ce1c0aeea6/apps/api/src/modules/admin/store-commands.ts#L406-L449)

## Review 04 — TECH-06..08 (согласовано владельцем 2026-12-12)

### TECH-06 — полные актуальные данные редактора тарифов

**Классификация:** согласованная доработка read-side, известное ограничение, не дефект write-side. GET /plans/:id/versions возвращает страницу истории; currentOffers и review baseline ограничены доступными строками. MZT_FOUNDATION прямо описывает fallback при отсутствии baseline. Клиентский каталог уже учитывает Plan.isActive, PlanPrice.isActive и OfferVersion.withdrawnAt.

**Согласовано:** отделить полный набор актуальных опубликованных предложений (по всем duration/currency) и их фактическую доступность в каталоге от пагинированной истории, editable plan metadata и черновика UI. Не считать Plan.isActive доказательством существования доступного предложения или готовности payment provider. Предпросмотр сравнивает именно актуальную matching version; не выдавать неизвестный baseline за новую публикацию. Read-side получать согласованный снимок данных и revision; сохранять expectedVersion, RBAC и действующие protected actions. Не изменять структуру Plan/PlanPrice/OfferVersion, правила публикации, цены/валюты, immutable snapshots, checkout и финансовое ядро. Использовать существующие MZT-компоненты.

**Приёмка:** старое действующее предложение вне первой страницы при множестве версий другого предложения; активный/неактивный план и price, отозванная версия, пустой тариф, несколько валют и длительностей, повторная загрузка/конкурентная публикация, корректный fallback при неизвестном baseline, сохранённая история и ранее оформленные заказы.

### TECH-07 — сохранение правил повторной публикации

**Классификация:** намеренное поведение, изменение backend исключено из реализации. publishOffer переиспользует идентичную действующую версию; publishPlanTerms увеличивает Plan.revision. Сравнение planRevision защищает от применения устаревшей запланированной команды; не ослаблять этот механизм.

**Согласовано:** если полное сопоставление с актуальными условиями TECH-06 доказывает отсутствие изменений, интерфейс сообщает об этом и не предлагает ненужную повторную публикацию. Не блокировать нужную публикацию при неизвестном baseline, неактивном price или отозванной версии. Если реальная команда отправлена, сохранить существующие правила ревизий и расписания; не менять no-op семантику API, idempotency, immutable offer history, worker или stale-schedule checks. Предупреждение о влиянии реальной публикации на расписание — в рамках существующего preview, без нового workflow.

**Приёмка:** идентичные условия, реальное изменение, возврат к прежним условиям после отзыва, несколько currency/duration, stale/unknown baseline. Существующие тесты отмены/устаревания расписания и неизменности checkout snapshots сохранить.

### TECH-08 — история запланированных публикаций

**Классификация:** согласованное улучшение чтения, не доказанный дефект планировщика. Команда plan.schedule запрещает вторую SCHEDULED запись под plan lock; при нормальном использовании ожидающая запись не вытесняется более новыми задачами. API отдаёт последние 10 записей; UI v2.4.0 уже группирует pending/history.

**Согласовано:** сохранить одну ожидающую публикацию на тариф, существующий worker, даты и переходы SCHEDULED/PUBLISHED/CANCELED/SUPERSEDED, авторизацию и проверку plan revision. Предоставить независимо доступную ожидающую публикацию и keyset-пагинацию полной истории (с корректными пустыми состояниями, датами и статусами), не переделывать утверждённый дизайн. Не добавлять множественное расписание, автообновление ревизии устаревшей задачи или новую семантику исполнения.

**Приёмка:** более 10 исторических записей, независимое чтение ожидающей публикации, стабильный cursor, отсутствие дублей при обновлении, RBAC, действующие проверки concurrent worker/отмена/устаревание, сохранность заказов. Точные DTO/endpoint и реализацию согласовать с текущими contracts; миграция или изменение write-side не требуется по результатам review.

### Источники Review 04

- [Admin plans read API](https://github.com/skrskr7799-design/Vpnshop/blob/5f02cfb4cedee243a92fa2d5528599ce1c0aeea6/apps/api/src/modules/admin/routes/plans.routes.ts)
- [Catalog](https://github.com/skrskr7799-design/Vpnshop/blob/5f02cfb4cedee243a92fa2d5528599ce1c0aeea6/apps/api/src/modules/commerce/commerce.routes.ts#L20-L35)
- [Offer publication/versioning](https://github.com/skrskr7799-design/Vpnshop/blob/5f02cfb4cedee243a92fa2d5528599ce1c0aeea6/apps/api/src/modules/commerce/offers.ts)
- [Scheduling commands](https://github.com/skrskr7799-design/Vpnshop/blob/5f02cfb4cedee243a92fa2d5528599ce1c0aeea6/apps/api/src/modules/admin/store-commands.ts#L84-L137)
- [Scheduled publication worker](https://github.com/skrskr7799-design/Vpnshop/blob/5f02cfb4cedee243a92fa2d5528599ce1c0aeea6/apps/api/src/modules/commerce/offer-publications.ts)
- [Integration tests](https://github.com/skrskr7799-design/Vpnshop/blob/5f02cfb4cedee243a92fa2d5528599ce1c0aeea6/apps/api/src/modules/commerce/commerce.int.test.ts#L270-L325)
- [MZT Foundation — known baseline limitation](https://github.com/skrskr7799-design/Vpnshop/blob/5f02cfb4cedee243a92fa2d5528599ce1c0aeea6/docs/design/MZT_FOUNDATION.md#L124)

## Review 05 — TECH-09 (согласовано владельцем 2026-12-12)

### TECH-09 — достоверные данные о сеансах

**Классификация:** read-side и UX, не переработка Identity. В админке sessionPage и /users/:id/sessions уже имеют keyset pagination, серверное вычисление состояния, существующие команды отзыва. Группировка SessionCards применяется к текущей странице; общий activeCount в AdminWorkspace известен только при nextCursor=null. Public listDevices отдаёт только все действующие session families без пагинации и корректно маркирует текущий сеанс, но UI называет количество сеансов устройствами.

**Согласовано:** серверные счётчики независимо от страницы, текущий сеанс отдельно от истории (только для собственной сессии), отдельная выборка активных/истории и стабильная пагинация/фильтры. Для карточек клиента и сотрудника не выдавать чужой сеанс за текущий. Сохранить существующий UI v2.4.0, устранить зависимость группировки от страницы и подпись «устройства» там, где считаются login sessions. Для self-service клиента не добавлять историю по умолчанию без проверки необходимости и текущей политики видимости; сохранить совместимость действующего /auth/sessions. Различать admin idle expiry и customer expiry, revoked precedence, UNKNOWN и отсутствие данных; счётчики и выборки согласованы на один момент времени, фильтры до cursor, не дублировать текущий сеанс. Сохранить RBAC и минимизацию DTO, не расширять выдачу сетевых данных. Не менять refresh/token TTL, idle, 2FA, passkeys, session revocation, retention и VPN device limit. TECH-18 отдельно касается недостающих административных действий.

**Приёмка:** текущая запись за первой страницей, 50 исторических и 3 активных, no sessions, expiry/revoke/refresh между запросами, cursor scope и фильтры, корректные counts, чужой target denial, отсутствие новых чувствительных полей, существующие revoke/revoke-others и self logout. Клиентский счётчик — сеансы, не физические устройства.

Источники: [staff sessions](https://github.com/skrskr7799-design/Vpnshop/blob/5f02cfb4cedee243a92fa2d5528599ce1c0aeea6/apps/api/src/modules/admin/staff.ts#L254-L304), [customer sessions admin API](https://github.com/skrskr7799-design/Vpnshop/blob/5f02cfb4cedee243a92fa2d5528599ce1c0aeea6/apps/api/src/modules/admin/routes/read.routes.ts#L260-L275), [public sessions](https://github.com/skrskr7799-design/Vpnshop/blob/5f02cfb4cedee243a92fa2d5528599ce1c0aeea6/apps/api/src/modules/auth/session.service.ts#L141-L154), [AdminWorkspace](https://github.com/skrskr7799-design/Vpnshop/blob/5f02cfb4cedee243a92fa2d5528599ce1c0aeea6/apps/admin/src/AdminWorkspace.tsx#L485-L493), [SessionCards](https://github.com/skrskr7799-design/Vpnshop/blob/5f02cfb4cedee243a92fa2d5528599ce1c0aeea6/apps/admin/src/views.tsx#L472), [SecurityPage](https://github.com/skrskr7799-design/Vpnshop/blob/5f02cfb4cedee243a92fa2d5528599ce1c0aeea6/apps/web/src/features/auth/pages/SecurityPage.tsx).

## Отложенные задачи — НЕ ВКЛЮЧАТЬ в ближайшую реализацию

**Решение владельца 2026-12-12:** TECH-10 и TECH-11 отложены, будут выполнены отдельными этапами после отдельного согласования. Ни код, ни workflow, ни CLI, ни настройки Docker/registry сейчас не менять по этим пунктам. Ниже сохранён контекст и предварительная спецификация, не разрешение на реализацию.

### TECH-10 — Deployment Storage & Safe Image Cleanup (DEFERRED)

**Причина:** после ряда обновлений на VPS закончилось место, backup не прошёл проверку. Текущий CLI prune() удаляет только каталоги релизов, защищает current/previous/pending source+target/last-successful-release и три последних; Docker images и build cache остаются. Точная экономия места на реальном хосте не измерена. Простое глобальное prune опасно.

**Будущий отдельный этап, проект требований:**
- Сначала read-only инвентаризация: файловые системы root, backup и Docker data-root, доступное место, image IDs/repo digests, references/tag aliases, контейнеры включая stopped, shared layers, build cache отдельно. Doctor может сообщать факты и оценку освобождаемого места, не менять состояние. Не выдавать сумму виртуальных размеров за реально освобождаемые байты.
- До удаления старых release directories сохранять проверяемую локальную историю принадлежности образов на основании валидированных release manifests (release.env/release-images.json), точных digest/ID и фактической загрузки. Атомарность и права доступа как у state; сохранить сведения после prune, не угадывать принадлежность по имени, дате или dangling. Для старых установок с утраченными манифестами fail closed; неизвестные образы оставить. Учитывать shared images и чужие aliases, не удалять образ, если он используется другими установками/проектами; не обещать освобождение всех старых образов без доказательства.
- Предлагаемый интерфейс `vpnshop cleanup --dry-run` (read-only plan) и `vpnshop cleanup` (целевое удаление после существующего защищённого operator flow). Привязать к deployment lock, проверить pending operation и фактические Docker references повторно непосредственно перед удалением. Не использовать force, global prune или удаление по возрасту. Docker daemon должен отклонять удаления используемых образов; учесть внешние гонки, которые локальный lock не контролирует. При неопределённости пропустить объект и объяснить причину.
- Защищать образы всех удерживаемых релизов (не только current/previous), pending source/target, last-successful-release, трёх последних и иных сохранённых recovery points, всех существующих контейнеров независимо от состояния, сторонних проектов. Для split Core/Edge определить локальный состав и совместимые rollback points, не предполагать одинаковый набор образов на хостах.
- Опциональная автоматическая очистка только после завершённого успешного update, фиксации last-successful-release и отсутствия pending; предусмотреть сохранение реестра до prune каталогов. Не запускать автоматически во время pull, restore, config apply, rollback или recovery. Ошибка уборки — отдельное предупреждение, не откат уже проверенного релиза. Политику включения/выключения и retention ещё согласовать.
- Нехватка места до update: показать причину и безопасный план cleanup, не удалять автоматически до согласованной политики, не обходить min_space, backup/migration gates. Раздельно оценить storage для pull, распаковки, safety backup, PostgreSQL, logs и build cache. Общий build cache только диагностика, не часть автоматической уборки.
- Запрещено затрагивать containers/volumes, PostgreSQL data, backups, config, secrets, credentials, чужие images и общий build cache. Не вводить новый глобальный Docker daemon lock как замену фактической проверке.
- Приёмка на изолированном Docker: dry-run без mutations; update/rollback/recover; shared layers/aliases, stopped containers, сторонний проект, missing/corrupt manifest, pending operation, lock contention, внешний pull/start race, failed cleanup, interrupted cleanup/retry, insufficient disk, Single/Core/Edge. Проверить реальный rollback без лишнего pull защищённых образов, сохранность данных и точность отчёта. Не удалять данные с рабочего VPS в ходе разработки.

Источники: [CLI prune/min_space](https://github.com/skrskr7799-design/Vpnshop/blob/5f02cfb4cedee243a92fa2d5528599ce1c0aeea6/ops/scripts/vpnshop_cli.py#L1399-L1430), [operation lock](https://github.com/skrskr7799-design/Vpnshop/blob/5f02cfb4cedee243a92fa2d5528599ce1c0aeea6/ops/scripts/vpnshop_cli.py#L898), [successful update completion](https://github.com/skrskr7799-design/Vpnshop/blob/5f02cfb4cedee243a92fa2d5528599ce1c0aeea6/ops/scripts/vpnshop_cli.py#L1639), [manifest validation](https://github.com/skrskr7799-design/Vpnshop/blob/5f02cfb4cedee243a92fa2d5528599ce1c0aeea6/ops/scripts/release_bundle.py#L73), [operator contract](https://github.com/skrskr7799-design/Vpnshop/blob/5f02cfb4cedee243a92fa2d5528599ce1c0aeea6/docs/V2_OPERATIONS.md).

### TECH-11 — Private Release Infrastructure (DEFERRED)

Сохранить исходный план PRI-01..04 в [историческом аудите](V2_OPERATIONAL_AUDIT.md#tech-11--private-release-infrastructure-pri-0104). Цель — приватные исходники и безопасная публикация, установка, upgrade/reuse/rollback без требования временно открыть репозиторий. Проверить фактические права/привязки всех семи GHCR packages, диагностику без токенов, актуальные ограничения GitHub Attestations для private и возможную стандартную trust/signature scheme. Конкретная причина прежнего GHCR сбоя не установлена; криптографический инструмент и модель доверия не выбраны. Подпись не тождественна provenance. Нужны независимое распространение trust anchor, защита/ротация/отзыв ключей, совместимость со старыми аттестациями, bootstrap verification и private acceptance. Не ослаблять checksum, digest, provenance, security scans, migration gates, environment approvals или rollback. Не менять рабочую инфраструктуру в ближайшем задании Codex.

## Review 06 — TECH-12/13 (согласовано владельцем 2026-12-12)

### TECH-12 — эксплуатационная простота (RULE / отдельный REVIEW)

**Согласовано:** исключить из ближайшей реализации как самостоятельное широкое задание на переделку ограничений. Вместо этого для всех TECH-пунктов действует обязательное правило: сохранять RBAC, step-up, проверку identity, idempotency, concurrency/version guards, транзакции, финансовую целостность и аудит; автоматизировать необоснованные ручные шаги только при доказанном сохранении защитной цели. Не считать неудобство достаточным доказательством дефекта. Не поручать Codex произвольно упрощать ограничения.

**Отдельное обсуждение:** после согласования остальных TECH-пунктов вернуться к TECH-12 как к эксплуатационному review, а не автоматической реализации. Пройти реальные сценарии OWNER/ADMIN/SUPPORT и клиента: клиенты, подписки, тарифы, сотрудники, поддержка, настройки и опасные операции. Для каждого неудобства отдельно описать наблюдение, назначение действующей защиты, возможное упрощение и его риск; сохранять уже согласованные решения, не дублировать задачи. Только после отдельного согласия владельца добавлять конкретные изменения в backlog. Реальные сценарии проверить на стенде/установке без опасных действий на production. Конкретный перечень и момент live review согласовать отдельно.

### TECH-13 — жизненный цикл сотрудников

**Классификация:** согласованное расширение намеренной текущей политики. Сейчас BLOCKED обратим, DEACTIVATED конечный: staff.status устанавливает deactivatedAt, guardStaffChange и StaffActions запрещают последующие обычные мутации. Не переписывать Identity.

**Согласовано:** сохранить ACTIVE и BLOCKED, добавить явное восстановление DEACTIVATED и архивирование. ACTIVE↔BLOCKED; ACTIVE/BLOCKED→DEACTIVATED; DEACTIVATED→ACTIVE через отдельную защищённую операцию с новыми учётными данными; DEACTIVATED↔ARCHIVED. Возврат из архива только в DEACTIVATED, без автоматического доступа. Архивные записи исключены из рабочего списка и доступны отдельным фильтром. Восстановление не оживляет старые сессии, passkeys, challenges, invitations или открытые назначения; связанный lifecycle проверить совместно с TECH-14/15. Не менять existing staff:write OWNER-only, запрет самодеактивации, last-owner protection, lockStaffWrites, version, step-up, idempotency и audit. Проверить фактический отзыв ключей: invalidateStaff по умолчанию не обязательно отзывает все passkey credentials, поэтому для новых переходов обеспечить требуемый revoke и не опираться только на UI. Не ослаблять вход/2FA или существующие ограничения для прочих операций.

**Физическое удаление:** только из архива, только ошибочно созданная учётная запись без значимой истории работы и зависимостей. Проверять реальные FK и логические ссылки, включая AuditLog.actorId/entityId, AdminCommand.actorId/targetId, SupportMessage.actorId, SupportEvent.actorId, assignments, финансовые операции и прочие зависимости. Действия владельца по созданию/архивированию/удалению ошибочной записи сами по себе не блокируют удаление навсегда, но сохраняются в аудите с однозначным обозначением удалённого аккаунта. Безопасно классифицировать служебные auth-записи; при значимых связях или неизвестности — отказ с причиной. Проверка и удаление атомарны под блокировками, без каскадного удаления чужой истории или ослабления FK. Политику username reuse и конкретную реализацию новой модели хранения проверить отдельно; не считать mockup утверждённой схемой БД.

**Приёмка:** все допустимые/недопустимые переходы, OWNER-only direct API, self/last-owner guards, конкурентный вход/команды, отзыв прежних credentials/sessions, новый временный пароль при восстановлении, архивный фильтр и пагинация, отсутствие восстановления прежних назначений, запрет удаления сотрудника с реальной историей, успешное удаление действительно ошибочной записи с сохранением журнала, retry/audit. Использовать существующие MZT-компоненты. Не добавлять ADMIN/SUPPORT полномочия на staff management.

Источники: [staff commands and guards](https://github.com/skrskr7799-design/Vpnshop/blob/5f02cfb4cedee243a92fa2d5528599ce1c0aeea6/apps/api/src/modules/admin/staff.ts), [StaffActions](https://github.com/skrskr7799-design/Vpnshop/blob/5f02cfb4cedee243a92fa2d5528599ce1c0aeea6/apps/admin/src/actions.tsx#L373-L416), [invalidateStaff](https://github.com/skrskr7799-design/Vpnshop/blob/5f02cfb4cedee243a92fa2d5528599ce1c0aeea6/apps/api/src/modules/admin/auth/admin-auth.service.ts#L220), [Prisma schema](https://github.com/skrskr7799-design/Vpnshop/blob/5f02cfb4cedee243a92fa2d5528599ce1c0aeea6/apps/api/prisma/schema.prisma), [existing staff tests](https://github.com/skrskr7799-design/Vpnshop/blob/5f02cfb4cedee243a92fa2d5528599ce1c0aeea6/apps/api/src/modules/admin/admin.v2.int.test.ts). Повторный прогон и live acceptance не выполнялись.

## Очередь review

TECH-01..09 и TECH-13 — согласованы требования (TECH-07 backend исключён). TECH-10/11 — DEFERRED, не включать в ближайшую реализацию. TECH-12 — RULE для разработки, отдельное эксплуатационное обсуждение после рассмотрения остальных пунктов; не широкая задача на реализацию. TECH-14..25 — ожидают повторного рассмотрения. Следующий блок TECH-14/15. Инженерные детали и live acceptance остаются открыты.
