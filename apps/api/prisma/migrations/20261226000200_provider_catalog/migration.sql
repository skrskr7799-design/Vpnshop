BEGIN;
SET LOCAL lock_timeout='5s';
-- CreateEnum
CREATE TYPE "MerchantLifecycle" AS ENUM ('UNCONFIGURED', 'READY', 'ACTIVE', 'DRAINING', 'SUSPENDED', 'RETIRED');

-- AlterTable
ALTER TABLE "MerchantAccount" ADD COLUMN     "configVersion" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "lifecycle" "MerchantLifecycle" NOT NULL DEFAULT 'UNCONFIGURED',
ADD COLUMN     "providerKey" TEXT,
ALTER COLUMN "provider" DROP NOT NULL;

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "action" JSONB,
ADD COLUMN     "configVersion" INTEGER,
ADD COLUMN     "policyVersion" INTEGER,
ADD COLUMN     "providerKey" TEXT,
ADD COLUMN     "salesChannel" TEXT,
ALTER COLUMN "provider" DROP NOT NULL;

-- AlterTable
ALTER TABLE "WebhookEvent" ADD COLUMN     "configVersion" INTEGER,
ADD COLUMN     "providerKey" TEXT,
ALTER COLUMN "provider" DROP NOT NULL;

-- CreateTable
CREATE TABLE "ProviderKey" (
    "id" TEXT NOT NULL,

    CONSTRAINT "ProviderKey_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MerchantRevision" (
    "accountId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "config" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MerchantRevision_pkey" PRIMARY KEY ("accountId","version")
);

-- CreateTable
CREATE TABLE "RoutingPolicy" (
    "version" INTEGER NOT NULL,
    "manualAccountId" TEXT,
    "enabled" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RoutingPolicy_pkey" PRIMARY KEY ("version")
);


ALTER TABLE "ProviderKey" ADD CONSTRAINT provider_slug CHECK (id ~ '^[A-Z][A-Z0-9_]{1,47}$');
INSERT INTO "ProviderKey" SELECT unnest(enum_range(NULL::"PaymentProvider"))::text;
-- Never synthesize an account or reference for old, unbound attempts.
UPDATE "MerchantAccount" SET "providerKey"=provider::text;
UPDATE "Payment" SET "providerKey"=provider::text;
UPDATE "WebhookEvent" SET "providerKey"=provider::text;
ALTER TABLE "MerchantAccount" ALTER COLUMN "providerKey" SET NOT NULL;
ALTER TABLE "Payment" ALTER COLUMN "providerKey" SET NOT NULL;
ALTER TABLE "WebhookEvent" ALTER COLUMN "providerKey" SET NOT NULL;
DO $$ BEGIN
 IF EXISTS (SELECT FROM "Payment" p JOIN "MerchantAccount" m ON p."accountId"=m.id WHERE p.provider<>m.provider)
 OR EXISTS (SELECT FROM "WebhookEvent" p JOIN "MerchantAccount" m ON p."accountId"=m.id WHERE p.provider<>m.provider)
 THEN RAISE EXCEPTION 'Inconsistent historical merchant identity'; END IF;
END $$;
-- CreateIndex
CREATE UNIQUE INDEX "MerchantAccount_providerKey_environment_merchant_key" ON "MerchantAccount"("providerKey", "environment", "merchant");

-- AddForeignKey
ALTER TABLE "MerchantAccount" ADD CONSTRAINT "MerchantAccount_providerKey_fkey" FOREIGN KEY ("providerKey") REFERENCES "ProviderKey"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_providerKey_fkey" FOREIGN KEY ("providerKey") REFERENCES "ProviderKey"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_accountId_configVersion_fkey" FOREIGN KEY ("accountId", "configVersion") REFERENCES "MerchantRevision"("accountId", "version") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WebhookEvent" ADD CONSTRAINT "WebhookEvent_providerKey_fkey" FOREIGN KEY ("providerKey") REFERENCES "ProviderKey"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WebhookEvent" ADD CONSTRAINT "WebhookEvent_accountId_configVersion_fkey" FOREIGN KEY ("accountId", "configVersion") REFERENCES "MerchantRevision"("accountId", "version") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MerchantRevision" ADD CONSTRAINT "MerchantRevision_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "MerchantAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


CREATE FUNCTION mzt_provider_identity() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
 IF TG_OP='UPDATE' AND NEW."providerKey" IS DISTINCT FROM OLD."providerKey" THEN
   RAISE EXCEPTION 'Immutable provider';
 END IF;
 NEW."providerKey" := COALESCE(NEW."providerKey",NEW.provider::text);
 IF NEW.provider IS NOT NULL AND NEW.provider::text <> NEW."providerKey" THEN
   RAISE EXCEPTION 'Provider mismatch';
 END IF;
 IF NEW."providerKey" = ANY(enum_range(NULL::"PaymentProvider")::text[]) THEN
   NEW.provider := NEW."providerKey"::"PaymentProvider";
 END IF;
 IF TG_TABLE_NAME='MerchantAccount' THEN
   IF TG_OP='UPDATE' AND ROW(NEW.merchant,NEW.environment,NEW.id) IS DISTINCT FROM ROW(OLD.merchant,OLD.environment,OLD.id) THEN
     RAISE EXCEPTION 'Immutable merchant';
   END IF;
   IF NEW.lifecycle='ACTIVE' AND (NEW.environment<>'MOCK' OR NEW."configVersion"<1) THEN
     RAISE EXCEPTION 'External merchant admission closed';
   END IF;
 ELSE
   IF TG_OP='UPDATE' AND ROW(NEW."configVersion",NEW."accountId") IS DISTINCT FROM ROW(OLD."configVersion",OLD."accountId") THEN
     RAISE EXCEPTION 'Immutable merchant binding';
   END IF;
   IF TG_OP='INSERT' AND NEW."accountId" IS NOT NULL AND NOT EXISTS (
     SELECT FROM "MerchantAccount" WHERE id=NEW."accountId" AND "providerKey"=NEW."providerKey"
   ) THEN RAISE EXCEPTION 'Merchant mismatch'; END IF;
   IF NEW.provider IS NULL AND (NEW."accountId" IS NULL OR NEW."configVersion" IS NULL) THEN
     RAISE EXCEPTION 'Missing versioned merchant';
   END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER bind_merchant BEFORE INSERT OR UPDATE ON "MerchantAccount" FOR EACH ROW EXECUTE FUNCTION mzt_provider_identity();
CREATE TRIGGER bind_attempt BEFORE INSERT OR UPDATE ON "Payment" FOR EACH ROW EXECUTE FUNCTION mzt_provider_identity();
CREATE TRIGGER bind_event BEFORE INSERT OR UPDATE ON "WebhookEvent" FOR EACH ROW EXECUTE FUNCTION mzt_provider_identity();
CREATE FUNCTION mzt_route_pin() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF ROW(OLD."policyVersion",OLD."salesChannel") IS DISTINCT FROM ROW(NEW."policyVersion",NEW."salesChannel")
 OR (OLD.action IS NOT NULL AND OLD.action IS DISTINCT FROM NEW.action) THEN
   RAISE EXCEPTION 'Immutable routing decision';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER immutable_route BEFORE UPDATE ON "Payment" FOR EACH ROW EXECUTE FUNCTION mzt_route_pin();
CREATE TRIGGER immutable_revision BEFORE UPDATE OR DELETE ON "MerchantRevision" FOR EACH ROW EXECUTE FUNCTION vpnshop_append_only_ledger();
CREATE TRIGGER immutable_policy BEFORE UPDATE OR DELETE ON "RoutingPolicy" FOR EACH ROW EXECUTE FUNCTION vpnshop_append_only_ledger();
CREATE TRIGGER immutable_provider BEFORE UPDATE OR DELETE ON "ProviderKey" FOR EACH ROW EXECUTE FUNCTION vpnshop_append_only_ledger();
CREATE OR REPLACE FUNCTION vpnshop_validate_allocation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.mzt_effective_movement f
    JOIN "Payment" p ON p.id = f."paymentId"
    JOIN "Order" o ON o.id = p."orderId"
    JOIN "MerchantAccount" a ON a.id = f."accountId"
    WHERE NOT f.conflict AND f."providerTime" <= NEW."createdAt" AND f.id = NEW."captureId" AND o.id = NEW."orderId" AND o.status = 'PENDING'
      AND o."offerVersionId" IS NOT NULL AND f.kind = 'CAPTURE' AND p.status = 'SUCCEEDED'
      AND f."accountId" = p."accountId" AND a."providerKey" = p."providerKey"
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
  JOIN public."MerchantAccount" m ON m.id=p."accountId" AND m."providerKey"=p."providerKey"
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
