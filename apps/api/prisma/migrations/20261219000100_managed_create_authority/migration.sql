BEGIN;
-- No backfill: existing commands remain historical, not fresh authority.
ALTER TABLE public."AdminCommand"
  ADD COLUMN "managedConfirmationId" text,
  ADD COLUMN "managedCredentialVersion" integer,
  ADD CONSTRAINT "AdminCommand_managed_proof" CHECK (
    ("managedConfirmationId" IS NULL AND "managedCredentialVersion" IS NULL) OR
    ("managedConfirmationId" IS NOT NULL AND "managedCredentialVersion" IS NOT NULL
      AND "managedCredentialVersion" > 0 AND operation = 'job.managed_create'
      AND permission = 'subscription:initial')
  );
CREATE UNIQUE INDEX "AdminCommand_managedConfirmationId_key"
  ON public."AdminCommand" ("managedConfirmationId");
CREATE INDEX "AdminCommand_operation_targetId_createdAt_id_idx"
  ON public."AdminCommand" (operation, "targetId", "createdAt", id);

-- The function owner is the migration role, not an application role.
-- A historical row may select stricter verify-only recovery but authorized=false.
-- No session token, fingerprint, confirmation id or unrelated command is exposed.
CREATE FUNCTION public.mzt_managed_create_receipt(job_id text)
RETURNS TABLE("commandId" text, "actorId" text, "createdAt" timestamp,
              data jsonb, authorized boolean, "sessionUntil" timestamp)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT c.id, c."actorId", c."createdAt",
    jsonb_build_object('epoch', c.result->'epoch', 'policy', c.result->'policy', 'version', c.result->'version'),
    COALESCE(
      c."managedConfirmationId" IS NOT NULL
      AND c."managedCredentialVersion" = sc.version
      AND c.fingerprint = p.fingerprint
      AND p.version = c."managedCredentialVersion"
      AND p."consumedAt" IS NOT NULL AND p."consumedAt" < p."expiresAt"
      AND s."userId" = c."actorId" AND s."revokedAt" IS NULL
      AND s."expiresAt" > timezone('UTC', statement_timestamp())
      AND s."idleExpiresAt" > timezone('UTC', statement_timestamp())
      AND u.role = 'OWNER' AND u.status = 'ACTIVE'
      AND sc."deactivatedAt" IS NULL AND sc."temporaryUntil" IS NULL AND sc."archivedAt" IS NULL
      AND c.result->>'id' = job_id AND c.result->>'status' = 'VERIFY_PENDING'
      AND c.result->>'revision' = '1', false),
    LEAST(s."expiresAt", s."idleExpiresAt")
  FROM public."AdminCommand" c
  LEFT JOIN public."AdminConfirmation" p ON p.id = c."managedConfirmationId"
  LEFT JOIN public."AdminSession" s ON s.id = p."sessionId"
  LEFT JOIN public."User" u ON u.id = c."actorId"
  LEFT JOIN public."StaffCredential" sc ON sc."userId" = c."actorId"
  WHERE c.operation = 'job.managed_create' AND c.permission = 'subscription:initial'
    AND c."targetId" = job_id
  ORDER BY c."createdAt" DESC, c.id DESC LIMIT 1;
$$;
REVOKE EXECUTE ON FUNCTION public.mzt_managed_create_receipt(text) FROM PUBLIC;

-- Reject the old worker protocol before reserving writes after the upgrade.
-- This is a compatibility fence, not a sandbox for arbitrary worker SQL.
CREATE OR REPLACE FUNCTION public.vpnshop_require_lease_writer() RETURNS trigger LANGUAGE plpgsql AS $lease_writer$
BEGIN
  IF OLD."assignmentId" IS NOT NULL OR NEW."assignmentId" IS NOT NULL THEN
    IF (current_setting('vpnshop.fulfillment_writer', true) = 'revision-v3' OR
        (current_user <> 'mzt_worker' AND current_setting('vpnshop.fulfillment_writer', true) IN ('revision-v1','revision-v2')))
       AND OLD."assignmentId" IS NOT DISTINCT FROM NEW."assignmentId" THEN RETURN NEW; END IF;
    RAISE EXCEPTION 'RUNNING revision requires revision lease protocol';
  END IF;
  IF current_database() <> 'vpnshop_suite' OR current_user <> 'vpnshop_suite'
     OR current_setting('vpnshop.fulfillment_writer', true) IS DISTINCT FROM 'lease-v1' THEN
    RAISE EXCEPTION 'RUNNING job requires fulfillment lease protocol v1 on the disposable database';
  END IF;
  RETURN NEW;
END;
$lease_writer$;
COMMIT;
