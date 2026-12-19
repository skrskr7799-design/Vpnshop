BEGIN;

ALTER TABLE "Subscription"
  DROP CONSTRAINT "Subscription_adminDeviceLimit_check",
  ADD COLUMN "adminDeviceLimitInherited" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "adoptedProfile" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "adoptedDeviceLimit" INTEGER,
  ADD CONSTRAINT subscription_admin_policy CHECK ("adminDeviceLimit" IS NULL OR
    ("adminDeviceLimit" >= 0 AND NOT "adminDeviceLimitInherited")),
  ADD CONSTRAINT subscription_import_policy CHECK ("adoptedDeviceLimit" IS NULL OR
    ("adoptedProfile" AND "adoptedDeviceLimit" >= 0));

-- A resolution may not have produced a grant. Use the immutable baseline, never array length.
UPDATE "Subscription" s SET "adoptedProfile" = true, "adoptedDeviceLimit" = e."deviceLimit",
  "adoptedSquads" = e.squads
FROM "DesiredAssignment" d JOIN "PanelObservation" e ON e."assignmentId" = d.id
JOIN "PanelBinding" b ON b."subscriptionId" = d."subscriptionId"
  AND b."remoteUserId" = e."remoteUserId" AND b."panelInstance" = e."panelInstance"
WHERE s.id = d."subscriptionId" AND d.reason = 'PANEL_ADOPTION_BASELINE'
  AND e.comparison = 'PANEL_PROFILE_ADOPTED' AND e.revision = d.revision;

ALTER TABLE "PeriodGrant" ALTER COLUMN "deviceLimit" DROP NOT NULL,
  DROP CONSTRAINT "PeriodGrant_deviceLimit_check",
  ADD CONSTRAINT period_device_policy CHECK (
    ("deviceLimit" IS NOT NULL AND "deviceLimit" > 0) OR
    ("orderId" IS NULL AND "allocationId" IS NULL AND "incidentId" IS NULL
      AND ("panelObservationId" IS NOT NULL OR "adminCommandId" IS NOT NULL)
      AND ("deviceLimit" IS NULL OR "deviceLimit" = 0)));

ALTER TABLE "DesiredAssignment" DROP CONSTRAINT "DesiredAssignment_check",
  ADD CONSTRAINT assignment_device_policy CHECK (
    (enabled AND "grantId" IS NOT NULL AND "expiresAt" IS NOT NULL AND ("deviceLimit" IS NULL OR "deviceLimit" >= 0))
    OR (NOT enabled AND num_nonnulls("grantId", "deviceLimit", "expiresAt") = 0));

