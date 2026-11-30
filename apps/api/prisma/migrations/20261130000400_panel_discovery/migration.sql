ALTER TABLE "PanelInventory" ADD COLUMN "discoveryTag" TEXT;
CREATE INDEX "PanelInventoryFinding_inventoryId_userId_idx" ON "PanelInventoryFinding"("inventoryId","userId");
CREATE INDEX "SessionFamily_createdAt_idx" ON "SessionFamily"("createdAt");
CREATE INDEX "AuthIdentity_verifiedAt_idx" ON "AuthIdentity"("verifiedAt");
CREATE INDEX "User_emailVerifiedAt_idx" ON "User"("emailVerifiedAt");
