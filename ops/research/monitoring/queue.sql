-- Pre-seed Single smoke database only. No handlers running, no persistent changes.
BEGIN;
SET LOCAL vpnshop.fulfillment_writer='revision-v1';
INSERT INTO "User"(id,"updatedAt") VALUES ('rte-queue',now());
INSERT INTO "Subscription"(id,"userId",revision) VALUES ('rte-queue','rte-queue',5);
INSERT INTO "DesiredAssignment"(id,"subscriptionId",revision,enabled,reason,"createdAt")
  SELECT 'rte-case-'||i,'rte-queue',i,false,'PERIOD_BOUNDARY',now() FROM generate_series(1,5) i;
INSERT INTO "FulfillmentJob"(id,"assignmentId",status,"nextAttemptAt")
  VALUES ('old','rte-case-1','PENDING',now()-interval '2 hours');
SET LOCAL ROLE mzt_monitor;
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM mzt_operational_metrics WHERE queue_depth=0 AND oldest_ready_seconds=0)
    THEN RAISE EXCEPTION 'obsolete work counted'; END IF;
END $$;
RESET ROLE;
INSERT INTO "FulfillmentJob"(id,"assignmentId",status,"nextAttemptAt")
  VALUES ('current','rte-case-5','NEEDS_REVIEW',now()-interval '1 hour');
SET LOCAL ROLE mzt_monitor;
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM mzt_operational_metrics WHERE queue_depth=1 AND oldest_ready_seconds=0)
    THEN RAISE EXCEPTION 'manual work age'; END IF;
END $$;
RESET ROLE;
UPDATE "FulfillmentJob" SET status='RETRY_WAIT',"nextAttemptAt"=now()+interval '1 hour' WHERE id='current';
SET LOCAL ROLE mzt_monitor;
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM mzt_operational_metrics WHERE queue_depth=1 AND oldest_ready_seconds=0)
    THEN RAISE EXCEPTION 'future retry age'; END IF;
END $$;
RESET ROLE;
UPDATE "FulfillmentJob" SET status='VERIFY_PENDING',"nextAttemptAt"=now()-interval '3 minutes' WHERE id='current';
SET LOCAL ROLE mzt_monitor;
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM mzt_operational_metrics WHERE queue_depth=1 AND oldest_ready_seconds BETWEEN 179 AND 300)
    THEN RAISE EXCEPTION 'eligible job age'; END IF;
END $$;
ROLLBACK;
