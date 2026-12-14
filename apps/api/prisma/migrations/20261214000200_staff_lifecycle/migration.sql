BEGIN;
SET LOCAL TIME ZONE 'UTC';
ALTER TABLE "StaffCredential" ADD COLUMN "archivedAt" TIMESTAMP(3),
  ADD CONSTRAINT "StaffCredential_archive" CHECK ("archivedAt" IS NULL OR "deactivatedAt" IS NOT NULL);
ALTER TABLE "StaffInvite" ADD COLUMN "revokedAt" TIMESTAMP(3), ADD COLUMN "revocationReason" TEXT,
  ADD CONSTRAINT "StaffInvite_revocation" CHECK (
    ("revokedAt" IS NULL) = ("revocationReason" IS NULL) AND
    ("revokedAt" IS NULL OR ("consumedAt" IS NULL AND "expiresAt" <= "revokedAt" AND
      "revocationReason" IN ('REVOKED','REPLACED','ISSUER_INVALIDATED','MIGRATION'))));
ALTER TABLE "StaffReset" ADD COLUMN "requesterVersion" INTEGER, ADD COLUMN "canceledAt" TIMESTAMP(3), ADD COLUMN "cancellationReason" TEXT,
  ADD CONSTRAINT "StaffReset_cancellation" CHECK (
    ("canceledAt" IS NULL) = ("cancellationReason" IS NULL) AND
    ("canceledAt" IS NULL OR ("approvedBy" IS NULL AND "expiresAt" <= "canceledAt" AND
      "cancellationReason" IN ('CANCELED','LIFECYCLE','MIGRATION'))));
UPDATE "StaffInvite" SET "expiresAt" = CURRENT_TIMESTAMP, "revokedAt" = CURRENT_TIMESTAMP, "revocationReason" = 'MIGRATION'
WHERE "consumedAt" IS NULL AND "expiresAt" > CURRENT_TIMESTAMP;
UPDATE "StaffReset" SET "expiresAt" = CURRENT_TIMESTAMP, "canceledAt" = CURRENT_TIMESTAMP, "cancellationReason" = 'MIGRATION'
WHERE "approvedBy" IS NULL AND "expiresAt" > CURRENT_TIMESTAMP AND "requesterVersion" IS NULL;
-- Pre-upgrade deactivation did not permanently retire keys or clear open assignments.
UPDATE "PasskeyCredential" SET "revokedAt" = CURRENT_TIMESTAMP WHERE realm = 'STAFF' AND "revokedAt" IS NULL
AND "userId" IN (SELECT "userId" FROM "StaffCredential" WHERE "deactivatedAt" IS NOT NULL);
UPDATE "SupportCase" SET "assigneeId" = NULL, "updatedAt" = GREATEST(CURRENT_TIMESTAMP AT TIME ZONE 'UTC', "updatedAt" + interval '1 millisecond')
WHERE status IN ('OPEN','IN_PROGRESS','WAITING_CUSTOMER') AND "assigneeId" IN
 (SELECT "userId" FROM "StaffCredential" WHERE "deactivatedAt" IS NOT NULL);
COMMIT;
