# Контракт и независимое сравнение · 26.12.2026 UTC

Индекс [Platega](https://docs.platega.com/llms.txt). Номера P ведут к прочитанным страницам ниже. DOC = VERIFIED FROM OFFICIAL DOCUMENTATION только для написанного в спецификации. Q = REQUIRES MERCHANT QUALIFICATION. OpenAPI 3.0.1, у callbacks 3.1.0, info.version 1.0.0 не определяет поколение HTTP endpoint. Даты последней правки и исторический diff UNKNOWN. Проверка merchant API BLOCKED.

|Предмет|DOC|Неопределённость и решение|
|---|---|---|
|P4,7|api.payplatform.cc и рекомендованный для европейских серверов api.eu.payplatform.cc с теми же схемами, JSON, X-MerchantId и X-Secret. Домен формы динамический|app.platega.io фигурирует в [2934](https://github.com/BEDOLAGA-DEV/remnawave-bedolaga-telegram-bot/issues/2934), текущий допуск UNKNOWN. Q отдельно host, регион, метод, контракт, доверенные origins. При смене домена нужна подтверждённая актуализация доверия, иначе WAIT и дело. Не переписывать URL и fragment.|
|P32,55|POST /transaction/process с paymentMethod, 2 СБП QR, 11 эквайринг. paymentDetails.amount и currency, description, return, failedUrl, metadata. Пример transactionId, redirect, PENDING, expiresIn 00:15:00|Не универсальный TTL. Сохранять полученный срок отдельно от order expiry. Проверить момент отсчёта, minor scale и округление, доступность карт.|
|P33|POST /v2/transaction/process без заданного метода, hosted checkout. Обязательные paymentDetails, description, return, failedUrl, metadata. Ответ transactionId, status, url, expiresIn, rate|Текст P7 и P33 говорит redirect. Не навязывать V1 paymentMethod. Q какой вариант принимает касса и какой action безопасен. Два разных URL одновременно → review.|
|P32,33|payload и orderId есть в схемах. metadata.user_email обязателен, userId по категории. Варианты реальный email, Telegram numeric ID @telegram.org, при отсутствии email постоянный ID с почтовым доменом|Q законность и выбор варианта. AM-01 сохраняет привязку через стабильную внутреннюю учётную запись, предложен отдельный неизменяемый merchant-scoped ID. Не конструировать чужой почтовый адрес без согласования. Минимизировать metadata, reference непрозрачен.|
|P35|GET /transaction/{id}, статус и реквизиты, payload, expiresIn, amountUsdt, comission, comissionUsdt, mechantId в схеме|Q точный casing, доступность и единицы. Нет доказательства поиска по reference, идемпотентности POST, лимитов, Retry-After или окончательности 404. При timeout POST не повторять. GET с backoff и bounded Retry-After.|
|P18|Один callback URL на merchant, заголовки как в P4, camelCase, отсутствующие значения опускаются, 200 OK, timeout 30 s, возможен ручной повтор|Текст заявляет три попытки и одновременно первую плюс 5/10/15 минут. Не рассчитывать на точное число. Секрет не защищает от replay. До квалификации подтверждать lookup и согласовывать отличия.|
|P47–51,54|Базовый enum содержит PENDING, CANCELED, CONFIRMED, CHARGEBACKED. Callback дополнительно DISPUTED и PARTIALLY_REFUNDED|Не исчерпывающий enum. PENDING ждём, PENDING → CANCELED закрывает счёт. DISPUTED резервирует средства, DISPUTED → CONFIRMED снимает проверку. CHARGEBACKED возможен из CONFIRMED, частичного возврата или спора. Тип списания из статуса не выводится.|
|P40|GET /transaction/{id}/cancel-supported без amount для полного, с amount для частичного, supported, partialSupported, totalDeductUsdt, penaltyNativeAmount/Currency, penaltyUsdt, penaltyConversionRate, требуется доступный баланс|Preflight не резервирует. Проверить заново при допуске, хранить quote отдельно от проведённой комиссии.|
|P41|POST /transaction/{id}/cancel без тела возвращает всю оплату с USDT-баланса, amount даёт 400. accepted, manualControlRequired, nullable refundOperationId, message|Это возврат, cancel unpaid UNKNOWN. Гарантия ключа полного возврата UNKNOWN. После partial отдельно квалифицировать остаток. accepted не финал, при потере ответа только сверка.|
|P42|POST /transaction/{id}/cancel-partial (в paths конкретный UUID). Исходная валюта, amount ≥0.01 и до двух десятичных знаков, остаток учитывает выполняемые. Idempotency-Key ≤128, одинаковая сумма возвращает операцию, иная 409 IDEMPOTENCY_CONFLICT|Q срок хранения ключа, область уникальности, количество, минимумы метода, точный шаблон пути. Повтор может вернуть accepted=false с прежним ID, не освобождать по этому признаку.|
|P41,42,49,50|refundOperationId соответствует refundId, refundAmount операция, refundedAmount накоплено, refundableAmount остаток. Succeeded и Declined различаются, при полном возврате CHARGEBACKED|При Declined денег нет. Сверять cumulative, не суммировать snapshots. Без ID, при расхождении, банковском возврате или спорной причине сохранять evidence и case. Retrieve refund и полная история UNKNOWN.|
|P36–38|POST /transaction/export/csv и /excel возвращают ссылку. /json описание говорит о ссылке, схема показывает массив с recordId, createdAt, amount, currencyCode, payload, status, paymentMethod. Фильтры statuses, paymentMethods, from/to, timeZoneId|Q формат, стабильность recordId, сопоставление transactionId, truncation, границы, pagination, fees, settlement, история disputes/refunds. Полная реконструкция из snapshot не доказана.|

### Доказательная граница

Только доказанный отказ до создания или подтверждённая полнота отрицательного поиска после окна согласованности позволяет закрыть отсутствие счёта. Потерянный ответ восстанавливается через однозначный lookup, callback или выписку по привязке. PENDING не даёт права. CONFIRMED требует совпадения merchant, invoice, reference, суммы и валюты. transactionId идентифицирует платёж. Использовать как ключ capture допустимо лишь при гарантии одного capture. Уникальные event, capture и dispute ID UNKNOWN. Наличие ключа движения в БД и эквивалентность полей доказывают уже состоявшийся локальный учёт. Новый источник доказательства сохранять и при дубле.

createdAt выгрузки, авторизация, paidAt, captureAt, receivedAt, observedAt lookup, settlementAt и refundAt имеют разную семантику. В P35/47 не подтверждён канонический captureAt. Сохранять источник, точность, UTC offset, интервал неопределённости и исходное значение. Доказанный факт без времени допускается в Ledger с null и делом, без автоматического grant. Даже интервал целиком внутри окна требует отдельного решения о политике и пересмотра allocation, SQL RPI, reversals и replay. Задержка webhook сама по себе не делает своевременную оплату поздней.

### Bedolaga · VERIFIED FROM SOURCE CODE

Пути относительно app. [История #3380](https://github.com/BEDOLAGA-DEV/remnawave-bedolaga-telegram-bot/commit/a1cf1d88) и [#3422](https://github.com/BEDOLAGA-DEV/remnawave-bedolaga-telegram-bot/commit/d9701010) показывают доработки сверки, защиты callbacks и reversals. #2934 сообщает о 400 No available card cascades на V1 для карт, работающем СБП и поле url V2. Это опыт конкретной интеграции. LICENSE содержит Commons Clause v1.0. Копирование не проводилось.

|Механизм|VPNShop|Bedolaga|Плюс и минус|Решение|
|---|---|---|---|---|
|Каталог|CARD/SBP|[services/payment_method_config_service.py:455–595](https://github.com/BEDOLAGA-DEV/remnawave-bedolaga-telegram-bot/blob/bbcdac1cd47729b848e125e47917fb25e36794bd/app/services/payment_method_config_service.py#L455-L595), [cabinet/routes/balance.py:542–575](https://github.com/BEDOLAGA-DEV/remnawave-bedolaga-telegram-bot/blob/bbcdac1cd47729b848e125e47917fb25e36794bd/app/cabinet/routes/balance.py#L542-L575) выбирают активные методы, [services/payment/platega.py:215–234](https://github.com/BEDOLAGA-DEV/remnawave-bedolaga-telegram-bot/blob/bbcdac1cd47729b848e125e47917fb25e36794bd/app/services/payment/platega.py#L215-L234) проверяет min/max|удобный выбор, ветвление по именам и деление /100|улучшить через capabilities и точный decimal|
|Payer|не входит в CreatePayment|services/payment/payer_identity.py, [payment/platega.py:243](https://github.com/BEDOLAGA-DEV/remnawave-bedolaga-telegram-bot/blob/bbcdac1cd47729b848e125e47917fb25e36794bd/app/services/payment/platega.py#L243), [platega_service.py:94](https://github.com/BEDOLAGA-DEV/remnawave-bedolaga-telegram-bot/blob/bbcdac1cd47729b848e125e47917fb25e36794bd/app/services/platega_service.py#L94)|единое построение, требования различны|заимствовать идею проекции с минимизацией|
|Версии|mock|[services/platega_service.py:94–114](https://github.com/BEDOLAGA-DEV/remnawave-bedolaga-telegram-bot/blob/bbcdac1cd47729b848e125e47917fb25e36794bd/app/services/platega_service.py#L94-L114),390–399 общий body и redirect or url, [payment/platega.py:268–295](https://github.com/BEDOLAGA-DEV/remnawave-bedolaga-telegram-bot/blob/bbcdac1cd47729b848e125e47917fb25e36794bd/app/services/payment/platega.py#L268-L295) сохраняет expiry|совместимость, нет доказательства равенства схем|улучшить отдельными codec и проверкой origin|
|Create|намерение до HTTP|[services/payment/platega.py:246–280](https://github.com/BEDOLAGA-DEV/remnawave-bedolaga-telegram-bot/blob/bbcdac1cd47729b848e125e47917fb25e36794bd/app/services/payment/platega.py#L246-L280) POST до локального CRUD, [database/crud/platega.py:54](https://github.com/BEDOLAGA-DEV/remnawave-bedolaga-telegram-bot/blob/bbcdac1cd47729b848e125e47917fb25e36794bd/app/database/crud/platega.py#L54) commit. [services/platega_service.py:67–69](https://github.com/BEDOLAGA-DEV/remnawave-bedolaga-telegram-bot/blob/bbcdac1cd47729b848e125e47917fb25e36794bd/app/services/platega_service.py#L67-L69),253–316 до трёх попыток при timeout, client error, 500/502/503/504|устойчивость чтения, после принятого POST и потери ответа возможны второй invoice и сирота при crash|сохранить VPNShop, не использовать общий retry POST|
|Webhook|durable inbox|[webserver/payments.py:965–982](https://github.com/BEDOLAGA-DEV/remnawave-bedolaga-telegram-bot/blob/bbcdac1cd47729b848e125e47917fb25e36794bd/app/webserver/payments.py#L965-L982) проверяет непустые credentials compare_digest, пустой ping отдельно|полезная проверка, нет доказательства durable ACK одним этим кодом|заимствовать guard, сохранить inbox|
|Поиск|due checks|[services/payment_verification_service.py:487](https://github.com/BEDOLAGA-DEV/remnawave-bedolaga-telegram-bot/blob/bbcdac1cd47729b848e125e47917fb25e36794bd/app/services/payment_verification_service.py#L487),1484,1561–1566,1949–1950 pending, локальные ID, ручной status|восстановимы известные строки, не доказывает recovery потерянного create|улучшить импортом и независимым checkpoint|
|Возвраты|intent и ledger|[services/payment/platega.py:82–188](https://github.com/BEDOLAGA-DEV/remnawave-bedolaga-telegram-bot/blob/bbcdac1cd47729b848e125e47917fb25e36794bd/app/services/payment/platega.py#L82-L188) cumulative, review, source lock, [database/crud/platega.py:73–77](https://github.com/BEDOLAGA-DEV/remnawave-bedolaga-telegram-bot/blob/bbcdac1cd47729b848e125e47917fb25e36794bd/app/database/crud/platega.py#L73-L77) FOR UPDATE|сериализация полезна, fallback по cumulative слабее стабильного ID|собственный движок и quarantine|
|Продление и отчёты|PeriodGrant без кошелька|[services/payment/platega.py:345–456](https://github.com/BEDOLAGA-DEV/remnawave-bedolaga-telegram-bot/blob/bbcdac1cd47729b848e125e47917fb25e36794bd/app/services/payment/platega.py#L345-L456) подписки, [payment_verification_service.py:1906–1950](https://github.com/BEDOLAGA-DEV/remnawave-bedolaga-telegram-bot/blob/bbcdac1cd47729b848e125e47917fb25e36794bd/app/services/payment_verification_service.py#L1906-L1950) recurring, #3422 баланс и комиссии|широкое покрытие, другая экономика|отложить recurring, не переносить баланс. Полнота settlement отчётов UNKNOWN|

Тестовые ориентиры Bedolaga tests/services/test_platega_service.py, test_platega_callback_casing.py, test_payment_service_platega.py и tests/database/test_platega_sbp_renewal_lock_postgres.py. NOT RUN.

### Каналы

P90 и P91 требуют Stars для цифровых услуг внутри Telegram. Страница P92 показывает несколько сообщений. Именно [564](https://t.me/durov/564) от 17.11.2026 UTC говорит «VPN bots in authoritarian countries are exempt». Пост 562 от 15.11 о другом. Список стран, критерий пользователя или магазина, применимость к Mini App, платформам и текущим правилам UNKNOWN. До подтверждения отдельно для каждого канала закрыть соответствующий маршрут. Stars опционален в ядре. P93 документирует сохранение первого результата Stripe при идемпотентном запросе, включая 500. Не переносить на Platega. P94 Crypto Pay BLOCKED, два обращения вернули error code 1014.

## Реестр ссылок

* [P4](https://docs.platega.com/%D0%B0%D0%B2%D1%82%D0%BE%D1%80%D0%B8%D0%B7%D0%B0%D1%86%D0%B8%D1%8F-2499113m0.md)
* [P7](https://docs.platega.com/%D0%B0%D0%B4%D1%80%D0%B5%D1%81-%D0%BF%D0%BB%D0%B0%D1%82%D1%91%D0%B6%D0%BD%D0%BE%D0%B9-%D1%84%D0%BE%D1%80%D0%BC%D1%8B-2544555m0.md)
* [P18](https://docs.platega.com/%D0%BA%D0%BE%D0%BB%D0%B1%D1%8D%D0%BA%D0%B8-%D0%BE%D0%B1%D1%89%D0%B0%D1%8F-%D0%B8%D0%BD%D1%84%D0%BE%D1%80%D0%BC%D0%B0%D1%86%D0%B8%D1%8F-2499110m0.md)
* [P32](https://docs.platega.com/%D1%81%D0%BE%D0%B7%D0%B4%D0%B0%D0%BD%D0%B8%D0%B5-%D0%BF%D0%BB%D0%B0%D1%82%D0%B5%D0%B6%D0%BD%D0%BE%D0%B9-%D1%81%D1%81%D1%8B%D0%BB%D0%BA%D0%B8-%D1%81-%D0%B7%D0%B0%D0%B4%D0%B0%D0%BD%D0%BD%D1%8B%D0%BC-%D0%BC%D0%B5%D1%82%D0%BE%D0%B4%D0%BE%D0%BC-29203843e0.md)
* [P33](https://docs.platega.com/%D1%81%D0%BE%D0%B7%D0%B4%D0%B0%D0%BD%D0%B8%D0%B5-%D0%BF%D0%BB%D0%B0%D1%82%D0%B5%D0%B6%D0%BD%D0%BE%D0%B9-%D1%81%D1%81%D1%8B%D0%BB%D0%BA%D0%B8-%D0%B1%D0%B5%D0%B7-%D0%B7%D0%B0%D0%B4%D0%B0%D0%BD%D0%BD%D0%BE%D0%B3%D0%BE-%D0%BC%D0%B5%D1%82%D0%BE%D0%B4%D0%B0-46297329e0.md)
* [P35](https://docs.platega.com/%D0%BF%D1%80%D0%BE%D0%B2%D0%B5%D1%80%D0%BA%D0%B0-%D1%81%D1%82%D0%B0%D1%82%D1%83%D1%81%D0%B0-%D0%BE%D0%BF%D0%BB%D0%B0%D1%82%D1%8B-%D0%BF%D0%BB%D0%B0%D1%82%D0%B5%D0%B6%D0%B0-29203844e0.md)
* [P36](https://docs.platega.com/%D0%B2%D1%8B%D0%B3%D1%80%D1%83%D0%B7%D0%BA%D0%B0-%D1%82%D1%80%D0%B0%D0%BD%D0%B7%D0%B0%D0%BA%D1%86%D0%B8%D0%B9-%D0%B2-csv-37963792e0.md)
* [P37](https://docs.platega.com/%D0%B2%D1%8B%D0%B3%D1%80%D1%83%D0%B7%D0%BA%D0%B0-%D1%82%D1%80%D0%B0%D0%BD%D0%B7%D0%B0%D0%BA%D1%86%D0%B8%D0%B9-%D0%B2-excel-37963794e0.md)
* [P38](https://docs.platega.com/%D0%B2%D1%8B%D0%B3%D1%80%D1%83%D0%B7%D0%BA%D0%B0-%D1%82%D1%80%D0%B0%D0%BD%D0%B7%D0%B0%D0%BA%D1%86%D0%B8%D0%B9-%D0%B2-json-37991987e0.md)
* [P40](https://docs.platega.com/%D0%BF%D1%80%D0%BE%D0%B2%D0%B5%D1%80%D0%BA%D0%B0-%D0%B2%D0%BE%D0%B7%D0%BC%D0%BE%D0%B6%D0%BD%D0%BE%D1%81%D1%82%D0%B8-%D0%BE%D1%82%D0%BC%D0%B5%D0%BD%D1%8B-%D1%82%D1%80%D0%B0%D0%BD%D0%B7%D0%B0%D0%BA%D1%86%D0%B8%D0%B8-38219023e0.md)
* [P41](https://docs.platega.com/%D0%BE%D1%82%D0%BC%D0%B5%D0%BD%D0%B0-%D1%82%D1%80%D0%B0%D0%BD%D0%B7%D0%B0%D0%BA%D1%86%D0%B8%D0%B8-38225949e0.md)
* [P42](https://docs.platega.com/%D1%87%D0%B0%D1%81%D1%82%D0%B8%D1%87%D0%BD%D0%B0%D1%8F-%D0%BE%D1%82%D0%BC%D0%B5%D0%BD%D0%B0-%D1%82%D1%80%D0%B0%D0%BD%D0%B7%D0%B0%D0%BA%D1%86%D0%B8%D0%B8-45635137e0.md)
* [P47](https://docs.platega.com/confirmed-29209725e0.md)
* [P48](https://docs.platega.com/canceled-40029713e0.md)
* [P49](https://docs.platega.com/chargebacked-40030962e0.md)
* [P50](https://docs.platega.com/partially-refunded-45635294e0.md)
* [P51](https://docs.platega.com/disputed-46157462e0.md)
* [P54](https://docs.platega.com/paymentstatus-13226215d0.md)
* [P55](https://docs.platega.com/paymentmethodint-13226216d0.md)
* [P90](https://core.telegram.org/bots/payments)
* [P91](https://core.telegram.org/bots/payments-stars)
* [P92](https://t.me/s/durov/562)
* [P93](https://docs.stripe.com/api/idempotent_requests)
* [P94](https://help.send.tg/en/articles/10279948-crypto-pay-api)

## PAY-00C · перенос внешних доказательств

Обзор источников PAY-00 сохранён. Capability по умолчанию не разрешена для live без отдельного квалификационного протокола с account/environment, версиями, endpoint, датой и ответственным. Область повторной квалификации зависит от изменения договора и профиля.

|PAY-08 должен подтвердить|Остаётся закрытым до подтверждения|
|---|---|
|Касса, методы, лимиты, контракт V1/V2, region, payer, origins и условия канала|создание и соответствующее клиентское действие|
|Стабильная identity, финальность отказа, lookup, сроки идемпотентности|повтор POST и fallback при неопределённости|
|Точное время capture, смысл статусов, надёжность источника, правила сверки callback|автоматический зачёт и дополнение доказательства этим источником|
|Отдельные гарантии full и partial, корреляция, остаток, комиссии, история|каждый неподтверждённый вид исходящего возврата независимо|
|Классификация chargeback, debit и reversal|автоматические финансовые выводы и ограничения доступа по неподтверждённому признаку|
|Покрытие экспорта, временные окна и независимое восстановление|возобновление затронутых исходящих команд после восстановления|

Отключённый исходящий capability не выключает запись достоверных входящих фактов. Неоднозначные сведения сохраняются как evidence для рассмотрения. Crypto Pay и будущие адаптеры требуют собственной квалификации. RM-06 отвечает за внешнюю проверку ресурсов и не заменяет ни один пункт.
