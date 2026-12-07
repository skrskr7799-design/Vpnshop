import { formatInteger } from "@vpn/shared/format/number";
import { formatDuration } from "@vpn/shared/format/duration";

/** Keep the exact backend seconds; the human duration is supplemental only. */
export function describeWarningSeconds(value: unknown): string {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 30 || value > 86400) return "Нет данных";
  const hours = Math.floor(value / 3600), minutes = Math.floor(value % 3600 / 60), seconds = value % 60;
  const parts = [hours ? formatDuration(hours, "hour", "compact") : null, minutes ? formatDuration(minutes, "minute", "compact") : null, seconds ? formatDuration(seconds, "second", "compact") : null].filter(Boolean);
  return parts.join(" ") + " · " + formatInteger(value) + "\u00a0сек";
}
