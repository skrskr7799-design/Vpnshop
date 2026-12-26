SAVEPOINT queue_acl;
INSERT INTO mzt_finance.scope(account,epoch,revision,horizon) VALUES('probe',gen_random_uuid(),1,interval '1 day');
SET LOCAL ROLE mzt_billing;
SELECT mzt_finance.schedule('probe','lookup','probe',now());
SELECT mzt_finance.schedule('probe','lookup','probe',now());
DO $$ BEGIN
 IF NOT EXISTS(SELECT FROM mzt_finance.task WHERE account='probe' AND generation=1) THEN RAISE EXCEPTION 'schedule failed'; END IF;
 BEGIN
   UPDATE mzt_finance.scope SET dispatch=true WHERE account='probe';
   RAISE EXCEPTION 'dispatch grant leaked';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
   DELETE FROM public."PaymentTransaction" WHERE false;
   RAISE EXCEPTION 'money grant leaked';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT mzt_finance.schedule('probe','lookup','probe',NULL);
ROLLBACK TO queue_acl;
DO $$
BEGIN
  IF has_schema_privilege('mzt_admin','mzt_finance','USAGE')
    OR has_schema_privilege('mzt_public','mzt_finance','USAGE')
    OR has_schema_privilege('mzt_worker','mzt_finance','USAGE')
    OR has_column_privilege('mzt_billing','mzt_finance.scope','dispatch','UPDATE')
    OR has_table_privilege('mzt_billing','mzt_finance.page','UPDATE,DELETE')
    OR NOT has_table_privilege('mzt_backup','mzt_finance.progress','SELECT')
    THEN RAISE EXCEPTION 'Invalid billing boundary'; END IF;
END $$;
SET LOCAL ROLE mzt_admin;
DO $$ BEGIN
  IF has_column_privilege(current_user,'public."WebhookEvent"','payload','SELECT')
    OR has_table_privilege(current_user,'public."MovementProof"','INSERT')
    OR has_table_privilege(current_user,'public."MerchantRevision"','SELECT')
    OR has_table_privilege(current_user,'public."PaymentTransaction"','INSERT,UPDATE,DELETE,TRUNCATE')
    OR has_table_privilege('mzt_public','public.mzt_capture_pending','SELECT')
    OR has_table_privilege('mzt_worker','public.mzt_capture_pending','SELECT')
    OR NOT EXISTS (SELECT FROM public.mzt_capture_pending WHERE id='capture' AND "orderId"='drill-order' AND pending)
    OR EXISTS (SELECT FROM public.mzt_capture_pending WHERE id IN ('refund','unallocated'))
    THEN RAISE EXCEPTION 'Invalid financial proof boundary'; END IF;
END $$;
RESET ROLE;
UPDATE "WebhookEvent" SET "processedAt"=now() WHERE id='inbox';
SET LOCAL ROLE mzt_admin;
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM public.mzt_capture_pending WHERE id='capture' AND NOT pending)
    THEN RAISE EXCEPTION 'Stale financial evidence barrier'; END IF;
END $$;
RESET ROLE;
UPDATE "WebhookEvent" SET "processedAt"=NULL,payload='{"externalPaymentId":"other","movements":[{"originalMovementKey":"capture-key"}]}' WHERE id='inbox';
SET LOCAL ROLE mzt_admin;
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM public.mzt_capture_pending WHERE id='capture' AND pending)
    THEN RAISE EXCEPTION 'Pending batched reversal missed'; END IF;
END $$;
ROLLBACK;
