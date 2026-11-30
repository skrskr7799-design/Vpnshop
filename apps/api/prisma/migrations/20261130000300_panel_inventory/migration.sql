CREATE TYPE "PanelInventoryStatus" AS ENUM ('QUEUED', 'RUNNING', 'COMPLETED', 'CANCELED', 'FAILED');

CREATE TABLE "PanelInventory" (
  "id" TEXT PRIMARY KEY,
  "panelInstance" TEXT NOT NULL,
  "panelOrigin" TEXT NOT NULL,
  "status" "PanelInventoryStatus" NOT NULL DEFAULT 'QUEUED',
  "offset" INTEGER NOT NULL DEFAULT 0,
  "expectedTotal" INTEGER,
  "lastRemoteId" BIGINT,
  "matched" INTEGER NOT NULL DEFAULT 0,
  "unbound" INTEGER NOT NULL DEFAULT 0,
  "conflicts" INTEGER NOT NULL DEFAULT 0,
  "dueAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "leaseId" TEXT,
  "leaseUntil" TIMESTAMP(3),
  "failures" INTEGER NOT NULL DEFAULT 0,
  "errorCode" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finishedAt" TIMESTAMP(3)
);
CREATE UNIQUE INDEX "PanelInventory_one_running" ON "PanelInventory" ("panelInstance")
  WHERE "status" IN ('QUEUED', 'RUNNING');
CREATE INDEX "PanelInventory_createdAt_id_idx" ON "PanelInventory"("createdAt","id");

CREATE TABLE "PanelInventoryFinding" (
  "id" TEXT PRIMARY KEY,
  "inventoryId" TEXT NOT NULL REFERENCES "PanelInventory"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "remoteUserId" BIGINT NOT NULL,
  "userId" TEXT,
  "code" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "PanelInventoryFinding_inventoryId_remoteUserId_key" ON "PanelInventoryFinding" ("inventoryId","remoteUserId");
CREATE INDEX "PanelInventoryFinding_inventoryId_createdAt_idx" ON "PanelInventoryFinding" ("inventoryId","createdAt");
