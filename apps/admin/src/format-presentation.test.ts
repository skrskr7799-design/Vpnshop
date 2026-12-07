import { describe, expect, it } from "vitest";
import { adminTime, adminDayKey, adminNumber, isRecordTimeField } from "./format-presentation";

describe("admin format roles", () => {
  it("defaults to browser-local time and keeps seconds plus the record offset", () => {
    const instant = "2026-07-07T02:38:31Z";
    expect(adminTime(instant, "audit", true)).toBe(adminTime(instant, "audit", true, Intl.DateTimeFormat().resolvedOptions().timeZone));
    expect(adminTime(instant, "clock-seconds", true, "America/New_York")).toBe("22:38:31 · UTC-04:00");
    expect(adminTime("2026-01-07T02:38:31Z", "clock-seconds", true, "America/New_York")).toBe("21:38:31 · UTC-05:00");
    expect(adminDayKey(instant, "America/New_York")).toBe("2026-07-06");
  });
  it("distinguishes literal fields and invalid instants", () => {
    expect(isRecordTimeField("providerTime")).toBe(true);
    expect(isRecordTimeField("createdAt")).toBe(true);
    for (const key of ["id", "name", "subject", "message", "body", "code"]) expect(isRecordTimeField(key)).toBe(false);
    expect(adminTime(null)).toBe("—");
    expect(adminTime("2026-02-30T01:00:00Z")).toBe("—");
    expect(adminDayKey("invalid")).toBeNull();
  });
  it("preserves zero, grouping and decimal metrics without guessing unsafe values", () => {
    expect(adminNumber(0)).toBe("0");
    expect(adminNumber(12345).replace(/\s/g," ")).toBe("12 345");
    expect(adminNumber(1.25)).toBe("1,25");
    expect(adminNumber(NaN)).toBe("—");
    expect(adminNumber(Number.MAX_SAFE_INTEGER + 1)).toBe("—");
  });
});
