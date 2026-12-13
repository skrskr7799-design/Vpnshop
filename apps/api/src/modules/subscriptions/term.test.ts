import { expect, it } from "vitest";
import { periodEnd } from "./store";
import { termType, unlimitedPreset } from "./term";

it("classifies the effective UTC boundary, including offsets and missing data", () => {
  for (const missing of [undefined, null, new Date(NaN)]) expect(termType(missing)).toBeNull();
  const endAt = new Date("2100-02-01Z");
  const before = new Date("2099-01-01T07:59:59.999+08:00");
  expect(termType(before)).toBe("FINITE");
  expect(termType(new Date("2098-12-31T19:00:00-05:00"))).toBe("UNLIMITED");
  expect(termType(endAt)).toBe("UNLIMITED");
  expect(termType(periodEnd({ endAt, adminEndAt: before }))).toBe("FINITE");
  expect(termType(periodEnd({ endAt, adminEndAt: null, adjustment: { effectiveAt: before } }))).toBe("FINITE");
});

it("preserves UTC instant fields without normalizing leap day or rolling a reached preset", () => {
  expect(unlimitedPreset(new Date("2026-01-31T23:59:59.999Z"))).toBe("2099-01-31T23:59:59.999Z");
  expect(unlimitedPreset(new Date("2028-02-29T11:11:11Z"))).toBeNull();
  expect(unlimitedPreset(new Date("2099-01-01Z"))).toBeNull();
});
