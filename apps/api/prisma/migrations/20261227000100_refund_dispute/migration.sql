BEGIN;
SET LOCAL lock_timeout = '5s';
-- CreateEnum
CREATE TYPE "RefundState" AS ENUM ('REQUESTED', 'APPROVED', 'PAUSED', 'SUBMITTING', 'PROCESSING', 'UNKNOWN', 'SUCCEEDED', 'DECLINED', 'CANCELLED', 'EXPIRED', 'REVIEW');

-- CreateTable
CREATE TABLE "RefundPolicy" (
    "version" INTEGER NOT NULL,
    "enabled" BOOLEAN NOT NULL,
    "requests" BOOLEAN NOT NULL,
    "full" BOOLEAN NOT NULL,
    "partial" BOOLEAN NOT NULL,
    "commandId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RefundPolicy_pkey" PRIMARY KEY ("version")
);

-- CreateTable
CREATE TABLE "RefundDecision" (
    "intentId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "state" "RefundState" NOT NULL,
    "policyVersion" INTEGER NOT NULL,
    "actor" TEXT NOT NULL,
    "commandId" TEXT,
    "accountId" TEXT NOT NULL,
    "configVersion" INTEGER,
    "providerRefundId" TEXT,
    "movementId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RefundDecision_pkey" PRIMARY KEY ("intentId","version")
);

-- CreateTable
CREATE TABLE "DisputeEvidence" (
    "accountId" TEXT NOT NULL,
    "disputeId" TEXT NOT NULL,
    "episode" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "externalPaymentId" TEXT NOT NULL,
    "merchantReference" TEXT,
    "state" TEXT NOT NULL,
    "source" "PaymentEvidence" NOT NULL,
    "sourceKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DisputeEvidence_pkey" PRIMARY KEY ("accountId","disputeId","episode","revision")
);

-- CreateTable
CREATE TABLE "ReversalWork" (
    "movementId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "result" TEXT,

    CONSTRAINT "ReversalWork_pkey" PRIMARY KEY ("movementId")
);

-- CreateIndex
CREATE UNIQUE INDEX "RefundPolicy_commandId_key" ON "RefundPolicy"("commandId");

-- CreateIndex
CREATE UNIQUE INDEX "RefundDecision_commandId_key" ON "RefundDecision"("commandId");

-- CreateIndex
CREATE UNIQUE INDEX "RefundDecision_movementId_key" ON "RefundDecision"("movementId");

-- CreateIndex
CREATE INDEX "RefundDecision_accountId_providerRefundId_idx" ON "RefundDecision"("accountId", "providerRefundId");

-- CreateIndex
CREATE INDEX "DisputeEvidence_accountId_externalPaymentId_idx" ON "DisputeEvidence"("accountId", "externalPaymentId");

-- CreateIndex
CREATE INDEX "ReversalWork_result_movementId_idx" ON "ReversalWork"("result", "movementId");

-- AddForeignKey
ALTER TABLE "RefundDecision" ADD CONSTRAINT "RefundDecision_intentId_fkey" FOREIGN KEY ("intentId") REFERENCES "RefundIntent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RefundDecision" ADD CONSTRAINT "RefundDecision_movementId_fkey" FOREIGN KEY ("movementId") REFERENCES "PaymentTransaction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReversalWork" ADD CONSTRAINT "ReversalWork_movementId_fkey" FOREIGN KEY ("movementId") REFERENCES "PaymentTransaction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "DisputeEvidence" ADD CHECK (revision > 0 AND state IN ('OPEN','UNDER_REVIEW','UNKNOWN','WON','LOST')),
  ADD CONSTRAINT "DisputeEvidence_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "MerchantAccount"(id) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "RefundPolicy" ADD CHECK (version > 0);
ALTER TABLE "RefundDecision" ADD CHECK (version > 0 AND ("movementId" IS NOT NULL) = (state='SUCCEEDED')),
  ADD CONSTRAINT "RefundDecision_accountId_configVersion_fkey" FOREIGN KEY ("accountId","configVersion") REFERENCES "MerchantRevision"("accountId",version) ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE UNIQUE INDEX refund_dispatch_once ON "RefundDecision" ("intentId") WHERE state='SUBMITTING';
