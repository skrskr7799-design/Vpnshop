ALTER TABLE "User" ADD COLUMN "marketingNoticesOptIn" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "CustomerNotice" ADD COLUMN "marketing" BOOLEAN NOT NULL DEFAULT false;
CREATE TYPE "CustomerSegmentKind" AS ENUM ('ALL', 'RECENT', 'DORMANT', 'EXPIRING');
CREATE TABLE "CustomerSegment" (
  "id" TEXT PRIMARY KEY,
  "name" TEXT NOT NULL UNIQUE,
  "kind" "CustomerSegmentKind" NOT NULL,
  "archived" BOOLEAN NOT NULL DEFAULT false,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "CustomerSegment_createdAt_id_idx" ON "CustomerSegment"("createdAt","id");
CREATE TABLE "AdminAudiencePreview" (
  "id" TEXT PRIMARY KEY,
  "actorId" TEXT NOT NULL UNIQUE,
  "segmentId" TEXT NOT NULL,
  "segmentRevision" INTEGER NOT NULL,
  "effectHash" TEXT NOT NULL,
  "recipients" JSONB NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "consumedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (jsonb_typeof("recipients") = 'array' AND jsonb_array_length("recipients") <= 200)
);
