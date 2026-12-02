ALTER TABLE "AuthIdentity" ADD COLUMN "passwordRecoveryRequired" BOOLEAN NOT NULL DEFAULT FALSE;
-- Retire legacy customer credentials without promoting a known initial password.
UPDATE "AuthIdentity"
SET "passwordHash" = NULL, "passwordRecoveryRequired" = TRUE
WHERE provider = 'EMAIL' AND "temporaryPasswordExpiresAt" IS NOT NULL;
ALTER TABLE "AuthIdentity" ADD CONSTRAINT "AuthIdentity_recovery_credential"
  CHECK (NOT "passwordRecoveryRequired" OR (provider = 'EMAIL' AND "passwordHash" IS NULL));
ALTER TABLE "AuthIdentity" DROP COLUMN "temporaryPasswordExpiresAt";
