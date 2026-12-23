/** Format explicit instants in the browser's local timezone unless one is supplied.
 * No implicit parsing of date-only or timezone-less strings. */
export type InstantRole = "record" | "audit" | "compact" | "day" | "date" | "clock" | "clock-seconds";
type TemporalValue = string | null | undefined;

function validCalendarDate(year: number, month: number, day: number): boolean {
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const lengths = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return year >= 1 && month >= 1 && month <= 12 && day >= 1 && day <= (lengths[month - 1] ?? 0);
}

/** Millisecond precision for display/countdown only; the original API string stays intact. */
export function parseDisplayInstant(value: TemporalValue): number | null {
  if (typeof value !== "string") return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,9})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(value);
  if (!match || !validCalendarDate(Number(match[1]), Number(match[2]), Number(match[3]))) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

const roles: Record<InstantRole, Intl.DateTimeFormatOptions> = {
  record: { dateStyle: "medium", timeStyle: "short" },
  audit: { dateStyle: "medium", timeStyle: "medium" },
  compact: { dateStyle: "short", timeStyle: "short" },
  day: { dateStyle: "long" },
  date: { day: "2-digit", month: "2-digit", year: "numeric" },
  clock: { hour: "2-digit", minute: "2-digit", hourCycle: "h23" },
  "clock-seconds": { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" },
};

export function formatInstant(value: TemporalValue, role: InstantRole = "record", timeZone?: string): string | null {
  const ms = parseDisplayInstant(value);
  if (ms === null) return null;
  try {
    return new Intl.DateTimeFormat("ru-RU", { ...roles[role], timeZone }).format(ms);
  } catch {
    return null;
  }
}

/** Calendar dates are not instants; never move them to the previous/next day. */
export function formatCalendarDate(value: TemporalValue, role: "day" | "date" = "day"): string | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  return formatInstant(value + "T00:00:00Z", role, "UTC");
}

/** Stable Gregorian grouping key, independent of translated date labels. */
export function instantDayKey(value: TemporalValue, timeZone?: string): string | null {
  const ms = parseDisplayInstant(value);
  if (ms === null) return null;
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      calendar: "gregory", numberingSystem: "latn", year: "numeric", month: "2-digit", day: "2-digit", timeZone,
    }).formatToParts(ms);
    const part = (type: Intl.DateTimeFormatPartTypes) => parts.find(p => p.type === type)?.value;
    const year = part("year"), month = part("month"), day = part("day");
    return year && month && day ? year.padStart(4, "0") + "-" + month + "-" + day : null;
  } catch {
    return null;
  }
}

/** Offset at the displayed instant (not at the current date); accounts for DST. */
export function instantOffsetLabel(value: TemporalValue, timeZone?: string): string | null {
  const ms = parseDisplayInstant(value);
  if (ms === null) return null;
  try {
    const offset = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" })
      .formatToParts(ms).find(part => part.type === "timeZoneName")?.value;
    if (offset === "GMT") return "UTC+00:00";
    return offset && /^GMT[+-]\d{2}:\d{2}(?::\d{2})?$/.test(offset) ? "UTC" + offset.slice(3) : null;
  } catch {
    return null;
  }
}


/** Explicit nonnegative Unix seconds at the monitoring boundary. Do not
 * guess whether an input is milliseconds or seconds. Four-digit ISO years only. */
export function unixSecondsToInstant(value: number | null | undefined): string | null {
  if (value == null || !Number.isFinite(value) || value < 0 || value > 253402300799) return null;
  return new Date(value * 1000).toISOString();
}
