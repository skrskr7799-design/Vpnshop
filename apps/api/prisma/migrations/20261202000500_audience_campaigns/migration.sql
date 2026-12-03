ALTER TABLE "AdminAudiencePreview" DROP CONSTRAINT "AdminAudiencePreview_recipients_check",
  ADD CONSTRAINT "AdminAudiencePreview_recipients_check"
    CHECK (jsonb_typeof("recipients") = 'array' AND jsonb_array_length("recipients") <= 5000);

CREATE TYPE "AudienceDelivery" AS ENUM ('PENDING', 'SENT', 'CHANGED', 'NO_CONSENT', 'AUTHORIZATION_REVOKED');

CREATE TABLE "AudienceCampaign" (
  "id" TEXT PRIMARY KEY,
  "actorId" TEXT NOT NULL,
  "segmentId" TEXT NOT NULL,
  "segmentRevision" INTEGER NOT NULL,
  "total" INTEGER NOT NULL,
  "marketing" BOOLEAN NOT NULL,
  "title" TEXT,
  "body" TEXT,
  "queuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completedAt" TIMESTAMP(3),
  CHECK ("total" BETWEEN 201 AND 5000),
  CHECK (("completedAt" IS NULL AND "title" IS NOT NULL AND "body" IS NOT NULL)
    OR ("completedAt" IS NOT NULL AND "title" IS NULL AND "body" IS NULL))
);

CREATE TABLE "AudienceCampaignRecipient" (
  "campaignId" TEXT NOT NULL REFERENCES "AudienceCampaign"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "userId" TEXT NOT NULL,
  "version" TIMESTAMP(3) NOT NULL,
  "status" "AudienceDelivery" NOT NULL DEFAULT 'PENDING',
  PRIMARY KEY ("campaignId", "userId")
);
CREATE INDEX "AudienceCampaign_completedAt_queuedAt_id_idx" ON "AudienceCampaign"("completedAt", "queuedAt", "id");
CREATE INDEX "AudienceCampaignRecipient_campaignId_status_userId_idx" ON "AudienceCampaignRecipient"("campaignId", "status", "userId");

CREATE FUNCTION mzt_lock_notice_recipient(recipient_id text)
RETURNS TABLE ("marketingNoticesOptIn" boolean, "updatedAt" timestamp without time zone)
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT "marketingNoticesOptIn", "updatedAt" FROM public."User"
    WHERE id = recipient_id AND role = 'USER' AND status = 'ACTIVE'
      AND NOT "activationRequired" AND NOT "mztNameRequired" FOR UPDATE;
$$;
REVOKE EXECUTE ON FUNCTION mzt_lock_notice_recipient(text) FROM PUBLIC;
