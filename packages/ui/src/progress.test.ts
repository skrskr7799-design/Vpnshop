import { describe, expect, it } from "vitest";
import { processingFraction } from "./progress";
describe("processing progress", () => {
  it("presents exact determinate counts", () => {
    expect(processingFraction(128, 150)).toBe(128 / 150);
    expect(processingFraction(0, 10)).toBe(0);
    expect(processingFraction(10, 10)).toBe(1);
  });
  it("does not invent a ratio for unavailable or inconsistent counts", () => {
    expect(processingFraction(null, 251)).toBeNull();
    expect(processingFraction(50, null)).toBeNull();
    expect(processingFraction(null, null)).toBeNull();
    for (const [value, total] of [[0, 0], [1, 0], [11, 10], [-1, 10], [1.5, 10], [NaN, 10], [1, Infinity], [1, Number.MAX_SAFE_INTEGER + 1]]) {
      expect(processingFraction(value!, total!)).toBeNull();
    }
  });
});
