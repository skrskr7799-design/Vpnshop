-- Absence of a settings row and every pre-existing installation remain strict.
ALTER TABLE "AdminOperationalSettings"
  ADD COLUMN "allowActivationWithoutReference" BOOLEAN NOT NULL DEFAULT FALSE;
