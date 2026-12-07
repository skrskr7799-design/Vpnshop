import { describe, expect, it } from "vitest";
import { formatInteger } from "./number";
import { formatCount } from "./language";
import { formatDuration, remaining24HourDays } from "./duration";
import { formatBytes, formatByteCount } from "./units";
import { formatInstant, formatCalendarDate, instantDayKey, instantOffsetLabel, parseDisplayInstant } from "./temporal";

const spaces = (value: string | null) => value?.replace(/\s/g, " ") ?? null;
describe("MZT exact numbers and grammar", () => {
  it("preserves exact large integers and signed values", () => {
    expect(spaces(formatInteger("900719925474099312345"))).toBe("900 719 925 474 099 312 345");
    expect(spaces(formatInteger(-1234n))).toBe("-1 234");
    expect(formatInteger(0)).toBe("0");
    for (const value of [null, undefined, NaN, Infinity, 1.2, "1.2", "", " 1", Number.MAX_SAFE_INTEGER + 1]) {
      expect(formatInteger(value)).toBeNull();
    }
  });
  it.each([
    [0, "0 устройств", "0 устройств"], [1, "1 устройство", "1 устройства"],
    [2, "2 устройства", "2 устройств"], [5, "5 устройств", "5 устройств"],
    [11, "11 устройств", "11 устройств"], [12, "12 устройств", "12 устройств"],
    [14, "14 устройств", "14 устройств"], [21, "21 устройство", "21 устройства"],
    [22, "22 устройства", "22 устройств"], [25, "25 устройств", "25 устройств"],
    [111, "111 устройств", "111 устройств"],
  ])("formats device count %s in both grammatical roles", (count, standalone, limit) => {
    expect(spaces(formatCount(count, "device"))).toBe(standalone);
    expect(spaces(formatCount(count, "device", "after-limit"))).toBe(limit);
  });
  it("covers other nouns, huge counts, missing and invalid values", () => {
    expect(spaces(formatCount(2, "subscription"))).toBe("2 подписки");
    expect(spaces(formatCount(11, "message"))).toBe("11 сообщений");
    expect(spaces(formatCount(21, "payment"))).toBe("21 платёж");
    expect(spaces(formatCount("900719925474099312321", "day"))).toBe("900 719 925 474 099 312 321 день");
    expect(formatCount(-1, "device")).toBeNull();
    expect(formatCount(null, "device")).toBeNull();
  });
});

describe("MZT temporal roles", () => {
  const instant = "2026-12-07T02:38:31.123Z";
  it("defaults to the effective local timezone, not UTC", () => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    expect(formatInstant(instant)).toBe(formatInstant(instant, "record", zone));
    expect(instantOffsetLabel(instant)).toBe(instantOffsetLabel(instant, zone));
    expect(instantDayKey(instant)).toBe(instantDayKey(instant, zone));
  });
  it("supports role-specific precision and exact offsets", () => {
    expect(formatInstant(instant, "record", "UTC")).toContain("02:38");
    expect(formatInstant(instant, "audit", "UTC")).toContain("02:38:31");
    expect(formatInstant(instant, "clock", "Asia/Shanghai")).toBe("10:38");
    expect(instantOffsetLabel(instant, "UTC")).toBe("UTC+00:00");
    expect(instantOffsetLabel(instant, "Asia/Kathmandu")).toBe("UTC+05:45");
    expect(instantOffsetLabel("2026-01-01T12:00:00Z", "America/New_York")).toBe("UTC-05:00");
    expect(instantOffsetLabel("2026-07-01T12:00:00Z", "America/New_York")).toBe("UTC-04:00");
  });
  it("groups days consistently across midnight and DST", () => {
    expect(instantDayKey("2026-12-07T23:30:00Z", "Asia/Shanghai")).toBe("2026-12-08");
    expect(instantDayKey("2026-12-07T02:30:00Z", "America/New_York")).toBe("2026-12-06");
    expect(instantDayKey("2026-03-08T06:59:00Z", "America/New_York")).toBe("2026-03-08");
    expect(formatInstant("2026-03-08T06:59:00Z", "clock", "America/New_York")).toBe("01:59");
    expect(formatInstant("2026-03-08T07:00:00Z", "clock", "America/New_York")).toBe("03:00");
  });
  it("separates calendar dates and rejects invalid or ambiguous instants", () => {
    expect(formatCalendarDate("2024-02-29", "date")).toBe("29.02.2024");
    expect(formatCalendarDate("2026-02-29")).toBeNull();
    expect(formatCalendarDate(instant)).toBeNull();
    expect(parseDisplayInstant("2026-12-07T10:38:31.123+08:00")).toBe(Date.parse(instant));
    for (const value of [null, undefined, "", "2026-12-07", "2026-12-07T02:38:31", "2026-02-29T02:38:31Z", "2026-04-31T00:00:00Z", "2026-12-07T24:00:00Z", "2026-12-07T00:00:00+24:00"]) {
      expect(parseDisplayInstant(value)).toBeNull();
      expect(formatInstant(value)).toBeNull();
      expect(instantDayKey(value)).toBeNull();
      expect(instantOffsetLabel(value)).toBeNull();
    }
    expect(formatInstant(instant, "record", "Invalid/Zone")).toBeNull();
    expect(instantOffsetLabel(instant, "Invalid/Zone")).toBeNull();
  });
});

describe("MZT durations and units", () => {
  it("keeps units and zero distinct from missing", () => {
    expect(spaces(formatDuration(1, "month"))).toBe("1 месяц");
    expect(spaces(formatDuration(12, "month", "compact"))).toBe("12 мес.");
    expect(spaces(formatDuration(0, "day"))).toBe("0 дней");
    expect(formatDuration(null, "day")).toBeNull();
    expect(formatDuration(-1, "day")).toBeNull();
  });
  it("uses explicitly supplied clocks and 24-hour intervals, not local calendar arithmetic", () => {
    const reference = "2026-03-08T00:00:00-05:00";
    expect(remaining24HourDays("2026-03-09T00:00:00-04:00", reference)).toBe(1);
    expect(remaining24HourDays("2026-03-09T02:00:00-04:00", reference)).toBe(2);
    expect(remaining24HourDays("2026-03-07T00:00:00Z", reference)).toBe(0);
    expect(remaining24HourDays(reference, reference)).toBe(0);
    expect(remaining24HourDays(null, reference)).toBeNull();
  });
  it("distinguishes SI and IEC, rounds at boundaries without float conversion", () => {
    expect(spaces(formatBytes("12800000000", "decimal"))).toBe("12,8 ГБ");
    expect(spaces(formatBytes("12800000000", "binary"))).toBe("11,92 ГиБ");
    expect(spaces(formatBytes(1024, "binary"))).toBe("1 КиБ");
    expect(spaces(formatBytes(1000, "decimal"))).toBe("1 кБ");
    expect(spaces(formatBytes(999950, "decimal", 1))).toBe("1 МБ");
    expect(spaces(formatBytes(1023, "binary", 0))).toBe("1 023 Б");
    expect(spaces(formatBytes(0, "decimal"))).toBe("0 Б");
    expect(spaces(formatByteCount("900719925474099312345"))).toBe("900 719 925 474 099 312 345 Б");
    expect(spaces(formatBytes("900719925474099312345", "decimal"))).toBe("900,72 ЭБ");
    for (const value of [null, undefined, -1, "unlimited", "1.5", Number.MAX_SAFE_INTEGER + 1]) {
      expect(formatBytes(value, "decimal")).toBeNull();
      expect(formatByteCount(value)).toBeNull();
    }
  });
});
