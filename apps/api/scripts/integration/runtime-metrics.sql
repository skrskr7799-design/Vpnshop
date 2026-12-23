-- Disposable restore only. Confirm role boundaries, deadlines and current revisions.
BEGIN;
SET LOCAL ROLE vpnshop_migrator;
SET LOCAL vpnshop.fulfillment_writer='revision-v1';
INSERT INTO "User"(id,"updatedAt") SELECT 'metric'||i,now() FROM generate_series(1,3)i;
INSERT INTO "Subscription"(id,"userId",revision) SELECT 'metric'||i,'metric'||i,1 FROM generate_series(1,3)i;
INSERT INTO "DesiredAssignment"(id,"subscriptionId",revision,enabled,reason,"createdAt")
  SELECT 'metric'||i,'metric'||i,1,false,'PERIOD_BOUNDARY',now() FROM generate_series(1,3)i;
INSERT INTO "FulfillmentJob"(id,"assignmentId",status,"nextAttemptAt") VALUES
  ('metric1','metric1','CONFIRMED',now()-interval '2 minutes'),
  ('metric2','metric2','RETRY_WAIT',now()+interval '1 hour'),
  ('metric3','metric3','RUNNING',now()-interval '1 minute');
INSERT INTO "NotificationOutbox"(id,payload,"dueAt","expiresAt",attempts) VALUES
  ('metric1','fixture',now()-interval '1 minute',now()+interval '1 hour',0),
  ('metric2','fixture',now()+interval '1 minute',now()+interval '1 hour',0),
  ('metric3','fixture',now()-interval '1 minute',now()+interval '1 hour',6),
  ('metric4','fixture',now()-interval '2 days',now()-interval '1 day',0);
SELECT mzt_panel_cooldown('metric',120000);
SET LOCAL ROLE mzt_monitor;
DO $$ BEGIN
  IF has_table_privilege(current_user,'"PanelBinding"','SELECT')
    OR has_table_privilege(current_user,'"PanelCooldown"','SELECT')
    OR has_table_privilege('mzt_public','mzt_runtime_metrics','SELECT')
    OR NOT EXISTS (SELECT FROM mzt_runtime_metrics WHERE jobs_ready>=2 AND jobs_running>=1 AND jobs_abandoned>=1
      AND jobs_retry>=1 AND jobs_delayed>=1 AND drift_lag_seconds>=119 AND panel_cooldown_seconds>110)
    OR NOT EXISTS (SELECT FROM mzt_mail_metrics WHERE mail_available=1 AND mail_delayed=1
      AND mail_exhausted=1 AND mail_ready_seconds BETWEEN 59 AND 90)
    OR NOT EXISTS (SELECT FROM mzt_routine_metrics)
    THEN RAISE EXCEPTION 'Invalid restored operational metrics'; END IF;
END $$;
ROLLBACK;
