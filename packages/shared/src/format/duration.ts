import { formatInteger, parseDisplayInteger, type IntegerValue } from "./number";
import { formatCount } from "./language";
import { parseDisplayInstant } from "./temporal";

export type DurationUnit = "day" | "month" | "hour" | "minute" | "second";
const shortUnits: Record<DurationUnit, string> = { day: "дн.", month: "мес.", hour: "ч", minute: "мин", second: "с" };

/** Units are explicit: calendar months are not converted into fixed days. */
export function formatDuration(value: IntegerValue | null | undefined, unit: DurationUnit, style: "full" | "compact" = "full"): string | null {
  const count = parseDisplayInteger(value);
  if (count === null || count < 0n) return null;
  return style === "full" ? formatCount(count, unit) : formatInteger(count) + "\u00a0" + shortUnits[unit];
}

/** Display-only ceil of remaining 24-hour intervals. Caller must choose a trusted
 * reference clock explicitly. Not wired to the protected dashboard chronograph. */
export function remaining24HourDays(end: string | null | undefined, reference: string | null | undefined): number | null {
  const until = parseDisplayInstant(end), now = parseDisplayInstant(reference);
  return until === null || now === null ? null : Math.max(0, Math.ceil((until - now) / 86_400_000));
}


/** Whole-second countdown, not a calendar duration or entitlement decision.
 * Preserve the established compact day/clock representation. */
export function formatCountdownSeconds(seconds: number): string | null {
  if (!Number.isFinite(seconds) || seconds < 0) return null;
  const n = Math.floor(seconds), day = Math.floor(n / 86400);
  const pad = (v: number) => String(v).padStart(2, "0");
  return day + " д " + pad(Math.floor(n % 86400 / 3600)) + ":" +
    pad(Math.floor(n % 3600 / 60)) + ":" + pad(n % 60);
}
