# Протокол · VERIFIED BY LOCAL TEST

## PAY-00C · штатный baseline VERIFIED LOCAL

26.12.2026 UTC. Чистая отдельная копия 8a9a5e2b968850f71480387e580e31a974d8099b, история получена для всех git archive и legacy schema. Node 24.22.3, доступный pnpm 11.25.0 вместо заявленного 12.21.0, frozen lockfile, Prisma 6.19.3, Vitest 5.1.0. PostgreSQL 17.12 подтверждён postgres --version в закреплённом образе postgres:17-alpine@sha256:526f86d93c6ea08fd3f1fe5605650cacc781b2c6013169a0ad8f42c7d3d84f32. Команды из корня на машине с Docker и Chromium:

```bash
pnpm install --frozen-lockfile
pnpm db:generate
pnpm --filter @vpn/api test:integration
```

[Штатный runner](../../../apps/api/scripts/integration/run.sh) без правок, без фильтров, одноразовый контейнер на loopback. Exit 0. 35/35 файлов, **595 passed, 0 failed, 0 skipped**. Время Vitest 767,65 s, без подготовки и миграций. [check-results.mjs](../../../apps/api/scripts/integration/check-results.mjs) проверил наличие и успешность каждого assertion во всех обнаруженных файлах. Рабочее дерево тестовой копии осталось чистым. Новые пробы ниже в 595 не входят.

Пройдены чистый deploy и повтор, status/diff схемы, два legacy pass с одинаковой контрольной суммой 15 строк, staff cutover, исторические upgrades, grants, customer-key restore и проверки ролей. Предупреждения pg_dump о циклических FK при data-only и Fastify FSTDEP023 не прервали прогон. Красных тестов нет. Здесь проверены существующие fixtures и восстановление по штатному скрипту. Реальные внешние изменения Remnawave, финансовый PITR и внешняя квалификация не проводились.

|Файл относительно apps/api|Прошло|
|---|---:|
|src/config/product.int.test.ts|2|
|src/modules/account/account.int.test.ts|2|
|src/modules/admin/admin.api.int.test.ts|22|
|src/modules/admin/admin.auth.int.test.ts|23|
|src/modules/admin/admin.commands.int.test.ts|20|
|src/modules/admin/admin.v2.int.test.ts|23|
|src/modules/admin/customer-search-scale.int.test.ts|9|
|src/modules/admin/metrics.int.test.ts|1|
|src/modules/admin/notification.int.test.ts|3|
|src/modules/auth/auth.int.test.ts|34|
|src/modules/auth/family.int.test.ts|6|
|src/modules/auth/mzt-names.int.test.ts|3|
|src/modules/auth/no-mail.int.test.ts|1|
|src/modules/commerce/commerce.int.test.ts|16|
|src/modules/fulfillment/fulfillment.int.test.ts|20|
|src/modules/fulfillment/fulfillment.lease.int.test.ts|2|
|src/modules/fulfillment/fulfillment.process.int.test.ts|4|
|src/modules/fulfillment/revision.int.test.ts|213|
|src/modules/oauth/oauth.routes.int.test.ts|32|
|src/modules/oauth/oauth.service.int.test.ts|18|
|src/modules/passkeys/passkey.int.test.ts|20|
|src/modules/payments/payments.int.test.ts|23|
|src/modules/subscriptions/subscriptions.int.test.ts|20|
|src/modules/support/support.int.test.ts|8|
|src/test/background-cost.int.test.ts|1|
|src/test/release-journey.int.test.ts|1|
|src/test/rlp00-resource-baseline.int.test.ts|3|
|src/test/rlp01-admission.int.test.ts|2|
|src/test/rlp01b-policy.int.test.ts|6|
|src/test/rlp02-resource-lane.int.test.ts|2|
|src/test/rlp02b-password-admission.int.test.ts|2|
|src/test/rlp03b-read-admission.int.test.ts|3|
|src/test/safety.int.test.ts|2|
|src/test/scheduling.int.test.ts|11|
|src/test/worker-role.int.test.ts|37|

## PAY-00 · первоначальные испытания

