-- Disposable Single smoke only. Hold off concurrent heartbeats during the fixture.
BEGIN;
SET LOCAL lock_timeout='5s';
LOCK TABLE "WorkerHeartbeat" IN SHARE ROW EXCLUSIVE MODE;
UPDATE "WorkerHeartbeat" SET ready=false;
INSERT INTO "User"(id,"updatedAt") VALUES ('age-test',now());
INSERT INTO "Subscription"(id,"userId",revision) VALUES ('age-test','age-test',1);
INSERT INTO "DesiredAssignment"(id,"subscriptionId",revision,enabled,reason,"createdAt")
  VALUES ('age-test','age-test',1,false,'PERIOD_BOUNDARY',now());
SET LOCAL ROLE mzt_monitor;
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM mzt_operational_metrics WHERE worker_heartbeat_age_seconds=-1
     AND panel_observation_age_seconds=-1 AND queue_depth=0 AND oldest_ready_seconds=0
     AND CASE WHEN (SELECT last_archived_time FROM pg_stat_archiver) IS NULL
       THEN wal_archive_age_seconds=-1 ELSE wal_archive_age_seconds>=0 END)
    THEN RAISE EXCEPTION 'missing observations or stopped worker'; END IF;
END $$;
RESET ROLE;
SAVEPOINT observation;
INSERT INTO "WorkerHeartbeat"(id,"observedAt",ready) VALUES ('age-test',now(),true);
INSERT INTO "PanelObservation"(id,"assignmentId","panelInstance",revision,"observedAt",owner,generation,comparison)
  VALUES ('age-test','age-test','fixture',1,now(),'fixture',1,'MATCHED');
SET LOCAL ROLE mzt_monitor;
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM mzt_operational_metrics WHERE worker_heartbeat_age_seconds BETWEEN 0 AND 10
    AND panel_observation_age_seconds BETWEEN 0 AND 10)
    THEN RAISE EXCEPTION 'fresh observations'; END IF;
END $$;
RESET ROLE;
ROLLBACK TO observation;
INSERT INTO "WorkerHeartbeat"(id,"observedAt",ready) VALUES ('age-test',now()-interval '1 hour',true);
INSERT INTO "PanelObservation"(id,"assignmentId","panelInstance",revision,"observedAt",owner,generation,comparison)
  VALUES ('age-test','age-test','fixture',1,now()-interval '1 hour','fixture',1,'MATCHED');
SET LOCAL ROLE mzt_monitor;
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM mzt_operational_metrics WHERE worker_heartbeat_age_seconds BETWEEN 3599 AND 3610
    AND panel_observation_age_seconds BETWEEN 3599 AND 3610)
    THEN RAISE EXCEPTION 'stale observations'; END IF;
END $$;
RESET ROLE;
ROLLBACK TO observation;
INSERT INTO "WorkerHeartbeat"(id,"observedAt",ready) VALUES ('age-test',now()+interval '1 hour',true);
INSERT INTO "PanelObservation"(id,"assignmentId","panelInstance",revision,"observedAt",owner,generation,comparison)
  VALUES ('age-test','age-test','fixture',1,now()+interval '1 hour','fixture',1,'MATCHED');
SET LOCAL ROLE mzt_monitor;
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM mzt_operational_metrics WHERE worker_heartbeat_age_seconds=0
    AND panel_observation_age_seconds=0) THEN RAISE EXCEPTION 'future observations'; END IF;
END $$;
ROLLBACK;
