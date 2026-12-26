\set ON_ERROR_STOP on
BEGIN;
REVOKE EXECUTE ON FUNCTION public.mzt_panel_cooldown(text,bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.mzt_panel_cooldown(text,bigint) TO mzt_worker,mzt_admin,mzt_public;
REVOKE EXECUTE ON FUNCTION mzt_contact_guard(),mzt_stage_contact(text,text,text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION mzt_stage_contact(text,text,text,text,text,text) TO mzt_public;
REVOKE EXECUTE ON FUNCTION mzt_rearm_contact(text,text,text,text,text,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION mzt_rearm_contact(text,text,text,text,text,integer) TO mzt_admin;
REVOKE EXECUTE ON FUNCTION mzt_identity_permissions(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION mzt_identity_permissions(text,text) TO mzt_public;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO mzt_public,mzt_admin,mzt_worker,mzt_billing,mzt_notifications,mzt_backup,mzt_monitor;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM mzt_public,mzt_admin,mzt_worker,mzt_billing,mzt_notifications,mzt_backup,mzt_monitor;
GRANT SELECT ("activationRules") ON "AdminOperationalSettings" TO mzt_public;
GRANT SELECT,INSERT,UPDATE ON "CustomerIdentityLimit" TO mzt_admin;
GRANT SELECT ("familyId") ON "VerificationToken" TO mzt_admin;
-- Logical restores omit ACLs. Reapply the PUBLIC denial before granting the intended callers.
REVOKE EXECUTE ON FUNCTION mzt_lock_offer_plan(text), mzt_lock_order(text),
  mzt_lock_notice_recipient(text), mzt_lock_panel_profile_owner(text), mzt_revoke_customer_passkeys(text) FROM PUBLIC;
GRANT SELECT (migration_name,finished_at,rolled_back_at) ON "_prisma_migrations"
  TO mzt_public,mzt_admin,mzt_worker,mzt_billing,mzt_notifications,mzt_monitor;

GRANT SELECT ON "User","Plan","PlanPrice","OfferVersion","Order","Payment","OrderAllocation","PaymentTransaction",
   "Subscription","PeriodGrant","Adjustment","ServiceHold","DesiredAssignment","FulfillmentJob","PanelBinding"
  TO mzt_public;
GRANT INSERT ON "User","Order" TO mzt_public;
GRANT SELECT (id,"subscriptionLinkAllowed","registrationEnabled","emailRegistrationEnabled",
  "googleRegistrationEnabled","telegramRegistrationEnabled") ON "AdminOperationalSettings" TO mzt_public;
GRANT SELECT (status,"purchasePauseUntil") ON "PanelInventory" TO mzt_public;
GRANT SELECT,UPDATE ("readAt") ON "CustomerNotice" TO mzt_public;
GRANT SELECT,INSERT ON "CustomerNotice" TO mzt_admin;
GRANT SELECT,INSERT,UPDATE ON "CustomerSegment","AdminAudiencePreview" TO mzt_admin;
GRANT SELECT,INSERT ON "AudienceCampaign","AudienceCampaignRecipient" TO mzt_admin;
GRANT SELECT,UPDATE ("completedAt",title,body) ON "AudienceCampaign" TO mzt_worker;
GRANT SELECT,UPDATE (status) ON "AudienceCampaignRecipient" TO mzt_worker;
GRANT SELECT ON "CustomerSegment" TO mzt_worker;
GRANT INSERT, SELECT (id) ON "CustomerNotice" TO mzt_worker;
GRANT EXECUTE ON FUNCTION mzt_lock_notice_recipient(text) TO mzt_worker;
GRANT EXECUTE ON FUNCTION mzt_lock_offer_plan(text) TO mzt_public;
GRANT EXECUTE ON FUNCTION mzt_lock_order(text) TO mzt_admin,mzt_billing;
ALTER TABLE "Order" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS mzt_order_read ON "Order";
CREATE POLICY mzt_order_read ON "Order" FOR SELECT TO mzt_public,mzt_admin,mzt_worker,mzt_billing,mzt_backup USING (true);
DROP POLICY IF EXISTS mzt_order_checkout ON "Order";
CREATE POLICY mzt_order_checkout ON "Order" FOR INSERT TO mzt_public WITH CHECK (
  status = 'PENDING' AND "paidAt" IS NULL AND "fulfilledAt" IS NULL AND "offerVersionId" IS NOT NULL
);
GRANT SELECT,INSERT ON "PanelAccessAction" TO mzt_public;
GRANT SELECT,INSERT,DELETE ON "MztName" TO mzt_public;
GRANT SELECT,UPDATE ("userId","pendingId","expiresAt") ON "MztName" TO mzt_admin;
GRANT SELECT ("userId",name) ON "MztName" TO mzt_worker;
GRANT UPDATE ("email","emailVerifiedAt","emailLoginDisabled","activationRequired","panelRotationUses","marketingNoticesOptIn","mztNameRequired","updatedAt") ON "User" TO mzt_public;
ALTER TABLE "User" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS mzt_public_user_read ON "User";
CREATE POLICY mzt_public_user_read ON "User" FOR SELECT TO mzt_public USING (true);
DROP POLICY IF EXISTS mzt_public_user_insert ON "User";
CREATE POLICY mzt_public_user_insert ON "User" FOR INSERT TO mzt_public
  WITH CHECK (role = 'USER' AND status = 'ACTIVE' AND "remnawaveUserId" IS NULL);
DROP POLICY IF EXISTS mzt_public_user_update ON "User";
CREATE POLICY mzt_public_user_update ON "User" FOR UPDATE TO mzt_public USING (role = 'USER') WITH CHECK (role = 'USER');
DROP POLICY IF EXISTS mzt_admin_user ON "User";
CREATE POLICY mzt_admin_user ON "User" TO mzt_admin USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS mzt_read_user ON "User";
CREATE POLICY mzt_read_user ON "User" FOR SELECT TO mzt_worker,mzt_billing,mzt_backup USING (true);

GRANT SELECT, INSERT, UPDATE, DELETE ON "AuthIdentity","Session","SessionFamily","OAuthFlow","IdentityProof",
  "PendingRegistration","AuthMailWindow","VerificationToken" TO mzt_public;
GRANT SELECT, INSERT, UPDATE ON "SupportCase" TO mzt_public;
GRANT SELECT, INSERT ON "SupportMessage","SupportEvent" TO mzt_public;
GRANT SELECT, INSERT, UPDATE ON "SupportReadCursor" TO mzt_public, mzt_admin;
GRANT INSERT ON "NotificationOutbox" TO mzt_admin;
GRANT SELECT (id) ON "NotificationOutbox" TO mzt_admin;
GRANT INSERT ON "NotificationOutbox" TO mzt_public;
GRANT SELECT (id) ON "NotificationOutbox" TO mzt_public;

GRANT SELECT, INSERT, DELETE ON "PendingRegistration" TO mzt_admin;
GRANT UPDATE ("passwordHash","passwordRecoveryRequired") ON "AuthIdentity" TO mzt_admin;
GRANT SELECT (id,"userId",type,"usedAt"), INSERT ON "VerificationToken" TO mzt_admin;
GRANT UPDATE ("usedAt") ON "VerificationToken" TO mzt_admin;
GRANT SELECT, INSERT, UPDATE ON "AuthMailWindow" TO mzt_admin;
GRANT INSERT ON "AuthIdentity" TO mzt_admin;
GRANT SELECT ON "AuthIdentity","Order","MerchantAccount","PaymentTransaction","OrderAllocation","PanelBinding","PanelObservation",
  "WorkerHeartbeat","DesiredAssignment","FulfillmentLease" TO mzt_admin;
GRANT SELECT,INSERT,UPDATE ON "User","StaffCredential","StaffChallenge","StaffInvite","StaffReset","AdminConfirmation","AdminSession",
  "Plan","PlanPrice","OfferVersion","Subscription","ServiceHold","SupportCase","PaymentCase","RefundIntent","AdminOperationalSettings"
  TO mzt_admin;
GRANT SELECT,INSERT,DELETE ON "AdminRecoveryCode","AdminTotp" TO mzt_admin;
GRANT UPDATE ON "AdminTotp","AdminRecoveryCode" TO mzt_admin;
GRANT SELECT, INSERT ON "CaseCause" TO mzt_admin;
GRANT SELECT, INSERT ON "RefundPolicy","RefundDecision" TO mzt_admin;
GRANT SELECT ON "DisputeEvidence" TO mzt_admin;
GRANT SELECT ON mzt_effective_movement TO mzt_admin;
GRANT SELECT ON public.mzt_capture_pending TO mzt_admin;
GRANT SELECT ON public.mzt_commerce_movement TO mzt_public;
GRANT SELECT ("movementId",version,"providerTime",conflict,"recordedAt") ON "MovementProof" TO mzt_admin;
GRANT SELECT,INSERT ON "AuditLog","AdminCommand","SupportMessage","SupportEvent","PeriodGrant" TO mzt_admin;
GRANT SELECT, INSERT, DELETE ON "StaffOperationalRead" TO mzt_admin;
GRANT SELECT ON "Adjustment" TO mzt_admin;
GRANT UPDATE ("adminEndAt") ON "PeriodGrant" TO mzt_admin;
GRANT SELECT,INSERT,UPDATE ("status","checkAt","updatedAt") ON "PanelAccessAction" TO mzt_admin;
GRANT SELECT,INSERT,UPDATE ON "FulfillmentJob","DesiredAssignment" TO mzt_admin;
GRANT SELECT, UPDATE ("nextCheckAt","updatedAt") ON "Payment" TO mzt_admin;
GRANT SELECT,UPDATE ON "SessionFamily","Session" TO mzt_admin;
GRANT SELECT,DELETE ON "IdentityProof","OAuthFlow" TO mzt_admin;

GRANT SELECT,INSERT,UPDATE ("status","finishedAt","leaseId","leaseUntil") ON "PanelInventory" TO mzt_admin;
GRANT SELECT,UPDATE ("adoptionState","adoptionActorId","adoptionCode","adoptionLeaseId","adoptionLeaseUntil","adoptionPreview","adoptionApproval","adoptionRequestedAt")
  ON "PanelInventoryFinding" TO mzt_admin;
GRANT EXECUTE ON FUNCTION mzt_lock_panel_profile_owner(text) TO mzt_worker;
GRANT UPDATE ("blockedReason") ON "PanelBinding" TO mzt_admin;
GRANT SELECT,INSERT,UPDATE ON "PanelInventory" TO mzt_worker;
GRANT SELECT,INSERT,UPDATE (code,"adoptionFailures","adoptionState","adoptionCode","adoptionLeaseId","adoptionLeaseUntil","adoptionPreview","adoptionApproval") ON "PanelInventoryFinding" TO mzt_worker;
GRANT SELECT ("userId","createdAt") ON "SessionFamily" TO mzt_worker;
GRANT SELECT,INSERT,UPDATE ("status","finishedAt") ON "OfferPublication" TO mzt_admin;
GRANT SELECT,UPDATE ("status","finishedAt","offerVersionId") ON "OfferPublication" TO mzt_worker;
GRANT SELECT,UPDATE (revision) ON "Plan" TO mzt_worker;
GRANT SELECT,INSERT,UPDATE (amount,"isActive") ON "PlanPrice" TO mzt_worker;
GRANT SELECT,INSERT,UPDATE ("withdrawnAt") ON "OfferVersion" TO mzt_worker;
GRANT SELECT ("userId","deactivatedAt") ON "StaffCredential" TO mzt_worker;
GRANT SELECT ("userId",provider,"providerId","verifiedAt") ON "AuthIdentity" TO mzt_worker;
GRANT SELECT (id,"subscriptionLinkAllowed","legacyAdoption","commercialCreation") ON "AdminOperationalSettings" TO mzt_worker;
GRANT SELECT,UPDATE ("status","checkAt","updatedAt","replacementHash") ON "PanelAccessAction" TO mzt_worker;
GRANT SELECT ON "User","Order","MerchantAccount","PaymentTransaction","OrderAllocation","PeriodGrant","ServiceHold","Adjustment" TO mzt_worker;
GRANT SELECT,UPDATE,INSERT (id,"userId","legacyUnverified") ON "Subscription" TO mzt_worker;
GRANT INSERT (id,"subscriptionId",serial,"startAt","endAt","createdAt","calendarVersion","deviceLimit","panelObservationId")
  ON "PeriodGrant" TO mzt_worker;
GRANT SELECT,INSERT ON "DesiredAssignment","PanelObservation","AuditLog" TO mzt_worker;
GRANT SELECT,INSERT,UPDATE ON "FulfillmentJob","FulfillmentLease","PanelBinding" TO mzt_worker;
GRANT SELECT,INSERT,UPDATE,DELETE ON "WorkerHeartbeat" TO mzt_worker;

GRANT SELECT (id,squads) ON "PanelObservation" TO mzt_billing;

-- Finance is closed. The local process can inspect queue state but cannot create money facts.
GRANT SELECT (status,"nextCheckAt","accountId") ON "Payment" TO mzt_billing;
GRANT SELECT ("processedAt","nextCheckAt","accountId") ON "WebhookEvent" TO mzt_billing;
GRANT SELECT,UPDATE,DELETE ON "NotificationOutbox" TO mzt_notifications;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO mzt_backup;

-- Monitor access to business data is restricted to aggregate views.
CREATE OR REPLACE VIEW mzt_operational_metrics WITH (security_barrier=true) AS
SELECT
  queue.depth AS queue_depth,
  GREATEST(0,EXTRACT(EPOCH FROM (timezone('utc',clock_timestamp())-queue.oldest)))::double precision AS oldest_ready_seconds,
  (SELECT COUNT(*) FROM "FulfillmentLease" WHERE "jobId" IS NOT NULL AND "expiresAt" <= clock_timestamp())::bigint AS expired_leases,
  COALESCE((SELECT GREATEST(0,EXTRACT(EPOCH FROM (timezone('utc',clock_timestamp())-MAX("observedAt"))))
    FROM "WorkerHeartbeat" WHERE ready HAVING MAX("observedAt") IS NOT NULL),-1)::double precision AS worker_heartbeat_age_seconds,
  (SELECT COUNT(*) FROM "Payment" WHERE "accountId" IS NOT NULL AND (status='UNKNOWN' OR
     "nextCheckAt" < timezone('utc',clock_timestamp())))::bigint AS payment_backlog,
  (SELECT COUNT(*) FROM "PaymentTransaction" t LEFT JOIN "OrderAllocation" a ON a."captureId"=t.id
     WHERE t.kind='CAPTURE' AND a.id IS NULL)::bigint AS unallocated_captures,
  (SELECT COUNT(*) FROM "PanelBinding" WHERE "blockedReason" IS NOT NULL)::bigint AS panel_drift,
  COALESCE((SELECT GREATEST(0,EXTRACT(EPOCH FROM (timezone('utc',clock_timestamp())-MAX("observedAt"))))
    FROM "PanelObservation" HAVING MAX("observedAt") IS NOT NULL),-1)::double precision AS panel_observation_age_seconds,
  (SELECT numbackends FROM pg_stat_database WHERE datname=current_database())::bigint AS postgres_connections,
  current_setting('max_connections')::bigint AS postgres_max_connections,
  COALESCE((SELECT GREATEST(0,EXTRACT(EPOCH FROM (clock_timestamp()-last_archived_time))) FROM pg_stat_archiver WHERE last_archived_time IS NOT NULL),-1)::double precision
    AS wal_archive_age_seconds,
  (SELECT failed_count FROM pg_stat_archiver)::bigint AS wal_archive_failures
FROM (
  SELECT COUNT(*) AS depth,
    MIN(j."nextAttemptAt") FILTER (WHERE j.status IN ('PENDING','RETRY_WAIT','VERIFY_PENDING')
      AND j."nextAttemptAt" <= timezone('utc',clock_timestamp())) AS oldest
  FROM "FulfillmentJob" j JOIN "DesiredAssignment" d ON d.id=j."assignmentId"
    JOIN "Subscription" s ON s.id=d."subscriptionId" AND s.revision=d.revision
  WHERE j.status IN ('PENDING','RETRY_WAIT','VERIFY_PENDING','NEEDS_REVIEW')
) queue;
GRANT SELECT ON mzt_operational_metrics TO mzt_monitor;
GRANT SELECT ON mzt_runtime_metrics,mzt_mail_metrics,mzt_routine_metrics TO mzt_monitor;


-- Browser ceremonies and keys remain isolated across the public/admin DB roles.
GRANT EXECUTE ON FUNCTION mzt_revoke_customer_passkeys(text) TO mzt_public, mzt_admin;
REVOKE EXECUTE ON FUNCTION public.mzt_customer_passkey_metadata(text,text,integer,timestamp,text),
  public.mzt_revoke_customer_passkey(text,text,text) FROM PUBLIC,mzt_public,mzt_worker,mzt_billing,mzt_notifications,mzt_backup,mzt_monitor;
GRANT EXECUTE ON FUNCTION public.mzt_customer_passkey_metadata(text,text,integer,timestamp,text),
  public.mzt_revoke_customer_passkey(text,text,text) TO mzt_admin;
-- Managed creation authority is never sourced from the worker-writable AuditLog.
REVOKE EXECUTE ON FUNCTION public.mzt_managed_create_receipt(text)
  FROM PUBLIC,mzt_public,mzt_admin,mzt_worker,mzt_billing,mzt_notifications,mzt_backup,mzt_monitor;
GRANT EXECUTE ON FUNCTION public.mzt_managed_create_receipt(text) TO mzt_worker;
GRANT EXECUTE ON FUNCTION public.mzt_paid_assignment(text,text) TO mzt_worker;
GRANT EXECUTE ON FUNCTION public.mzt_creation_block(text,text,text,text) TO mzt_public,mzt_worker;
REVOKE EXECUTE ON FUNCTION public.mzt_contact_progress(text,text,text)
  FROM PUBLIC,mzt_public,mzt_admin,mzt_worker,mzt_billing,mzt_notifications,mzt_backup,mzt_monitor;
GRANT EXECUTE ON FUNCTION public.mzt_contact_progress(text,text,text) TO mzt_public;
GRANT SELECT, INSERT, UPDATE ON "PasskeyCredential" TO mzt_public, mzt_admin;
GRANT SELECT, INSERT, DELETE ON "PasskeyChallenge" TO mzt_public, mzt_admin;
ALTER TABLE "PasskeyCredential" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PasskeyChallenge" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS mzt_customer_passkeys ON "PasskeyCredential";
DROP POLICY IF EXISTS mzt_staff_passkeys ON "PasskeyCredential";
DROP POLICY IF EXISTS mzt_customer_passkey_challenges ON "PasskeyChallenge";
DROP POLICY IF EXISTS mzt_staff_passkey_challenges ON "PasskeyChallenge";
CREATE POLICY mzt_customer_passkeys ON "PasskeyCredential" TO mzt_public
  USING (realm = 'CUSTOMER') WITH CHECK (realm = 'CUSTOMER');
CREATE POLICY mzt_staff_passkeys ON "PasskeyCredential" TO mzt_admin
  USING (realm = 'STAFF') WITH CHECK (realm = 'STAFF');
CREATE POLICY mzt_customer_passkey_challenges ON "PasskeyChallenge" TO mzt_public
  USING (realm = 'CUSTOMER') WITH CHECK (realm = 'CUSTOMER');
CREATE POLICY mzt_staff_passkey_challenges ON "PasskeyChallenge" TO mzt_admin
  USING (realm = 'STAFF') WITH CHECK (realm = 'STAFF');

DROP POLICY IF EXISTS mzt_backup_passkeys ON "PasskeyCredential";
DROP POLICY IF EXISTS mzt_backup_passkey_challenges ON "PasskeyChallenge";
CREATE POLICY mzt_backup_passkeys ON "PasskeyCredential" FOR SELECT TO mzt_backup USING (true);
CREATE POLICY mzt_backup_passkey_challenges ON "PasskeyChallenge" FOR SELECT TO mzt_backup USING (true);


-- No role can enable outgoing finance via a scope change. Production remains closed.
REVOKE ALL ON SCHEMA mzt_finance FROM PUBLIC,mzt_public,mzt_admin,mzt_worker;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA mzt_finance FROM PUBLIC;
GRANT USAGE ON SCHEMA mzt_finance TO mzt_backup,mzt_billing;
GRANT SELECT ON ALL TABLES IN SCHEMA mzt_finance TO mzt_backup,mzt_billing;
GRANT UPDATE(last_claim) ON mzt_finance.scope,mzt_finance.lane TO mzt_billing;
GRANT UPDATE,DELETE ON mzt_finance.task TO mzt_billing;
GRANT INSERT ON mzt_finance.lane,mzt_finance.task TO mzt_billing;
GRANT INSERT,DELETE ON mzt_finance.flight TO mzt_billing;
GRANT INSERT ON mzt_finance.manifest,mzt_finance.page,mzt_finance.progress TO mzt_billing;
GRANT UPDATE ON mzt_finance.progress TO mzt_billing;
GRANT EXECUTE ON FUNCTION mzt_finance.schedule(text,text,text,timestamptz) TO mzt_billing;
COMMIT;