Исходное и контрольное git status -sb до записи отчёта чистые. Node 24.22.3, доступный pnpm 11.25.0 при packageManager 12.21.0. В ops/scripts команда python -B -m unittest test_v201_cli сначала дала одну ошибку socket PermissionError из 103, повтор с разрешением сети 103 OK за 3.771 s, включая [test_v201_cli.py:31–58](https://github.com/skrskr7799-design/Vpnshop/blob/8a9a5e2b968850f71480387e580e31a974d8099b/ops/scripts/test_v201_cli.py#L31-L58). Это тесты CLI с имитацией операций.

Одноразовая БД без сети, disposable superuser, пустой том, 52 migration.sql без Prisma runner. Все применились. Получено RESOLVED 1, открытых ноль. Из 2000 вставок 1000 фактов. Index Scan PaymentTransaction_accountId_movementKey_key, одна строка, execution 0.026 ms. UPDATE ожидаемо прерван Payment ledger is append-only. Это последовательный SQL, не замер нагрузки и не прогон приложения. Повторять только в отдельной лаборатории из родительского каталога клона.

```bash
cd Vpnshop
db=$(docker run --rm -d --network none -e POSTGRES_HOST_AUTH_METHOD=trust postgres:17.12-alpine) || exit
trap 'docker stop "$db" >/dev/null' EXIT
sleep 3
{ for f in apps/api/prisma/migrations/*/migration.sql; do cat "$f"; echo; done
cat <<'SQL'
select version();
insert into "MerchantAccount" values ('a','PLATEGA','MOCK','m');
insert into "PaymentCase"(id,"accountId","objectKey",kind,reason,status,details,"updatedAt") values ('c','a','attempt:p','MANUAL_RECONCILIATION','OPERATOR_REQUEST','RESOLVED','{}',now());
insert into "PaymentCase"(id,"accountId","objectKey",kind,reason,details,"updatedAt") values ('d','a','attempt:p','MANUAL_RECONCILIATION','OPERATOR_REQUEST','{}',now()) on conflict do nothing;
select status,count(*) from "PaymentCase" group by status;
insert into "PaymentTransaction"(id,"accountId","movementKey",kind,"amountMinor",currency,evidence,"externalPaymentId") select i::text,'a','k'||(i%1000),'CAPTURE',100,'RUB','LOOKUP','x' from generate_series(1,2000) i on conflict do nothing;
select count(*) from "PaymentTransaction";
analyze "PaymentTransaction";
explain analyze select id from "PaymentTransaction" where "accountId"='a' and "movementKey"='k5';
update "PaymentTransaction" set currency='USD';
SQL
} | docker exec -i "$db" psql -Xq -U postgres -v ON_ERROR_STOP=1 2>&1|tail -25
```

На исходном PAY-00 до корректирующего прохода NOT RUN — Vitest, тесты Bedolaga, параллельные бизнес-команды, проверки под прикладными ролями, сборка, restore drill, ресурсные прогоны, внешние транзакции. Существующие сценарии [payments/payments.int.test.ts:122–318](https://github.com/skrskr7799-design/Vpnshop/blob/8a9a5e2b968850f71480387e580e31a974d8099b/apps/api/src/modules/payments/payments.int.test.ts#L122-L318) покрывают по тексту параллельный запрос, ownership, timeout, ACK, конфликт, lookup, несовпадения, два capture. См. также apps/api/src/modules/admin/admin.commands.int.test.ts и apps/api/src/test/release-journey.int.test.ts. Производственные записи и секреты не исследовались.

## Дополнительный эксперимент

Две параллельные psql транзакции с одним (merchant,r) и разными PK, задержка до commit. Дважды count = 1. Первый раз вызов drill-replay.sql прямо после fixture завершился exit 3 Restore session, unknown payment or fencing invariant failed. Пропущена обязательная подготовка. Чистый повтор ниже с prepare-restored.sql дал exit 0, пять INSERT 0 0, DO и COMMIT. Проверена SQL часть на fixture без фактического backup/PITR.

```bash
cd Vpnshop
db=$(docker run --rm -d --network none -e POSTGRES_HOST_AUTH_METHOD=trust postgres:17.12-alpine) || exit
trap 'docker stop "$db" >/dev/null' EXIT
sleep 3
{ for f in apps/api/prisma/migrations/*/migration.sql; do cat "$f"; echo; done
cat ops/backup/drill-fixture.sql
} | docker exec -i "$db" psql -Xq -U postgres -v ON_ERROR_STOP=1 || exit
for i in 1 2; do
docker exec -i "$db" psql -Xq -U postgres -v ON_ERROR_STOP=1 <<SQL &
begin;
insert into "PaymentTransaction"(id,"accountId","movementKey",kind,"amountMinor",currency,evidence,"externalPaymentId") values ('race$i','merchant','r','CAPTURE',1,'RUB','LOOKUP','r') on conflict do nothing;
select pg_sleep(0.5);
commit;
SQL
done
wait
docker exec "$db" psql -U postgres -c 'select count(*) from "PaymentTransaction" where "movementKey"=$$r$$'
docker exec -i -e MZT_ISOLATED_RESTORE=writers-stopped-isolated-target "$db" psql -U postgres <ops/backup/prepare-restored.sql && docker exec -i "$db" psql -U postgres <ops/backup/drill-replay.sql
```

## PAY-00C · отдельные пробы на исходном коде

26.12.2026 UTC. Базовый клон и временный контур испытаний разделены. В отдельном каталоге с теми же исходниками и зависимостями использованы setup и grants из [run.sh](../../../apps/api/scripts/integration/run.sh) 1–78 и 554–612 с чистым prisma migrate deploy между ними. Проверки disposable marker и роли сохранены. Вспомогательные Vitest-файлы существовали только вне репозитория. Первый старт дополнительного контура не собрал тесты из-за не скопированного корневого tsconfig.base.json. После добавления исходного файла прошли 6 из 6, после расширения **8 из 8**, 2 файла, 0 failed, 0 skipped. Это два запуска с пересечением, не 14 разных тестов. Они не входят в baseline.

### Повторение двухкасовой гонки

В disposable копии использовать imports, setup и helpers строк 1–87 [payments.int.test.ts](../../../apps/api/src/modules/payments/payments.int.test.ts). Из-за запрета второго активного счёта в createAttempt вторая попытка подготавливается fixture-вставкой. Это симуляция двух уже существующих внешних обязательств. Установленный allocationCheckAt выбирает штатную ветку локального повтора, которая иначе без commercialCreation или привязанного профиля не всегда вызывается. Никакие ограничения production не снимались.

1. checkout → newAttempt A. Через merchantAccount(mockProvider(SECRET, "merchant-b").adapter) создать B. У A выставить allocationCheckAt в текущее время. Создать Payment B с теми же orderId, provider, externalId, amount, currency, channel и expiresAt, уникальными requestKeyHash и merchantReference, статус AWAITING_CUSTOMER, allocationCheckAt сейчас. Совпадение внешнего ID намеренное.
2. Через Promise.all вызвать acceptWebhook(A,"same",capture(p,{key:"shared"})) и аналог для B и q. Это граница после аутентификации. Оба account настоящие строки PostgreSQL типа MOCK. Вызовы внешнего merchant не производились.
3. В третьей транзакции SELECT id FROM mzt_lock_order(orderId). До её commit запустить, но не ожидать Promise.all([processInbox(A),processInbox(B)]). На каждом шаге проверять pg_stat_activity в той же БД под тем же пользователем, исключая собственный pid, с wait_event_type='Lock' и query LIKE '%mzt_lock_order%'. Между проверками pg_stat_clear_snapshot() и 10 ms, до 100 проверок. Если нет двух ожидающих, считать опыт недействительным. После наблюдения двух ожидающих сделать commit и дождаться обоих processors.
4. В каждом из трёх повторов результат [1,1], два WebhookEvent с processedAt и attempts=1, два CAPTURE, одна OrderAllocation, один PeriodGrant, единственный наблюдаемый тип дела CAPTURE_NOT_ALLOCATED. Повтор в обратном порядке [0,0]. Ошибок deadlock и повторных claim в данных прогонах не было. Наличие дела проверялось по kind, полная проверка привязки к проигравшей операции нужна на PAY-02.

### Остальные пять проверок

* Два разрешённых approver. Использовать строки 1–27 [admin.commands.int.test.ts](../../../apps/api/src/modules/admin/admin.commands.int.test.ts), paidOrder и третьего зарегистрированного ADMIN. OWNER создаёт запрос 6000 из 10000. Другой OWNER и ADMIN одновременно через as().command отправляют refund.approve с тем же UUID ключа. Получены 200 и 409 ALREADY_DECIDED. approvedBy совпал с победителем. Replay победителя вернул тот же commandId, число AdminCommand этой операции осталось 1. Отдельная попытка update approvedBy на другого допустимого оператора и approvedAt отклонена, исходная строка совпала целиком. Helper создаёт тестовый proof, здесь не проверялся реальный TOTP. В отличие от двухкасового опыта перекрытие на SQL lock не измерялось.
* Эпизоды. На paidOrder выполнить order.reconcile с attemptId, затем payment.case_review RESOLVED другим оператором с текущей версией. Старый ключ вернул прежний commandId. Для наблюдаемости сбросить только fixture nextCheckAt, выполнить тот же запрос с новым ключом. Получены 200 и другой commandId, nextCheckAt заполнен. Единственное дело осталось побитно эквивалентно закрытому по данным Prisma, включая history. PASS означает воспроизведение дефекта F16.
* Дополнение. Для одного движения обработать два разных eventKey через acceptWebhook и processInbox, сначала providerTime null, потом тот же факт с временем. Наблюдались MOVEMENT_CONFLICT, один неизменённый факт с null, REVIEW при allocateCapture и ноль grant.
* Смена кассы. POST с ключом через A, прямой createAttempt через B с тем же ключом дал IDEMPOTENCY_CONFLICT. Повтор A с restriction PAYMENTS_DISABLED вернул прежний id. Один вызов создания у A, ноль у B. Смена метода дала HTTP 409, чужой owner 404.
* Отсутствие адаптера. После успешного создания пересобрать Fastify без fixture, повторить исходный HTTP POST. Получен 503. GET владельца вернул 200 и WAIT. Счётчик create остался равен 1.

### Проверка границы логического восстановления

PostgreSQL 17.12, один одноразовый контейнер без сети, три логические БД. Таблица fact(id text primary key) в shop. До вставки снять pg_dump -Fc shop, затем добавить capture-1 в shop и независимую external_state с такой же таблицей. В пустую restored выполнить pg_restore -e из прежнего дампа. Измерено shop=1, restored=0, external_state=1. Дважды передать ID через COPY во временную staging и INSERT INTO fact SELECT * FROM staging ON CONFLICT DO NOTHING в restored. Получено INSERT 0 1, затем INSERT 0 0, итоговое число 1. Проверена независимость логического дампа и идемпотентность SQL, не готовый симулятор, не физический PITR и не реализация restore gate.
