ALTER TABLE "WorkerHeartbeat" ADD COLUMN "readyChangedAt" TIMESTAMP(3);
CREATE TABLE "StaffOperationalRead" (
    "readerId" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "readAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "StaffOperationalRead_pkey" PRIMARY KEY ("readerId", "eventId"),
    CONSTRAINT "StaffOperationalRead_readerId_fkey" FOREIGN KEY ("readerId") REFERENCES "User"(id) ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "StaffOperationalRead_readerId_readAt_idx" ON "StaffOperationalRead" ("readerId", "readAt");
