ALTER TABLE "PeriodGrant" ADD COLUMN "panelObservationId" TEXT,
  ADD CONSTRAINT "PeriodGrant_panelObservationId_fkey"
    FOREIGN KEY ("panelObservationId") REFERENCES "PanelObservation"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  DROP CONSTRAINT "PeriodGrant_provenance",
  ADD CONSTRAINT "PeriodGrant_provenance" CHECK (
    ("orderId" IS NOT NULL AND "allocationId" IS NOT NULL AND num_nonnulls("incidentId","basisGrantId","compensationReason","panelObservationId") = 0)
    OR ("orderId" IS NULL AND "allocationId" IS NULL AND "panelObservationId" IS NULL
      AND num_nonnulls("incidentId","basisGrantId","compensationReason") = 3)
    OR ("panelObservationId" IS NOT NULL AND num_nonnulls("orderId","allocationId","incidentId","basisGrantId","compensationReason") = 0)
  );
CREATE UNIQUE INDEX "PeriodGrant_panelObservationId_key" ON "PeriodGrant"("panelObservationId");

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
        AND b."blockedReason" IS NULL AND d.enabled AND e.status = 'ACTIVE'
        AND b."confirmedRevision" = d.revision AND e.revision = d.revision
        AND e.comparison = 'PANEL_EXTENSION_OBSERVED'
        AND e."expiresAt" = NEW."endAt" AND e."deviceLimit" = NEW."deviceLimit"
        AND e."deviceLimit" = d."deviceLimit" AND e.squads @> d."internalSquads" AND e.squads <@ d."internalSquads"
        AND NEW."startAt" >= d."expiresAt" AND NEW."startAt" >= NEW."createdAt"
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
