ALTER TABLE "User" ADD COLUMN "panelRotationUses" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "User" ADD CONSTRAINT "User_panelRotationUses_check" CHECK ("panelRotationUses" BETWEEN 0 AND 2);

CREATE TYPE "PanelAccessKind" AS ENUM ('ROTATE', 'UNLINK_ONE', 'UNLINK_ALL');
CREATE TYPE "PanelAccessStatus" AS ENUM ('QUEUED', 'DISPATCHED', 'REVIEW', 'CONFIRMED', 'CANCELED');

CREATE TABLE "PanelAccessAction" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "requestKey" TEXT NOT NULL,
  "kind" "PanelAccessKind" NOT NULL,
  "status" "PanelAccessStatus" NOT NULL DEFAULT 'QUEUED',
  "customerRequested" BOOLEAN NOT NULL,
  "selector" TEXT,
  "subscriptionId" TEXT NOT NULL,
  "revision" INTEGER NOT NULL,
  "targetHash" TEXT NOT NULL,
  "replacementHash" TEXT,
  "checkAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);

CREATE UNIQUE INDEX "PanelAccessAction_userId_requestKey_key" ON "PanelAccessAction" ("userId", "requestKey");
CREATE UNIQUE INDEX "PanelAccessAction_one_active_per_user" ON "PanelAccessAction" ("userId")
  WHERE "status" IN ('QUEUED', 'DISPATCHED', 'REVIEW');
CREATE INDEX "PanelAccessAction_status_checkAt_idx" ON "PanelAccessAction" ("status", "checkAt");
CREATE INDEX "PanelAccessAction_userId_createdAt_idx" ON "PanelAccessAction" ("userId", "createdAt");
