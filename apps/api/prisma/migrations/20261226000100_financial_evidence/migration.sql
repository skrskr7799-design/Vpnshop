BEGIN;
-- AlterTable
ALTER TABLE "PaymentCase" ADD COLUMN     "episode" INTEGER NOT NULL DEFAULT 1;

-- CreateTable
CREATE TABLE "MovementProof" (
    "movementId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "source" "PaymentEvidence" NOT NULL,
    "sourceKey" TEXT NOT NULL,
    "digest" TEXT NOT NULL,
    "assertion" JSONB NOT NULL,
    "providerTime" TIMESTAMP(3),
    "merchantReference" TEXT,
    "paymentId" TEXT,
    "conflict" BOOLEAN NOT NULL,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MovementProof_pkey" PRIMARY KEY ("movementId","version")
);

-- CreateTable
CREATE TABLE "CaseCause" (
    "caseId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "episode" INTEGER NOT NULL,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "details" JSONB NOT NULL,

    CONSTRAINT "CaseCause_pkey" PRIMARY KEY ("caseId","key")
);

-- CreateIndex
CREATE INDEX "MovementProof_paymentId_idx" ON "MovementProof"("paymentId");

-- CreateIndex
CREATE UNIQUE INDEX "MovementProof_movementId_source_sourceKey_digest_key" ON "MovementProof"("movementId", "source", "sourceKey", "digest");

-- AddForeignKey
ALTER TABLE "MovementProof" ADD CONSTRAINT "MovementProof_movementId_fkey" FOREIGN KEY ("movementId") REFERENCES "PaymentTransaction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaseCause" ADD CONSTRAINT "CaseCause_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "PaymentCase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE TRIGGER immutable_proof BEFORE UPDATE OR DELETE ON "MovementProof"
FOR EACH ROW EXECUTE FUNCTION vpnshop_append_only_ledger();
CREATE TRIGGER immutable_case_cause BEFORE UPDATE OR DELETE ON "CaseCause"
FOR EACH ROW EXECUTE FUNCTION vpnshop_append_only_ledger();

-- Only the latest immutable resolution can fill missing fields. It cannot override ledger data.
CREATE VIEW mzt_effective_movement AS
SELECT t.id,t."accountId",t."movementKey",t.kind,t."amountMinor",t.currency,
 COALESCE(t."providerTime",r."providerTime") AS "providerTime",t."receivedAt",t.evidence,t."externalPaymentId",
 COALESCE(t."merchantReference",r."merchantReference") AS "merchantReference",t."originalMovementKey",
 COALESCE(t."paymentId",r."paymentId") AS "paymentId",COALESCE(r.conflict,false) AS conflict,
 COALESCE(r.version,0) AS version
FROM "PaymentTransaction" t LEFT JOIN LATERAL (
 SELECT * FROM "MovementProof" WHERE "movementId"=t.id ORDER BY version DESC LIMIT 1
) r ON true;

-- An episode is the current generation of a single unique root, older transitions stay in history.
ALTER TABLE "PaymentCase" ADD CONSTRAINT positive_episode CHECK (episode > 0);
CREATE INDEX payment_case_active ON "PaymentCase" ("accountId","objectKey") WHERE status <> 'RESOLVED';

CREATE OR REPLACE FUNCTION vpnshop_validate_allocation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.mzt_effective_movement f
    JOIN "Payment" p ON p.id = f."paymentId"
    JOIN "Order" o ON o.id = p."orderId"
    JOIN "MerchantAccount" a ON a.id = f."accountId"
    WHERE NOT f.conflict AND f."providerTime" <= NEW."createdAt" AND f.id = NEW."captureId" AND o.id = NEW."orderId" AND o.status = 'PENDING'
      AND o."offerVersionId" IS NOT NULL AND f.kind = 'CAPTURE' AND p.status = 'SUCCEEDED'
      AND f."accountId" = p."accountId" AND a.provider = p.provider
      AND f."externalPaymentId" = p."externalId" AND f."merchantReference" = p."merchantReference"
      AND f."amountMinor" = o.amount AND p.amount = o.amount
      AND f.currency = o.currency::text AND p.currency = o.currency
      AND f."providerTime" >= o."createdAt" AND f."providerTime" < o."expiresAt"
  ) THEN
    RAISE EXCEPTION 'Allocation requires verified matching capture';
  END IF;
  RETURN NEW;
END;
$$;
CREATE OR REPLACE FUNCTION public.mzt_paid_assignment(assignment text, customer text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT EXISTS (
  SELECT FROM public."DesiredAssignment" d
  JOIN public."Subscription" s ON s.id=d."subscriptionId" AND s.revision=d.revision
  JOIN public."PeriodGrant" g ON g.id=d."grantId" AND g."subscriptionId"=s.id
  JOIN public."OrderAllocation" a ON a.id=g."allocationId" AND a."orderId"=g."orderId"
  JOIN public."Order" o ON o.id=a."orderId" AND o."userId"=s."userId"
  JOIN public.mzt_effective_movement t ON NOT t.conflict AND t.id=a."captureId"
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
        OR e.payload->>'merchantReference'=p."merchantReference" OR e.payload->'movements' @> jsonb_build_array(jsonb_build_object('originalMovementKey',t."movementKey"))
        OR e.payload#>>'{movement,originalMovementKey}'=t."movementKey"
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
COMMIT;
