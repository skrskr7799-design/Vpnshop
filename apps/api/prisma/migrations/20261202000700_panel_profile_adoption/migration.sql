ALTER TABLE "PanelInventoryFinding"
  ADD COLUMN "adoptionState" TEXT CHECK ("adoptionState" IN ('QUEUED','ADOPTED','REVIEW')),
  ADD COLUMN "adoptionActorId" TEXT,
  ADD COLUMN "adoptionLeaseId" TEXT,
  ADD COLUMN "adoptionLeaseUntil" TIMESTAMP(3),
  ADD COLUMN "adoptionCode" TEXT;
CREATE INDEX "PanelInventoryFinding_adoptionState_adoptionLeaseUntil_idx"
  ON "PanelInventoryFinding" ("adoptionState", "adoptionLeaseUntil");

CREATE FUNCTION mzt_lock_panel_profile_owner(customer_id text) RETURNS boolean
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT EXISTS (SELECT FROM public."User"
    WHERE id = customer_id AND role = 'USER' AND status = 'ACTIVE'
      AND NOT "activationRequired" AND NOT "mztNameRequired" AND "remnawaveUserId" IS NULL FOR UPDATE);
$$;
REVOKE EXECUTE ON FUNCTION mzt_lock_panel_profile_owner(text) FROM PUBLIC;

CREATE OR REPLACE FUNCTION vpnshop_validate_period() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."panelObservationId" IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM "PanelObservation" e
      JOIN "DesiredAssignment" d ON d.id = e."assignmentId"
      JOIN "Subscription" s ON s.id = d."subscriptionId"
      JOIN "PanelBinding" b ON b."subscriptionId" = s.id AND b."panelInstance" = e."panelInstance"
      WHERE e.id = NEW."panelObservationId" AND s.id = NEW."subscriptionId"
        AND NOT s."legacyUnverified" AND b."remoteUserId" = e."remoteUserId"
        AND b."blockedReason" IS NULL AND e.status = 'ACTIVE'
        AND s.revision = d.revision AND b."confirmedRevision" = d.revision AND e.revision = d.revision
        AND e."expiresAt" = NEW."endAt" AND e."deviceLimit" = NEW."deviceLimit"
        AND NEW."startAt" >= NEW."createdAt"
        AND (
          (d.enabled AND e.comparison = 'PANEL_EXTENSION_OBSERVED'
            AND e."deviceLimit" = d."deviceLimit" AND e.squads @> d."internalSquads" AND e.squads <@ d."internalSquads"
            AND NEW."startAt" >= d."expiresAt")
          OR (NOT d.enabled AND e.comparison = 'PANEL_PROFILE_ADOPTED' AND NEW.serial = 1
            AND d.reason = 'PANEL_ADOPTION_BASELINE' AND cardinality(e.squads) > 0)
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
        AND basis."deviceLimit" = NEW."deviceLimit" AND NEW."startAt" >= basis."endAt"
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
