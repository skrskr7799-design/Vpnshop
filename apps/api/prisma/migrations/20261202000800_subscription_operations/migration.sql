ALTER TABLE "Subscription" ADD COLUMN "adminDeviceLimit" INTEGER CHECK ("adminDeviceLimit" > 0),
  ADD COLUMN "adminShortenRevision" INTEGER CHECK ("adminShortenRevision" > 0),
  ADD COLUMN "adminShortenAt" TIMESTAMP(3),
  ADD COLUMN "adoptedSquads" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "PanelInventoryFinding" ADD COLUMN "adoptionPreview" JSONB, ADD COLUMN "adoptionApproval" TEXT;

ALTER TABLE "PeriodGrant" ADD COLUMN "adminEndAt" TIMESTAMP(3), ADD COLUMN "adminCommandId" TEXT,
  ADD CHECK ("adminEndAt" <= "endAt"),
  DROP CONSTRAINT "PeriodGrant_subscriptionId_tsrange_excl",
  DROP CONSTRAINT "PeriodGrant_provenance",
  ADD CONSTRAINT "PeriodGrant_effective_no_overlap"
    EXCLUDE USING gist ("subscriptionId" WITH =,
      tsrange("startAt", greatest("startAt", COALESCE("adminEndAt", "endAt")), '[)') WITH &&),
  ADD CONSTRAINT "PeriodGrant_provenance" CHECK (
    ("orderId" IS NOT NULL AND "allocationId" IS NOT NULL
      AND num_nonnulls("incidentId","basisGrantId","compensationReason","panelObservationId","adminCommandId") = 0)
    OR ("orderId" IS NULL AND "allocationId" IS NULL AND (
      (num_nonnulls("incidentId","basisGrantId","compensationReason") = 3 AND num_nonnulls("panelObservationId","adminCommandId") = 0)
      OR (num_nonnulls("incidentId","basisGrantId","compensationReason") = 0 AND num_nonnulls("panelObservationId","adminCommandId") = 1))));
CREATE UNIQUE INDEX "PeriodGrant_adminCommandId_key" ON "PeriodGrant"("adminCommandId");

CREATE FUNCTION vpnshop_protect_period() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF (to_jsonb(NEW) - 'adminEndAt') = (to_jsonb(OLD) - 'adminEndAt')
       AND NEW."adminEndAt" <= COALESCE(OLD."adminEndAt", OLD."endAt") THEN
      RETURN NEW;
    END IF;
  END IF;
  RAISE EXCEPTION 'Financial period history is immutable';
END;
$$;
DROP TRIGGER freeze_period ON "PeriodGrant";
CREATE TRIGGER freeze_period BEFORE UPDATE OR DELETE ON "PeriodGrant"
FOR EACH ROW EXECUTE FUNCTION vpnshop_protect_period();

CREATE OR REPLACE FUNCTION vpnshop_protect_panel_binding() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF ROW(OLD."subscriptionId", OLD."panelInstance", OLD.origin)
     IS DISTINCT FROM ROW(NEW."subscriptionId", NEW."panelInstance", NEW.origin)
     OR (ROW(OLD.username, OLD.marker) IS DISTINCT FROM ROW(NEW.username, NEW.marker)
         AND (OLD."remoteUserId" IS NOT NULL OR OLD."createDispatched"))
     OR (OLD."createDispatched" AND NOT NEW."createDispatched")
     OR (OLD."remoteUserId" IS NOT NULL AND OLD."remoteUserId" IS DISTINCT FROM NEW."remoteUserId")
     OR (OLD."confirmedRevision" IS NOT NULL AND COALESCE(NEW."confirmedRevision", 0) < OLD."confirmedRevision")
  THEN RAISE EXCEPTION 'Panel binding identity and confirmation order are immutable'; END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION vpnshop_validate_period() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."adminCommandId" IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM "Subscription" s WHERE s.id = NEW."subscriptionId" AND NOT s."legacyUnverified") THEN
      RAISE EXCEPTION 'Administrative period requires a verified subscription';
    END IF;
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
        AND e."expiresAt" = NEW."endAt" AND e."deviceLimit" = NEW."deviceLimit"
        AND NEW."startAt" >= NEW."createdAt"
        AND (
          (d.enabled AND e.comparison = 'PANEL_EXTENSION_OBSERVED'
            AND e."deviceLimit" = d."deviceLimit" AND e.squads @> d."internalSquads" AND e.squads <@ d."internalSquads"
            AND NEW."startAt" >= d."expiresAt")
          OR (NOT d.enabled AND e.comparison = 'PANEL_EXPIRED_EXTENSION_OBSERVED'
            AND d.reason = 'PERIOD_BOUNDARY' AND EXISTS (
              SELECT 1 FROM "DesiredAssignment" prior WHERE prior."subscriptionId" = s.id
                AND prior.revision <= b."confirmedRevision" AND prior.enabled
                AND EXISTS (SELECT 1 FROM "PanelObservation" proof WHERE proof."assignmentId" = prior.id
                  AND proof."remoteUserId" = b."remoteUserId" AND proof.status = 'ACTIVE'
                  AND proof.comparison IN ('MATCHED', 'PANEL_EXTENSION_OBSERVED'))
                AND e."deviceLimit" = prior."deviceLimit"
                AND e.squads @> prior."internalSquads" AND e.squads <@ prior."internalSquads"
            ))
          OR (NOT d.enabled AND e.comparison = 'PANEL_PROFILE_ADOPTED'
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
