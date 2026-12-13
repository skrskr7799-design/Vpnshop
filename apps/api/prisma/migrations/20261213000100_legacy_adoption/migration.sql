-- NULL preserves the exact marker contract of all previously bound rows.
ALTER TABLE "PanelBinding" ADD COLUMN "legacyCreatedAt" TIMESTAMP(3),
  ADD CONSTRAINT legacy_binding_proof CHECK ("legacyCreatedAt" IS NULL OR
    ("remoteUserId" IS NOT NULL AND "remoteUserId" > 0 AND NOT "createDispatched"
      AND marker ~ '^legacy:v1:[0-9a-f]{64}$'));
ALTER TABLE "AdminOperationalSettings" ADD COLUMN "legacyAdoption" JSONB;

-- Extend the existing immutable identity tuple. Legacy imports only INSERT.
CREATE OR REPLACE FUNCTION vpnshop_protect_panel_binding() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF ROW(OLD."subscriptionId", OLD."panelInstance", OLD.origin, OLD."legacyCreatedAt")
     IS DISTINCT FROM ROW(NEW."subscriptionId", NEW."panelInstance", NEW.origin, NEW."legacyCreatedAt")
     OR (ROW(OLD.username, OLD.marker) IS DISTINCT FROM ROW(NEW.username, NEW.marker)
         AND (OLD."remoteUserId" IS NOT NULL OR OLD."createDispatched"))
     OR (OLD."createDispatched" AND NOT NEW."createDispatched")
     OR (OLD."remoteUserId" IS NOT NULL AND OLD."remoteUserId" IS DISTINCT FROM NEW."remoteUserId")
     OR (OLD."confirmedRevision" IS NOT NULL AND COALESCE(NEW."confirmedRevision", 0) < OLD."confirmedRevision")
  THEN RAISE EXCEPTION 'Panel binding identity and confirmation order are immutable'; END IF;
  RETURN NEW;
END;
$$;
