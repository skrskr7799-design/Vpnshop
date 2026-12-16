import { formatInstant, instantDayKey, instantOffsetLabel, type InstantRole } from "@vpn/shared/format/temporal";
import { formatInteger } from "@vpn/shared/format/number";

/** Explicit record fields. Do not infer a timestamp from arbitrary user text. */
const timeFields = new Set([
  "createdAt", "updatedAt", "providerTime", "receivedAt", "publishedAt", "withdrawnAt",
  "lastUsedAt", "leaseUntil", "nextAttemptAt", "expiresAt", "observedAt", "startAt", "endAt",
  "effectiveEndAt", "endsAt", "panelExpiresAt", "paidEndsAt", "localEndAt",
  "resultEndsAt", "purchasePauseUntil", "dueAt", "nextCheckAt", "nextBoundaryAt",
  "lastSessionAt", "lastActivityAt", "idleExpiresAt", "verifiedAt", "readAt", "lastLoginAt", "temporaryUntil",
  "blockedAt", "lastSeenAt", "revokedAt", "asOf", "queuedAt", "registeredAt",
  "confirmedAt", "snapshottedAt", "paidAt", "fulfilledAt", "effectiveAt", "releasedAt", "finishedAt",
]);
export const isRecordTimeField = (key: string) => timeFields.has(key);

/** Record labels are deliberately clean; zone information lives in the shell. */
export function adminTime(value: unknown, role: InstantRole = "audit", timeZone?: string): string {
  return typeof value === "string" ? formatInstant(value, role, timeZone) ?? "—" : "—";
}

/** The offset shown in the shell describes the supplied reference instant, not all historical records. */
export function adminTimeContext(reference: string, timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone) {
  return { zone: timeZone, offset: instantOffsetLabel(reference, timeZone) };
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
