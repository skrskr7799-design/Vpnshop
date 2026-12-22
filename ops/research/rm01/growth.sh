# Sourced inside the same disposable cluster as integrated.sh.
sql <<<"ALTER ROLE mzt_monitor LOGIN PASSWORD '$pw'"
seed_growth() {
  seed 1 1000 >"$out/seed"
  sql >>"$out/seed" <<'SQL'
INSERT INTO "DesiredAssignment"(id,"subscriptionId",revision,enabled,reason,"createdAt")
  SELECT 'past'||i,'s'||(1+i%1000),2+i/1000,false,'PERIOD_BOUNDARY',now() FROM generate_series(0,49999)i;
INSERT INTO "FulfillmentJob"(id,"assignmentId",status,"nextAttemptAt")
  SELECT 'past'||i,'past'||i,(CASE WHEN i>=49000 THEN 'CONFIRMED' ELSE 'SUPERSEDED' END)::"JobStatus",now()+interval '1 day' FROM generate_series(0,49999)i;
UPDATE "Subscription" SET revision=51 WHERE id LIKE 's%';
INSERT INTO "PanelObservation"(id,"assignmentId","panelInstance",revision,"remoteUserId",status,"expiresAt","deviceLimit",squads,"observedAt","receivedAt",owner,generation,comparison)
  SELECT md5(i::text),'d'||(1+i%1000),'historical',1,i%1000,'ACTIVE',now(),3,ARRAY['00000000-0000-0000-0000-000000000001'],
    now()-i*interval '1 minute',now()-i*interval '1 minute','synthetic',i,'MATCHED' FROM generate_series(1,250000)i;
SELECT mzt_panel_cooldown('lab-secondary',3600000);
ANALYZE;
SQL
}
labdb() { docker exec -i "$id" psql -U postgres -d "$1" -XqAt -vON_ERROR_STOP=1; }
monitor_run() {
  for _ in {1..180}; do [[ ! -f $prefix.go ]] || break; sleep 0.25; done
  test -f "$prefix.go"
  if [[ $variant == backup ]]; then
    (
      date +%s%3N
      docker exec "$id" sh -c 'busybox time -v pg_dump -U postgres --role=mzt_backup --exclude-table=public.rm01_disposable --enable-row-security --no-owner --no-acl -Fc "$1" -f /tmp/rm.dump && wc -c /tmp/rm.dump' sh "$name"
      date +%s%3N
    ) >"$prefix.backup" 2>&1 &
    dump_pid=$!
  fi
  if [[ $variant != empty && $variant != off ]]; then
    (cd "$out/$tag" && "${lab[@]}" DATABASE_URL="postgresql://mzt_monitor:$pw@127.0.0.1:$port/$name" SERIAL="$([[ ${BURST:-0} == 1 && $tag == reviewed ]] && echo 1 || echo 0)" VARIANT="$variant" PREFIX="$prefix" \
      node --require tsx/cjs <"$here/scrape.cjs" >"$prefix.scrapes")
  fi
  if [[ $variant == backup ]]; then wait "$dump_pid"; fi
}
inspect_run() {
  labdb "$name" >"$prefix.stats" <<'SQL'
SELECT relname,age(relfrozenxid) FROM pg_class WHERE relname IN ('PanelObservation','FulfillmentJob');
SELECT relname,pg_table_size(relid),pg_indexes_size(relid),n_live_tup,n_dead_tup,n_tup_ins,n_tup_upd,n_tup_hot_upd,n_tup_del,autovacuum_count,autoanalyze_count
  FROM pg_stat_user_tables WHERE schemaname='public' ORDER BY 1;
SELECT format('SELECT %L,avg(pg_column_size(r))::int FROM (SELECT * FROM %I LIMIT 256) r',relname,relname)
  FROM pg_stat_user_tables WHERE schemaname='public' ORDER BY relname \gexec
SELECT pg_database_size(current_database()),temp_bytes,deadlocks,blks_read,blks_hit,age(datfrozenxid)
  FROM pg_stat_database JOIN pg_database USING(datname) WHERE datname=current_database();
SELECT * FROM pg_stat_checkpointer;
SQL
  if [[ ${REVIEW_STRESS:-0} == 1 ]]; then
    # Attribute top-level WAL to the first DML target. Includes indexes and triggers.
    # Only catalog names and counters leave PostgreSQL.
    labdb "$name" >"$prefix.calls" <<'SQL'
WITH writes AS (
  SELECT (regexp_match(query, '(INSERT INTO|UPDATE|DELETE FROM) ("public"[.])?"([A-Za-z]+)"','i'))[3] AS target,
    calls,wal_bytes,wal_fpi,shared_blks_hit,shared_blks_read
  FROM pg_stat_statements WHERE dbid=(SELECT oid FROM pg_database WHERE datname=current_database()) AND toplevel
)
SELECT relname,sum(calls),sum(wal_bytes),sum(wal_fpi),sum(shared_blks_hit),sum(shared_blks_read)
FROM writes JOIN pg_stat_user_tables ON relname=target WHERE schemaname='public'
GROUP BY relname ORDER BY 3 DESC;
SQL
    grep -q '^FulfillmentJob|' "$prefix.calls"
  fi
  if [[ $variant != backup ]]; then return; fi
  grep -q "Exit status: 0" "$prefix.backup"
  docker exec "$id" createdb -U postgres -T template0 restored
  { date +%s%3N; docker exec "$id" busybox time -v pg_restore -U postgres --exit-on-error --no-owner --no-acl -d restored /tmp/rm.dump; date +%s%3N; } >"$prefix.restore" 2>&1
  labdb restored <"$root/ops/db/grants.sql"
  labdb restored <"$root/ops/backup/control-totals.sql" >"$prefix.totals"
  labdb restored >"$prefix.verified" <<'SQL'
DO $$ BEGIN
  IF (SELECT count(*) FROM "OrderAllocation")<>1 OR NOT EXISTS (
    SELECT FROM "PeriodGrant" g JOIN "OrderAllocation" a ON a.id=g."allocationId" JOIN "PaymentTransaction" t ON t.id=a."captureId" JOIN "Payment" p ON p.id=t."paymentId"
    WHERE t.kind='CAPTURE' AND p."orderId"=a."orderId")
    OR NOT EXISTS (SELECT FROM "PanelBinding" WHERE "remoteUserId" IS NOT NULL AND marker IS NOT NULL AND "contactTransition"->>'status'='REVIEW')
    OR NOT EXISTS (SELECT FROM "PanelCooldown" WHERE until>now())
    OR NOT EXISTS (SELECT FROM "PanelObservation" HAVING count(*)>=250000)
    OR NOT EXISTS (SELECT FROM "FulfillmentJob" WHERE status IN ('RUNNING','PENDING','CONFIRMED'))
    OR NOT EXISTS (SELECT FROM "_prisma_migrations" WHERE migration_name='20261225000100_runtime_metrics' AND finished_at IS NOT NULL)
    OR has_table_privilege('mzt_monitor','"PanelBinding"','SELECT') OR has_table_privilege('mzt_worker','"PanelCooldown"','UPDATE')
    THEN RAISE EXCEPTION 'restore check failed'; END IF;
END $$;
SET ROLE mzt_monitor;
SELECT * FROM mzt_runtime_metrics,mzt_mail_metrics,mzt_routine_metrics,mzt_operational_metrics;
SQL
  docker exec "$id" dropdb -U postgres restored
}
