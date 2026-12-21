# Sourced only by run.sh inside its newly allocated database.
seed 1 1 >"$out/seed.log"
sed -n '/^CREATE OR REPLACE VIEW mzt_operational_metrics/,/^) queue;/p' "$root/ops/db/grants.sql" | sql
sizes=(250000)
if [[ $profile == full ]]; then sizes+=(1000000 5000000); fi
if [[ $mode == ten ]]; then sizes+=(10000000); fi
lo=1
for hi in "${sizes[@]}"; do
  sql >"$out/$hi.observations" <<SQL
EXPLAIN(ANALYZE,BUFFERS,WAL,TIMING OFF)
INSERT INTO "PanelObservation"(id,"assignmentId","panelInstance",revision,"remoteUserId",status,"expiresAt","deviceLimit",squads,"observedAt",owner,generation,comparison)
SELECT md5(i::text),'d1','synthetic',1,10,'DISABLED',now(),3,ARRAY['00000000-0000-0000-0000-000000000001'],
  now()-i*interval '1 minute','synthetic',i,'MATCHED' FROM generate_series($lo,$hi)i;
ANALYZE "PanelObservation";
SELECT pg_total_relation_size('"PanelObservation"');
SELECT indexrelname,pg_relation_size(indexrelid) FROM pg_stat_user_indexes WHERE relname='PanelObservation';
SQL
  for i in {1..4}; do
    echo 'EXPLAIN(ANALYZE,BUFFERS,WAL,TIMING OFF) SELECT * FROM mzt_operational_metrics' | sql >>"$out/$hi.observations"
  done
  sql >>"$out/$hi.observations" <<'SQL'
BEGIN;
EXPLAIN(ANALYZE,BUFFERS,WAL,TIMING OFF)
INSERT INTO "PanelObservation"(id,"assignmentId","panelInstance",revision,"remoteUserId",status,"expiresAt","deviceLimit",squads,"observedAt",owner,generation,comparison)
SELECT md5('x'||i),'d1','synthetic',1,10,'DISABLED',now(),3,ARRAY['00000000-0000-0000-0000-000000000001'],
  now()+i*interval '1 second','synthetic',i,'MATCHED' FROM generate_series(1,5000)i;
ROLLBACK;
SQL
  lo=$((hi+1))
done
