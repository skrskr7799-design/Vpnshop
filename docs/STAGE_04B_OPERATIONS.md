# 04B. Доступ Admin API к ключам клиентов

## Обновление и восстановление

1. Сохранить ограничения отката 01, 02 и 04A. Сделать проверенную резервную копию. Не допускать трафик к восстанавливаемой БД до проверки прав. Остановить несовместимые процессы записи, включая обработчики входа и административных команд.
2. Выполнить штатный migrate deploy от владельца схемы mzt_migrator. Миграция 20261214000300_customer_key_admin создаёт только две функции и закрывает PUBLIC в одной транзакции. Существующие ключи и сеансы сохраняются.
3. При восстановлении использовать штатный логический архив и восстановление в чистую БД с владельцем mzt_migrator. Параметры pg_restore включают --role=mzt_migrator --exit-on-error --single-transaction --no-owner --no-acl. Проверить перечень миграций и применить недостающие перед выдачей прав. Изоляция обязательна, поскольку архив без ACL не сохраняет запрет EXECUTE для PUBLIC.
4. От имени владельца применить ops/db/grants.sql из совместимого релиза с ON_ERROR_STOP. Проверить результат запросом ниже. В одноразовом integration окружении владельца зовут vpnshop_migrator.
5. Проверить из отдельных подключений, что mzt_admin видит только STAFF в прямых запросах к таблицам ключей и challenges, mzt_public только CUSTOMER. Обе роли должны быть NOSUPERUSER NOBYPASSRLS. Проверить WEB_ORIGIN и ADMIN_ORIGIN. Отсутствующий или пересекающийся RP не разрешает индивидуальный доступ. Административный процесс не включает клиентский вход. Массовый отзыв через прежнюю функцию охватывает все RP клиента.
6. Возобновлять трафик только после проверки ACL, RLS и совместимости всех процессов. При отклонении оставить БД изолированной.

```sql
SELECT p.oid::regprocedure, pg_get_userbyid(p.proowner) AS owner,
       p.prosecdef, p.proconfig,
       EXISTS (SELECT FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
               WHERE a.grantee=0) AS public_execute,
       ARRAY(SELECT rolname FROM pg_roles r
             WHERE rolname IN ('mzt_admin','mzt_public','mzt_worker','mzt_billing',
                               'mzt_notifications','mzt_monitor','mzt_backup')
             AND has_function_privilege(r.oid,p.oid,'EXECUTE')) AS runtime_execute
FROM pg_proc p WHERE p.pronamespace='public'::regnamespace
AND p.proname IN ('mzt_customer_passkey_metadata','mzt_revoke_customer_passkey');
```

Ожидаются ровно две строки, владелец совпадает с доверенным владельцем таблиц, prosecdef=true, search_path=pg_catalog, public_execute=false, runtime_execute={mzt_admin}. У таблиц ключей и challenges включена RLS без FORCE. Функции выполняются от владельца таблиц. Контроль роли оператора, выбор доверенного RP, проверка версии и доказательства выполняются в приложении. Аргументы SQL сами по себе не удостоверяют оператора.

## Ограниченный откат

1. Изолировать несовместимые writers и остановить автоматическое применение миграций и grants новой версии, включая повторный deploy и restore. Дождаться завершения транзакций. Не допускать смешанной записи старой и новой версии.
2. От имени владельца выполнить
```sql
BEGIN;
REVOKE EXECUTE ON FUNCTION public.mzt_customer_passkey_metadata(text,text,integer,timestamp,text),
  public.mzt_revoke_customer_passkey(text,text,text) FROM PUBLIC,mzt_admin;
COMMIT;
```
3. Повторить проверку. Обе строки должны иметь пустой runtime_execute и public_execute=false. При унаследованном доступе остановиться. Не удалять функции, записи миграций, данные и ограничения. Не восстанавливать отозванные ключи и сеансы.
4. До запуска проверить совместимость старой версии с журналом миграций и требованиями предыдущих этапов. Если runtime не поддерживает эту схему или инварианты, оставить запись изолированной до совместимого обновления. Повторно выдавать права только по процедуре обновления выше.

Лабораторный тест в apps/api/scripts/integration/run.sh проверяет SQL-часть логического восстановления, повторное применение grants и отзыв EXECUTE. Он не является проверкой восстановления зашифрованного архива конкретной установки или запуска старого приложения.
