# Use existing table shapes, seeded owner ids and the monitor role.
source "$here/growth.sh"
seed_growth
sql <<'SQL'
INSERT INTO "PanelInventory"(id,"panelInstance","panelOrigin") VALUES ('control','synthetic','https://panel.invalid');
SQL
lo=1001
for hi in 10000 50000 100000; do
  seed "$lo" "$hi" >>"$out/seed"
  sql >>"$out/seed" <<SQL
INSERT INTO "PanelInventoryFinding"(id,"inventoryId","remoteUserId",code,"adoptionState")
 SELECT 'f'||i,'control',i,'synthetic','QUEUED' FROM generate_series($lo-1000,$hi-1000)i;
INSERT INTO "AudienceCampaign"(id,"actorId","segmentId","segmentRevision",total,marketing,title,body)
 SELECT 'c'||i,'staff','seg',1,1000,false,'fixture','test' FROM generate_series(($lo-1)/1000,$hi/1000-1)i;
INSERT INTO "AudienceCampaignRecipient"("campaignId","userId",version)
 SELECT 'c'||((i-1)/1000),'u'||i,now() FROM generate_series($lo,$hi)i;
ANALYZE;
SQL
  for rep in 1 2 3; do
    # Alternate PostgreSQL default and per-transaction JIT isolation on identical data.
    modes=(default off)
    if [[ $rep == 2 ]]; then modes=(off default); fi
    for compilation in "${modes[@]}"; do
    docker exec -i "$id" psql -U postgres -XqAt -vON_ERROR_STOP=1 -v mode="$compilation" >"$out/$hi.$rep.$compilation.plans" <<'SQL'
BEGIN;
SET LOCAL jit = :mode;
SET ROLE mzt_monitor;
EXPLAIN(ANALYZE,BUFFERS,TIMING OFF) SELECT * FROM mzt_operational_metrics;
EXPLAIN(ANALYZE,BUFFERS,TIMING OFF) SELECT queue_depth,oldest_ready_seconds,expired_leases,worker_heartbeat_age_seconds,
 panel_observation_age_seconds,postgres_connections,postgres_max_connections,wal_archive_age_seconds,wal_archive_failures,r.*,m.*
 FROM mzt_operational_metrics CROSS JOIN mzt_runtime_metrics r CROSS JOIN mzt_mail_metrics m;
EXPLAIN(ANALYZE,BUFFERS,TIMING OFF) SELECT payment_backlog,unallocated_captures,panel_drift,r.*
 FROM mzt_operational_metrics CROSS JOIN mzt_routine_metrics r;
ROLLBACK;
SQL
    done
  done
  lo=$((hi+1))
  if [[ $profile == quick ]]; then break; fi
done
