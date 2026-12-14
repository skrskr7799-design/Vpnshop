import { describe, expect, it } from "vitest";
import { publicationComparison, currentOffers, offerMajorInput, offerMinorInput, publicationGroups, sessionGroups, offerDurations, offerDuration, offerCurrencies } from "./operational-presentation";

describe("operational presentation", () => {
  it("converts major units exactly with currency-specific precision", () => {
    expect(offerMinorInput("200", "RUB")).toBe(20000);
    expect(offerMinorInput("2000", "RUB")).toBe(200000);
    expect(offerMinorInput("0,01", "USD")).toBe(1);
    expect(offerMinorInput("10.23", "RUB")).toBe(1023);
    expect(offerMinorInput("1000000", "RUB")).toBe(100000000);
    expect(offerMinorInput("1000000.01", "RUB")).toBeNull();
    expect(offerMinorInput("10,5", "XTR")).toBeNull();
    expect(offerMinorInput("10", "XTR")).toBe(10);
    for (const value of ["", "0", "-1", "1e2", "1.234", "1,2.3", "NaN", "Infinity"]) expect(offerMinorInput(value, "RUB")).toBeNull();
    expect(offerMajorInput(200000, "RUB")).toBe("2000");
    expect(offerMajorInput(101, "USD")).toBe("1,01");
    expect(offerMajorInput("12", "XTR")).toBe("12");
  });
  it("preserves the supported term range and shared currency choices", () => {
    expect(offerDurations).toEqual([1, 3, 6]);
    for (const months of [1, 3, 6]) expect(offerDuration(months)).toBe(months);
    expect(offerCurrencies).toEqual(["RUB", "USD", "XTR"]);
  });
  it("distinguishes current offers and pending publications", () => {
    expect(currentOffers([{ id: "current", withdrawnAt: null }, { id: "old", withdrawnAt: "date" }, { id: "unknown" }]).map(row => row.id)).toEqual(["current"]);
    const rows = ["SCHEDULED", "PUBLISHED", "CANCELED", "SUPERSEDED", "UNKNOWN"].map(status => ({ status }));
    expect(publicationGroups(rows)).toEqual({ pending: [rows[0]], history: rows.slice(1) });
  });
  it("separates current, other active, completed and unknown sessions", () => {
    const rows = [{ id: "other", state: "ACTIVE" }, { id: "current", current: true, state: "ACTIVE" },
      { id: "expired", state: "EXPIRED" }, { id: "revoked", state: "REVOKED" }, { id: "unknown", state: "UNKNOWN" }];
    expect(sessionGroups(rows)).toEqual({ current: [rows[1]], active: [rows[0]], history: [rows[2], rows[3]], unknown: [rows[4]] });
    expect(sessionGroups([])).toEqual({ current: [], active: [], history: [], unknown: [] });
  });
});

it("suppresses only a proven identical live publication for the draft's own period and currency", () => {
  const draft = { name: "Pro", deviceLimit: 3, currency: "USD", durationMonths: 6, amountMinor: 599 };
  const live = { name: "Pro", deviceLimit: 3, currency: "USD", durationMonths: 6, amount: 599,
    withdrawnAt: null, priceActive: true, catalogAvailable: true };
  const other = [{ ...live, currency: "RUB" }, { ...live, durationMonths: 1 }];
  expect(publicationComparison([...other, live], draft)).toEqual({ prior: draft, unchanged: true });
  for (const change of [{ name: "Plus" }, { deviceLimit: 5 }, { amountMinor: 600 }])
    expect(publicationComparison([live], { ...draft, ...change })?.unchanged).toBe(false);
  for (const row of [{ ...live, priceActive: false }, { ...live, catalogAvailable: false }, { ...live, priceActive: undefined }])
    expect(publicationComparison([row], draft)?.unchanged).toBe(false);
  for (const rows of [[], other, [live, live], [{ ...live, withdrawnAt: "yesterday" }], [{ ...live, amount: undefined }]])
    expect(publicationComparison(rows, draft)).toBeUndefined();
});
