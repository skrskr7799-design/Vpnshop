import { formatInstant, instantDayKey, instantOffsetLabel, type InstantRole } from "@vpn/shared/format/temporal";
import { formatInteger } from "@vpn/shared/format/number";

/** Explicit record fields. Do not infer a timestamp from arbitrary user text. */
const timeFields = new Set([
  "createdAt", "updatedAt", "providerTime", "receivedAt", "publishedAt", "withdrawnAt",
  "leaseUntil", "nextAttemptAt", "expiresAt", "observedAt", "startAt", "endAt",
  "effectiveEndAt", "endsAt", "panelExpiresAt", "paidEndsAt", "localEndAt",
  "resultEndsAt", "purchasePauseUntil", "dueAt", "nextCheckAt", "nextBoundaryAt",
  "lastSessionAt", "verifiedAt", "readAt", "lastLoginAt", "temporaryUntil",
  "blockedAt", "lastSeenAt", "revokedAt", "asOf", "queuedAt", "registeredAt",
  "confirmedAt", "snapshottedAt", "paidAt", "fulfilledAt", "effectiveAt",
]);
export const isRecordTimeField = (key: string) => timeFields.has(key);

export function adminTime(value: unknown, role: InstantRole = "audit", withOffset = false, timeZone?: string): string {
  if (typeof value !== "string") return "—";
  const label = formatInstant(value, role, timeZone);
  if (label === null) return "—";
  const offset = withOffset ? instantOffsetLabel(value, timeZone) : null;
  return offset ? label + " · " + offset : label;
}
export function adminDayKey(value: unknown, timeZone?: string): string | null {
  return typeof value === "string" ? instantDayKey(value, timeZone) : null;
}

/** Integer metrics are exact; preserve existing decimal metric presentation.
 * Unsafe integers and non-finite numbers are not presented as known counts. */
export function adminNumber(value: number): string {
  if (!Number.isFinite(value)) return "—";
  return Number.isInteger(value) ? formatInteger(value) ?? "—" : value.toLocaleString("ru-RU");
}