CREATE OR REPLACE FUNCTION vpnshop_validate_period() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."adminCommandId" IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM "Subscription" s WHERE s.id = NEW."subscriptionId" AND NOT s."legacyUnverified") THEN
      RAISE EXCEPTION 'Administrative period requires a verified subscription';
    END IF;
    -- A non-finite administrative extension must continue an evidenced import.
    IF (NEW."deviceLimit" IS NULL OR NEW."deviceLimit" = 0) AND NOT EXISTS (
      SELECT 1 FROM "PeriodGrant" g JOIN "PanelObservation" e ON e.id = g."panelObservationId"
      WHERE g."subscriptionId" = NEW."subscriptionId" AND e.comparison IN
        ('PANEL_PROFILE_ADOPTED', 'PANEL_EXTENSION_OBSERVED', 'PANEL_EXPIRED_EXTENSION_OBSERVED')
        AND NEW.serial > g.serial AND NEW."initialAuthority" IS NULL
        AND g."deviceLimit" IS NOT DISTINCT FROM NEW."deviceLimit"
    ) THEN RAISE EXCEPTION 'Missing imported device policy'; END IF;
    RETURN NEW;
  END IF;
  IF NEW."panelObservationId" IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM "PanelObservation" e
      JOIN "DesiredAssignment" d ON d.id = e."assignmentId"
      JOIN "Subscription" s ON s.id = d."subscriptionId"
      JOIN "PanelBinding" b ON b."subscriptionId" = s.id AND b."panelInstance" = e."panelInstance"
      WHERE e.id = NEW."panelObservationId" AND s.id = NEW."subscriptionId"
        AND NOT s."legacyUnverified" AND b."remoteUserId" = e."remoteUserId"
        AND b."blockedReason" IS NULL AND e.status = 'ACTIVE'
        AND s.revision = d.revision AND e.revision = d.revision
        AND (b."confirmedRevision" = d.revision OR e.comparison = 'PANEL_EXPIRED_EXTENSION_OBSERVED')
        AND e."expiresAt" = NEW."endAt" AND e."deviceLimit" IS NOT DISTINCT FROM NEW."deviceLimit"
        AND NEW."startAt" >= NEW."createdAt"
        AND (
          (d.enabled AND e.comparison = 'PANEL_EXTENSION_OBSERVED'
            AND e."deviceLimit" IS NOT DISTINCT FROM d."deviceLimit" AND e.squads @> d."internalSquads" AND e.squads <@ d."internalSquads"
            AND NEW."startAt" >= d."expiresAt")
          OR (NOT d.enabled AND e.comparison = 'PANEL_EXPIRED_EXTENSION_OBSERVED'
            AND d.reason = 'PERIOD_BOUNDARY' AND EXISTS (
              SELECT 1 FROM "DesiredAssignment" prior WHERE prior."subscriptionId" = s.id
                AND prior.revision <= b."confirmedRevision" AND prior.enabled
                AND EXISTS (SELECT 1 FROM "PanelObservation" proof WHERE proof."assignmentId" = prior.id
                  AND proof."remoteUserId" = b."remoteUserId" AND proof.status = 'ACTIVE'
                  AND proof.comparison IN ('MATCHED', 'PANEL_EXTENSION_OBSERVED'))
                AND e."deviceLimit" IS NOT DISTINCT FROM prior."deviceLimit"
                AND e.squads @> prior."internalSquads" AND e.squads <@ prior."internalSquads"
            ))
          OR (NOT d.enabled AND e.comparison = 'PANEL_PROFILE_ADOPTED'
            AND d.reason = 'PANEL_ADOPTION_BASELINE' AND s."adoptedProfile"
            AND s."adoptedDeviceLimit" IS NOT DISTINCT FROM e."deviceLimit"
            AND e.squads @> s."adoptedSquads" AND e.squads <@ s."adoptedSquads")
        )
    ) THEN
      RAISE EXCEPTION 'Imported extension requires a matching bound panel observation';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW."incidentId" IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM "PeriodGrant" basis
      JOIN "Subscription" s ON s.id = basis."subscriptionId"
      WHERE basis.id = NEW."basisGrantId" AND s.id = NEW."subscriptionId" AND NOT s."legacyUnverified"
        AND basis."orderId" IS NOT NULL AND basis."allocationId" IS NOT NULL
        AND basis."deviceLimit" = NEW."deviceLimit" AND NEW."startAt" >= greatest(basis."startAt", COALESCE(basis."adminEndAt", basis."endAt"))
        AND NOT EXISTS (SELECT 1 FROM "Adjustment" a WHERE a."grantId" = basis.id)
    ) THEN
      RAISE EXCEPTION 'Compensation requires an eligible purchase in the same subscription';
    END IF;
    RETURN NEW;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM "OrderAllocation" a
    JOIN "Order" o ON o.id = a."orderId"
    JOIN "Subscription" s ON s.id = NEW."subscriptionId" AND s."userId" = o."userId"
    WHERE a.id = NEW."allocationId" AND a."orderId" = NEW."orderId"
      AND o."deviceLimit" = NEW."deviceLimit" AND NOT s."legacyUnverified"
  ) THEN
    RAISE EXCEPTION 'Period requires a matching allocation, subscription and snapshot';
  END IF;
  RETURN NEW;
END;
$$;

-- Reject old restricted workers before dispatch. Maintenance keeps its existing protocol.
CREATE OR REPLACE FUNCTION vpnshop_require_lease_writer() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."assignmentId" IS NOT NULL OR NEW."assignmentId" IS NOT NULL THEN
    IF (current_setting('vpnshop.fulfillment_writer', true) = 'revision-v2' OR
        (current_user <> 'mzt_worker' AND current_setting('vpnshop.fulfillment_writer', true) = 'revision-v1'))
       AND OLD."assignmentId" IS NOT DISTINCT FROM NEW."assignmentId" THEN RETURN NEW; END IF;
    RAISE EXCEPTION 'RUNNING revision requires revision lease protocol';
  END IF;
  IF current_database() <> 'vpnshop_suite' OR current_user <> 'vpnshop_suite'
     OR current_setting('vpnshop.fulfillment_writer', true) IS DISTINCT FROM 'lease-v1' THEN
    RAISE EXCEPTION 'RUNNING job requires fulfillment lease protocol v1 on the disposable database';
  END IF;
  RETURN NEW;
END;
$$;
COMMIT;
