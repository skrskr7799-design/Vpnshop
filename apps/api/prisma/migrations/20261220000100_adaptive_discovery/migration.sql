BEGIN;
ALTER TABLE "PanelInventory" ADD COLUMN "discoveryUserId" text, ADD COLUMN "discoveryPolicyId" text;
DROP INDEX "PanelInventory_one_running";
CREATE UNIQUE INDEX "PanelInventory_one_running" ON "PanelInventory" ("panelInstance")
  WHERE "discoveryUserId" IS NULL AND status IN ('QUEUED','RUNNING');
-- A changed identity invalidates an in-flight result. Only its successor can publish.
CREATE UNIQUE INDEX discovery_pending ON "PanelInventory" ("discoveryPolicyId","discoveryUserId")
  WHERE "discoveryUserId" IS NOT NULL AND status IN ('QUEUED','RUNNING');
CREATE INDEX discovery_due ON "PanelInventory" ("panelInstance","panelOrigin","dueAt")
  WHERE status IN ('QUEUED','RUNNING');
CREATE INDEX discovery_history ON "PanelInventory" ("discoveryUserId","createdAt" DESC)
  WHERE "discoveryUserId" IS NOT NULL;
ALTER TABLE "PanelInventoryFinding" ADD COLUMN "adoptionFailures" integer NOT NULL DEFAULT 0,
  ADD COLUMN "adoptionRequestedAt" timestamp(3);
ALTER TABLE "PanelBinding" DROP CONSTRAINT legacy_binding_proof,
  ADD CONSTRAINT legacy_binding_proof CHECK ("legacyCreatedAt" IS NULL OR
    ("remoteUserId" IS NOT NULL AND "remoteUserId" > 0 AND NOT "createDispatched"
      AND marker ~ '^legacy:(v1|email):[0-9a-f]{64}$'));

-- No API role gains permission to write inventory or read the owner's adoption policy.
CREATE FUNCTION public.mzt_queue_contact_discovery() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE customer text; policy jsonb;
BEGIN
  IF TG_TABLE_NAME = 'User' THEN
    IF NEW.role <> 'USER' OR NEW.status <> 'ACTIVE' OR NEW."activationRequired" OR NEW."mztNameRequired" THEN RETURN NEW; END IF;
    IF TG_OP = 'UPDATE' THEN
      IF OLD."mztNameRequired" = NEW."mztNameRequired" AND OLD."activationRequired" = NEW."activationRequired" AND
        (NEW."emailVerifiedAt" IS NULL OR (OLD."emailVerifiedAt" IS NOT NULL AND lower(OLD.email) IS NOT DISTINCT FROM lower(NEW.email)))
      THEN RETURN NEW; END IF;
    ELSIF NEW."emailVerifiedAt" IS NULL THEN RETURN NEW;
    END IF;
    customer := NEW.id;
  ELSE
    IF NEW.provider <> 'TELEGRAM' OR NEW."verifiedAt" IS NULL THEN RETURN NEW; END IF;
    IF TG_OP = 'UPDATE' AND OLD.provider = NEW.provider AND OLD."verifiedAt" IS NOT NULL
       AND OLD."providerId" = NEW."providerId" AND OLD."userId" = NEW."userId" THEN RETURN NEW; END IF;
    customer := NEW."userId";
  END IF;
  SELECT "legacyAdoption" INTO policy FROM public."AdminOperationalSettings" WHERE id='default';
  IF NOT EXISTS (SELECT FROM public."User" u WHERE u.id=customer AND u.role='USER' AND u.status='ACTIVE'
    AND NOT u."activationRequired" AND NOT u."mztNameRequired" AND (u."emailVerifiedAt" IS NOT NULL OR EXISTS (
      SELECT FROM public."AuthIdentity" a WHERE a."userId"=customer AND provider='TELEGRAM' AND "verifiedAt" IS NOT NULL)))
  THEN RETURN NEW; END IF;
  IF policy->>'mode' IN ('MANUAL','AUTO') AND NOT EXISTS (
    SELECT FROM public."Subscription" s JOIN public."PanelBinding" b ON b."subscriptionId"=s.id
    WHERE s."userId"=customer AND b."remoteUserId" IS NOT NULL
  ) THEN
    INSERT INTO public."PanelInventory" (id,"panelInstance","panelOrigin","discoveryPolicyId","discoveryUserId")
      VALUES (gen_random_uuid()::text,policy->>'instance',policy->>'origin',policy->>'commandId',customer)
      ON CONFLICT ("discoveryPolicyId","discoveryUserId")
        WHERE "discoveryUserId" IS NOT NULL AND status IN ('QUEUED','RUNNING')
      DO UPDATE SET status='QUEUED', "leaseId"=NULL, "leaseUntil"=NULL, "dueAt"=clock_timestamp(), failures=0;
    PERFORM pg_notify('mzt_worker_wake','');
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.mzt_queue_contact_discovery() FROM PUBLIC;
CREATE TRIGGER discover_verified_email AFTER INSERT OR UPDATE OF email,"emailVerifiedAt","activationRequired","mztNameRequired" ON "User"
  FOR EACH ROW EXECUTE FUNCTION public.mzt_queue_contact_discovery();
CREATE TRIGGER discover_verified_telegram AFTER INSERT OR UPDATE OF provider,"providerId","verifiedAt","userId" ON "AuthIdentity"
  FOR EACH ROW EXECUTE FUNCTION public.mzt_queue_contact_discovery();
COMMIT;
