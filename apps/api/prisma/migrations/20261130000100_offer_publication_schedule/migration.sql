CREATE TYPE "OfferPublicationStatus" AS ENUM ('SCHEDULED', 'PUBLISHED', 'CANCELED', 'SUPERSEDED');

CREATE TABLE "OfferPublication" (
  "id" TEXT PRIMARY KEY,
  "planId" TEXT NOT NULL REFERENCES "Plan"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "planRevision" INTEGER NOT NULL,
  "actorId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "deviceLimit" INTEGER NOT NULL,
  "durationMonths" INTEGER NOT NULL,
  "currency" "Currency" NOT NULL,
  "amountMinor" INTEGER NOT NULL,
  "dueAt" TIMESTAMP(3) NOT NULL,
  "status" "OfferPublicationStatus" NOT NULL DEFAULT 'SCHEDULED',
  "offerVersionId" TEXT,
  "finishedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OfferPublication_terms" CHECK (
    char_length("name") BETWEEN 1 AND 80 AND "deviceLimit" BETWEEN 1 AND 100
    AND "durationMonths" IN (1,3,6) AND "amountMinor" BETWEEN 1 AND 100000000
  )
);
CREATE INDEX "OfferPublication_status_dueAt_idx" ON "OfferPublication"("status", "dueAt");
CREATE INDEX "OfferPublication_planId_createdAt_idx" ON "OfferPublication"("planId", "createdAt");
CREATE UNIQUE INDEX "OfferPublication_one_pending" ON "OfferPublication"("planId") WHERE "status" = 'SCHEDULED';
