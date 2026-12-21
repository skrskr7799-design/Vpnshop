# Only sourced inside run.sh's disposable PostgreSQL cluster.
profile_scrapes() {
  local label=$1
  for repeat in 1 2 3; do
    sql >"$out/$label.$repeat.plans" <<'SQL'
SET ROLE mzt_monitor;
EXPLAIN (ANALYZE,BUFFERS,WAL,TIMING OFF) SELECT * FROM mzt_operational_metrics;
EXPLAIN (ANALYZE,BUFFERS,WAL,TIMING OFF) SELECT queue_depth, oldest_ready_seconds, expired_leases,
  worker_heartbeat_age_seconds, panel_observation_age_seconds, postgres_connections, postgres_max_connections,
  wal_archive_age_seconds, wal_archive_failures, r.*, m.*
  FROM mzt_operational_metrics CROSS JOIN mzt_runtime_metrics r CROSS JOIN mzt_mail_metrics m;
EXPLAIN (ANALYZE,BUFFERS,WAL,TIMING OFF) SELECT payment_backlog,unallocated_captures,panel_drift,r.*
  FROM mzt_operational_metrics CROSS JOIN mzt_routine_metrics r;
EXPLAIN (ANALYZE,BUFFERS,WAL,TIMING OFF) SELECT pg_table_size(relid),pg_indexes_size(relid),n_dead_tup,last_autovacuum
  FROM pg_stat_user_tables WHERE schemaname='public';
SQL
  done
}
profile_scrapes empty
seed 1 1000 >"$out/load"
if [[ $profile == full ]]; then seed 1001 10000 >>"$out/load"; fi
profile_scrapes loaded
sql >"$out/models" <<'SQL'
CREATE EXTENSION pgstattuple;
-- Compare the existing immutable shape with one checkpoint/24 probes and freshness-only updates.
CREATE TABLE full_history (LIKE "PanelObservation" INCLUDING ALL);
CREATE TABLE checkpoints (LIKE "PanelObservation" INCLUDING ALL);
CREATE TABLE fresh (id int primary key, observed timestamp);
INSERT INTO fresh SELECT i,now() FROM generate_series(1,1000)i;
CHECKPOINT;
EXPLAIN(ANALYZE,BUFFERS,WAL,TIMING OFF)
INSERT INTO full_history(id,"assignmentId","panelInstance",revision,"remoteUserId",status,"expiresAt","deviceLimit",squads,"observedAt","receivedAt",owner,generation,comparison)
SELECT gen_random_uuid(),'d'||(1+i%1000),'lab',1,i%1000,'ACTIVE',now(),3,ARRAY['00000000-0000-0000-0000-000000000001'],
 now()-i*interval '1 minute',now()-i*interval '1 minute','synthetic',i,'MATCHED' FROM generate_series(1,240000)i;
EXPLAIN(ANALYZE,BUFFERS,WAL,TIMING OFF)
INSERT INTO checkpoints SELECT * FROM full_history WHERE (generation-1)/1000%24=0;
SELECT pg_total_relation_size('full_history'),pg_total_relation_size('checkpoints'),pg_total_relation_size('fresh');
SELECT 'EXPLAIN(ANALYZE,WAL,BUFFERS,TIMING OFF) UPDATE fresh SET observed=clock_timestamp()' FROM generate_series(1,24) \gexec
SELECT pg_stat_force_next_flush();
SELECT relname,n_tup_upd,n_tup_hot_upd,n_dead_tup,pg_total_relation_size(relid) FROM pg_stat_user_tables WHERE relname='fresh';
SELECT * FROM pgstattuple('fresh');
SELECT * FROM pg_stat_checkpointer;
SELECT wal_bytes,wal_fpi FROM pg_stat_wal;
SELECT datname,temp_bytes,age(datfrozenxid),blk_read_time,blk_write_time FROM pg_database JOIN pg_stat_database USING(datname) WHERE datname=current_database();
SQL
