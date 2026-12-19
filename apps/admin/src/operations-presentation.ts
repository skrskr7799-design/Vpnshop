import { parseDisplayInstant } from "@vpn/shared/format/temporal";
import { formatInteger } from "@vpn/shared/format/number";
import { formatDuration } from "@vpn/shared/format/duration";

/** Keep the exact backend seconds; the human duration is supplemental only. */
export function describeWarningSeconds(value: unknown): string {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 30 || value > 86400) return "Нет данных";
  const hours = Math.floor(value / 3600), minutes = Math.floor(value % 3600 / 60), seconds = value % 60;
  const parts = [hours ? formatDuration(hours, "hour", "compact") : null, minutes ? formatDuration(minutes, "minute", "compact") : null, seconds ? formatDuration(seconds, "second", "compact") : null].filter(Boolean);
  return parts.join(" ") + " · " + formatInteger(value) + "\u00a0сек";
}

/** Reviewed read projection only. Never compute the resulting rights or approval locally. */
export type AdoptionPreview = {
  approval: string; resolvable: boolean; panelExpiresAt: string;
  paidEndsAt: string | null; localEndAt: string | null; resultEndsAt: string; deviceLimit: number | null;
};
export function adoptionPreview(value: unknown): AdoptionPreview | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const instant = (v: unknown): v is string => typeof v === "string" && parseDisplayInstant(v) !== null;
  if (typeof row.approval !== "string" || !/^[a-f0-9]{64}$/.test(row.approval) || typeof row.resolvable !== "boolean" ||
      !instant(row.panelExpiresAt) || !instant(row.resultEndsAt) ||
      (row.paidEndsAt !== null && !instant(row.paidEndsAt)) || (row.localEndAt !== null && !instant(row.localEndAt)) ||
      (row.deviceLimit !== null && (typeof row.deviceLimit !== "number" || !Number.isSafeInteger(row.deviceLimit) || row.deviceLimit < 0))) return null;
  return {approval:row.approval,resolvable:row.resolvable,panelExpiresAt:row.panelExpiresAt,
    paidEndsAt:row.paidEndsAt,localEndAt:row.localEndAt,resultEndsAt:row.resultEndsAt,deviceLimit:row.deviceLimit};
}

/** Read projection only: absent, malformed or obsolete revision evidence cannot authorize a recheck trigger. */
export function canRecheckJobRevision(revision: unknown, currentRevision: unknown): boolean {
  return typeof revision === "number" && Number.isSafeInteger(revision) && revision >= 0 && currentRevision === revision;
}

/** No count, elapsed time or successful completion is inferred from missing data. */
export function operationCount(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}
export function inventoryScanCounts(offset: unknown, expectedTotal: unknown) {
  const total = typeof expectedTotal === "string" && /^\d+$/.test(expectedTotal.trim()) ? Number(expectedTotal) : expectedTotal;
  return { value: operationCount(offset), total: operationCount(total) };
}
export function campaignProcessingState(completedAt: unknown): string {
  return typeof completedAt === "string" && parseDisplayInstant(completedAt) !== null ? "Завершена" :
    completedAt === null ? "В обработке" : "Состояние неизвестно";
}

export type OperationTarget = { kind: "inventory" | "campaign"; id: string };
export type OperationObservation = { items?: (Record<string, unknown> & {id:string})[]; processed?: number; total?: number; completedAt?: string | null };
/** Reuse the source page's exact cache identity. Never substitute a different run. */
export function operationWatchPath(target: OperationTarget) {
  return target.kind === "inventory" ? "/operations/inventory" : "/segments/campaign/" + encodeURIComponent(target.id);
}
export function watchedInventory(target: OperationTarget, observation: OperationObservation | undefined) {
  return target.kind === "inventory" ? observation?.items?.find(row => row.id === target.id) : undefined;
}
export function operationWatchInterval(target: OperationTarget | null, observation: OperationObservation | undefined, denied: boolean): number | false {
  if (!target || denied) return false;
  if (target.kind === "campaign") return campaignProcessingState(observation?.completedAt) === "Завершена" ? false : 4000;
  const row = watchedInventory(target, observation);
  return row && ["COMPLETED","CANCELED","FAILED"].includes(String(row.status)) ? false : 5000;
}
