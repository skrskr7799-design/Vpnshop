BEGIN;
ALTER TABLE "AdminOperationalSettings" ADD COLUMN "commercialCreation" jsonb;
ALTER TABLE "Payment" ADD COLUMN "allocationCheckAt" timestamp(3);
CREATE INDEX "Payment_accountId_allocationCheckAt_idx" ON "Payment" ("accountId","allocationCheckAt");
ALTER TABLE "PanelBinding" ADD COLUMN "commercialReservation" jsonb,
  ADD CONSTRAINT commercial_creation_reserved CHECK ("commercialReservation" IS NULL OR
    ("createDispatched" AND "legacyCreatedAt" IS NULL AND jsonb_typeof("commercialReservation")='object'));
CREATE FUNCTION public.mzt_keep_commercial_reservation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."createDispatched" AND OLD."commercialReservation" IS DISTINCT FROM NEW."commercialReservation"
  THEN RAISE EXCEPTION 'Commercial reservation is immutable'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER keep_commercial_reservation BEFORE UPDATE OF "commercialReservation" ON "PanelBinding"
  FOR EACH ROW EXECUTE FUNCTION public.mzt_keep_commercial_reservation();

-- The worker needs a verdict, never Payment credentials, inbox payloads or case details.
CREATE FUNCTION public.mzt_paid_assignment(assignment text, customer text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT EXISTS (
  SELECT FROM public."DesiredAssignment" d
  JOIN public."Subscription" s ON s.id=d."subscriptionId" AND s.revision=d.revision
  JOIN public."PeriodGrant" g ON g.id=d."grantId" AND g."subscriptionId"=s.id
  JOIN public."OrderAllocation" a ON a.id=g."allocationId" AND a."orderId"=g."orderId"
  JOIN public."Order" o ON o.id=a."orderId" AND o."userId"=s."userId"
  JOIN public."PaymentTransaction" t ON t.id=a."captureId"
  JOIN public."Payment" p ON p.id=t."paymentId" AND p."orderId"=o.id AND p."accountId"=t."accountId"
  JOIN public."MerchantAccount" m ON m.id=p."accountId" AND m.provider=p.provider
  WHERE d.id=assignment AND s."userId"=customer AND d.enabled AND o."offerVersionId" IS NOT NULL
    AND o.status IN ('PENDING','PAID','FULFILLED') AND p.status='SUCCEEDED' AND t.kind='CAPTURE'
    AND p."externalId"=t."externalPaymentId" AND p."merchantReference"=t."merchantReference"
    AND t."providerTime">=o."createdAt" AND t."providerTime"<o."expiresAt" AND t."providerTime"<=a."createdAt"
    AND t.currency=o.currency::text AND p.currency=o.currency AND t."amountMinor"=o.amount AND p.amount=o.amount
    AND g."deviceLimit"=o."deviceLimit" AND g."adminCommandId" IS NULL AND g."initialAuthority" IS NULL
    AND NOT EXISTS (SELECT FROM public."Adjustment" adj WHERE adj."grantId"=g.id)
    AND NOT EXISTS (SELECT FROM public."PaymentTransaction" r WHERE r."accountId"=m.id
      AND r.kind IN ('REFUND','CHARGEBACK_DEBIT','CHARGEBACK_REVERSAL') AND
      (r."originalMovementKey"=t."movementKey" OR r."externalPaymentId"=t."externalPaymentId" OR r."merchantReference"=t."merchantReference"))
    AND NOT EXISTS (SELECT FROM public."WebhookEvent" e WHERE e."accountId"=m.id AND e."processedAt" IS NULL
      AND (e.payload->>'externalPaymentId' IS NULL OR e.payload->>'externalPaymentId'=p."externalId"
        OR e.payload->>'merchantReference'=p."merchantReference" OR e.payload#>>'{movement,originalMovementKey}'=t."movementKey"
        OR EXISTS (SELECT FROM public."Payment" other WHERE other."orderId"=o.id AND other."accountId"=m.id
          AND (other."externalId"=e.payload->>'externalPaymentId' OR other."merchantReference"=e.payload->>'merchantReference'))))
    AND NOT EXISTS (SELECT FROM public."PaymentCase" c WHERE c."accountId"=m.id AND c.status<>'RESOLVED'
      AND c.kind<>'CAPTURE_DISCOVERED_BY_LOOKUP' AND (c."objectKey" IN ('order:'||o.id,'attempt:'||p.id,
        'invoice:'||p."externalId",'movement:'||t."movementKey") OR c.details#>>'{observation,externalPaymentId}'=p."externalId"
        OR c.details#>>'{observation,merchantReference}'=p."merchantReference"
        OR c.details#>>'{observation,movement,originalMovementKey}'=t."movementKey"))
 )
$$;
-- Public checkout cannot read inventory findings or the owner's configuration.
CREATE FUNCTION public.mzt_creation_block(customer text, instance text, route text, squad text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 WITH settings AS (SELECT "commercialCreation" AS c,"legacyAdoption" AS l FROM public."AdminOperationalSettings" WHERE id='default')
 SELECT CASE
 WHEN EXISTS (SELECT FROM public."Subscription" s JOIN public."PanelBinding" b ON b."subscriptionId"=s.id
   WHERE s."userId"=customer AND b."panelInstance"=instance AND b.origin=route AND b."remoteUserId" IS NOT NULL
     AND b."confirmedRevision" IS NOT NULL) THEN NULL
 WHEN squad='' THEN 'DISABLED'
 WHEN ((SELECT l->>'mode' FROM settings) IN ('AUTO','MANUAL') AND
   COALESCE((SELECT i.status::text FROM public."PanelInventory" i WHERE i."panelInstance"=instance AND i."panelOrigin"=route
     AND i."discoveryUserId"=customer AND i."discoveryPolicyId"=(SELECT l->>'commandId' FROM settings)
     ORDER BY i."createdAt" DESC,i.id DESC LIMIT 1),'MISSING') <> 'COMPLETED')
 OR EXISTS (SELECT FROM public."PanelInventoryFinding" f JOIN public."PanelInventory" i ON i.id=f."inventoryId"
   WHERE f."userId"=customer AND i."panelInstance"=instance AND i."panelOrigin"=route AND
   ((i."discoveryUserId"=customer AND f."adoptionState" IS DISTINCT FROM 'ADOPTED'
     AND f."adoptionCode" IS DISTINCT FROM 'PANEL_CONTACT_SUPERSEDED') OR f."adoptionState"='QUEUED'
    OR (i."discoveryUserId" IS NULL AND i.id=(SELECT id FROM public."PanelInventory"
      WHERE "panelInstance"=instance AND "panelOrigin"=route AND "discoveryUserId" IS NULL AND status='COMPLETED'
      ORDER BY "finishedAt" DESC,id DESC LIMIT 1)))) THEN 'DISCOVERY'
 WHEN (SELECT c FROM settings) IS NULL THEN 'UNSET'
 WHEN NOT EXISTS (SELECT FROM public."User" u WHERE u.id=customer AND u.role='USER'
   AND u.status='ACTIVE' AND NOT u."activationRequired" AND NOT u."mztNameRequired" AND u."remnawaveUserId" IS NULL
   AND ((u."emailVerifiedAt" IS NOT NULL AND u.email IS NOT NULL) OR EXISTS (
     SELECT FROM public."AuthIdentity" i WHERE i."userId"=customer AND i.provider='TELEGRAM' AND i."verifiedAt" IS NOT NULL)))
   THEN 'IDENTITY'
 WHEN NOT EXISTS (SELECT FROM settings WHERE c->>'enabled'='true' AND c->>'accepted'='true' AND c->>'instance'=instance
   AND c->>'origin'=route AND c->>'squad'=squad) THEN 'DISABLED'
 ELSE NULL END
$$;
ALTER TABLE "PanelInventoryFinding" ADD COLUMN "contactSummary" jsonb,
 DROP CONSTRAINT "PanelInventoryFinding_adoptionState_check",
 ADD CONSTRAINT "PanelInventoryFinding_adoptionState_check" CHECK ("adoptionState" IN ('QUEUED','ADOPTED','REVIEW','REJECTED'));
-- Only a coarse state for the authenticated owner's account projection.
CREATE FUNCTION public.mzt_contact_progress(customer text, instance text, route text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $progress$
 WITH policy AS (
   SELECT "legacyAdoption" AS l FROM public."AdminOperationalSettings" WHERE id='default'
     AND "legacyAdoption"->>'mode' IN ('MANUAL','AUTO')
     AND "legacyAdoption"->>'instance'=instance AND "legacyAdoption"->>'origin'=route
 ), latest AS (
   SELECT i.id,i.status FROM public."PanelInventory" i,policy
   WHERE i."discoveryUserId"=customer AND i."panelInstance"=instance AND i."panelOrigin"=route
     AND i."discoveryPolicyId"=policy.l->>'commandId'
   ORDER BY i."createdAt" DESC,i.id DESC LIMIT 1
 )
 SELECT CASE
   WHEN (SELECT status FROM latest) IN ('QUEUED','RUNNING') THEN 'SEARCHING'
   WHEN EXISTS (SELECT FROM public."PanelInventoryFinding" f,latest WHERE f."inventoryId"=latest.id AND f."adoptionState"='QUEUED') THEN 'ADOPTING'
   WHEN EXISTS (SELECT FROM public."PanelInventoryFinding" f,latest WHERE f."inventoryId"=latest.id AND f.code='PANEL_VISIBLE_CANDIDATE' AND f."adoptionState" IS NULL) THEN 'WAITING_REVIEW'
   WHEN (SELECT status FROM latest)='FAILED' OR EXISTS (
     SELECT FROM public."PanelInventoryFinding" f,latest WHERE f."inventoryId"=latest.id
       AND f."adoptionState" IN ('REVIEW','REJECTED') AND f."adoptionCode" IS DISTINCT FROM 'PANEL_CONTACT_SUPERSEDED') THEN 'REVIEW'
   ELSE NULL END
$progress$;
REVOKE ALL ON FUNCTION public.mzt_paid_assignment(text,text), public.mzt_creation_block(text,text,text,text),
 public.mzt_keep_commercial_reservation(), public.mzt_contact_progress(text,text,text) FROM PUBLIC;
COMMIT;