CREATE INDEX refund_source ON "RefundIntent" ("captureId",id);
CREATE TRIGGER immutable_refund_decision BEFORE UPDATE OR DELETE ON "RefundDecision"
 FOR EACH ROW EXECUTE FUNCTION vpnshop_append_only_ledger();
CREATE TRIGGER immutable_refund_policy BEFORE UPDATE OR DELETE ON "RefundPolicy"
 FOR EACH ROW EXECUTE FUNCTION vpnshop_append_only_ledger();
CREATE TRIGGER immutable_dispute BEFORE UPDATE OR DELETE ON "DisputeEvidence"
 FOR EACH ROW EXECUTE FUNCTION vpnshop_append_only_ledger();

CREATE FUNCTION mzt_refund_transition() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE prior "RefundDecision"%ROWTYPE;
BEGIN
 SELECT * INTO prior FROM "RefundDecision" WHERE "intentId"=NEW."intentId" ORDER BY version DESC LIMIT 1;
 IF NEW.version <> COALESCE(prior.version,0)+1 OR
    (prior.version IS NOT NULL AND (prior."accountId",prior."configVersion") IS DISTINCT FROM (NEW."accountId",NEW."configVersion")) OR
    (prior."providerRefundId" IS NOT NULL AND NEW."providerRefundId" IS DISTINCT FROM prior."providerRefundId") OR
    NOT (CASE
      WHEN prior.state IS NULL THEN NEW.state='REQUESTED'
      WHEN prior.state='REQUESTED' THEN NEW.state IN ('APPROVED','CANCELLED','EXPIRED')
      WHEN prior.state='APPROVED' THEN NEW.state IN ('SUBMITTING','PAUSED','CANCELLED','EXPIRED')
      WHEN prior.state='PAUSED' THEN NEW.state IN ('APPROVED','CANCELLED','EXPIRED')
      WHEN prior.state IN ('SUBMITTING','PROCESSING','UNKNOWN','REVIEW') THEN NEW.state IN ('UNKNOWN','PROCESSING','REVIEW','SUCCEEDED','DECLINED')
      ELSE false END)
 THEN RAISE EXCEPTION 'Invalid refund transition'; END IF;
 IF NOT EXISTS (
   SELECT FROM "RefundIntent" i JOIN mzt_effective_movement c ON c.id=i."captureId"
   JOIN "Payment" p ON p.id=c."paymentId"
   WHERE i.id=NEW."intentId" AND c.kind='CAPTURE' AND c."accountId"=NEW."accountId"
    AND p."configVersion" IS NOT DISTINCT FROM NEW."configVersion"
    AND (NEW.state NOT IN ('APPROVED','SUBMITTING') OR
       (i."approvedBy"<>i."initiatorId" AND i."approvedAt" IS NOT NULL AND NOT c.conflict))
    AND (NEW.state<>'SUBMITTING' OR (NEW."configVersion" IS NOT NULL AND i."expiresAt">clock_timestamp()
      AND EXISTS (SELECT FROM "MerchantAccount" a WHERE a.id=c."accountId" AND a.environment='MOCK' AND a.lifecycle IN ('ACTIVE','DRAINING'))
      AND (SELECT enabled AND version=NEW."policyVersion" AND CASE WHEN i."amountMinor"=c."amountMinor" THEN "full" ELSE "partial" END
           FROM "RefundPolicy" ORDER BY version DESC LIMIT 1) IS TRUE))
    AND (NEW.state<>'SUCCEEDED' OR EXISTS (SELECT FROM mzt_effective_movement r WHERE r.id=NEW."movementId"
      AND NOT r.conflict AND NOT c.conflict AND r.kind='REFUND' AND r."accountId"=c."accountId"
      AND r."originalMovementKey"=c."movementKey" AND r."paymentId"=c."paymentId" AND r."amountMinor"=i."amountMinor"
      AND r.currency=i.currency AND r."providerTime">=c."providerTime"))
 ) THEN RAISE EXCEPTION 'Invalid refund authority'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER refund_transition BEFORE INSERT ON "RefundDecision" FOR EACH ROW EXECUTE FUNCTION mzt_refund_transition();
COMMIT;
