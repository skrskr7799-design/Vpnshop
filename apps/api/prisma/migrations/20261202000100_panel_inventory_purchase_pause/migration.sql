ALTER TABLE "PanelInventory" ADD COLUMN "purchasePauseUntil" TIMESTAMP(3);
CREATE INDEX "PanelInventory_purchasePauseUntil_idx" ON "PanelInventory"("purchasePauseUntil");
