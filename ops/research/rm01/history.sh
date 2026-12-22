# Paired cardinality controls only. No assertions about active customer capacity.
jobs=0
observations=0
for pair in 0:0 100:1000 1000:250000 10000:250000 50000:1000000 100000:5000000; do
  n=${pair%:*}
  target=${pair#*:}
  if (( n > jobs )); then seed "$((jobs+1))" "$n" >>"$out/load"; fi
  jobs=$n
  while (( observations < target )); do
    upper=$((observations+100000))
    if (( upper > target )); then upper=$target; fi
    sql <<SQL
INSERT INTO "PanelObservation"(id,"assignmentId","panelInstance",revision,"remoteUserId",status,"expiresAt","deviceLimit",squads,"observedAt",owner,generation,comparison)
SELECT md5(i::text),'d'||(1+(i-1)%$n),'lab',1,1+(i-1)%$n,'ACTIVE',now(),3,ARRAY['00000000-0000-0000-0000-000000000001'],
 now()-i*interval '1 second','synthetic',i,'MATCHED' FROM generate_series($((observations+1)),$upper)i;
SQL
    observations=$upper
    docker exec "$id" df -Pk /var/lib/postgresql/data | awk 'NR==2 && $4<350000{exit 1}'
  done
  sql <<< 'ANALYZE'
  for rep in 1 2 3; do
    sql >"$out/$n.$rep.history" <<SQL
SELECT pg_database_size(current_database());
SELECT 1/((count(*)=$target)::int) FROM "PanelObservation";
BEGIN;
SET LOCAL jit=off;
SET ROLE mzt_monitor;
SELECT 1/((jobs_delayed=$n AND jobs_ready=0)::int) FROM mzt_runtime_metrics;
SELECT 1/((mail_delayed=$n AND mail_available=0)::int) FROM mzt_mail_metrics;
EXPLAIN(ANALYZE,BUFFERS,TIMING OFF) SELECT * FROM mzt_operational_metrics;
EXPLAIN(ANALYZE,BUFFERS,TIMING OFF) SELECT * FROM mzt_runtime_metrics CROSS JOIN mzt_mail_metrics;
ROLLBACK;
SQL
  done
  echo "$(date -u +%FT%TZ) $pair"
  if [[ $profile == quick && $n == 1000 ]]; then break; fi
done
