SET LOCAL ROLE mzt_admin;
DO $$
BEGIN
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
