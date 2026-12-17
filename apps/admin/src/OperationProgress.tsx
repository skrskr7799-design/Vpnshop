import { ProcessingProgress, processingFraction } from "@vpn/ui/progress";
import "@vpn/ui/progress/style.css";
import { StatusView } from "@vpn/ui/status";
import { lookupStatus } from "@vpn/ui/status/core";
import { panelInventory } from "@vpn/ui/status/registry/inventory";
import { adminNumber } from "./format-presentation";
import { campaignProcessingState, inventoryScanCounts, operationCount } from "./operations-presentation";

/** A measured scan fraction is not an adoption or resolution result. */
export function InventoryScanProgress({ row, showStatus = false }: { row: { offset?: unknown; expectedTotal?: unknown; status?: unknown }; showStatus?: boolean }) {
  const {value:checked,total} = inventoryScanCounts(row.offset,row.expectedTotal);
  const measured = processingFraction(checked,total) !== null;
  return <ProcessingProgress label="Прогресс сверки" value={checked} total={total}
    summary={<>Проверено {checked === null ? "—" : adminNumber(checked)}{measured && total !== null ? " из " + adminNumber(total) : ""}</>}
    status={showStatus ? <StatusView presentation={lookupStatus(panelInventory,row.status,"admin")} mode="compact"/> : undefined}/>;
}
export function CampaignProcessingProgress({ row }: { row: { processed?: unknown; total?: unknown; completedAt?: unknown } }) {
  const value = operationCount(row.processed), total = operationCount(row.total);
  return <ProcessingProgress label="Обработка получателей" value={value} total={total}
    summary={(value === null ? "—" : adminNumber(value)) + " из " + (total === null ? "—" : adminNumber(total))}
    status={campaignProcessingState(row.completedAt)}/>;
}
