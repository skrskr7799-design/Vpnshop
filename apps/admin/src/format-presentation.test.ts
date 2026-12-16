import { describe, expect, it } from "vitest";
import { adminTime, adminDayKey, adminNumber, adminTimeContext, isRecordTimeField } from "./format-presentation";

describe("admin format roles", () => {
  it("defaults to browser-local time and keeps seconds without repeated offsets", () => {
    const instant = "2026-07-07T02:38:31Z";
    expect(adminTime(instant, "audit")).toBe(adminTime(instant, "audit", Intl.DateTimeFormat().resolvedOptions().timeZone));
    expect(adminTime(instant, "clock-seconds", "America/New_York")).toBe("22:38:31");
    expect(adminTime("2026-01-07T02:38:31Z", "clock-seconds", "America/New_York")).toBe("21:38:31");
    expect(adminDayKey(instant, "America/New_York")).toBe("2026-07-06");
  });
  it("centralizes timezone context and evaluates offsets at the reference instant", () => {
    expect(adminTimeContext("2026-07-07T02:38:31Z", "America/New_York")).toEqual({zone:"America/New_York",offset:"UTC-04:00"});
    expect(adminTimeContext("2026-01-07T02:38:31Z", "America/New_York").offset).toBe("UTC-05:00");
    expect(adminTimeContext("2026-07-07T02:38:31Z", "Asia/Irkutsk").offset).toBe("UTC+08:00");
    expect(adminTimeContext("invalid", "UTC").offset).toBeNull();
  });
  it("distinguishes literal fields and invalid instants", () => {
    expect(isRecordTimeField("providerTime")).toBe(true);
    expect(isRecordTimeField("createdAt")).toBe(true);
    expect(isRecordTimeField("releasedAt")).toBe(true);
    expect(isRecordTimeField("confirmedAt")).toBe(true);
    expect(isRecordTimeField("idleExpiresAt")).toBe(true);
    expect(isRecordTimeField("lastActivityAt")).toBe(true);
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
