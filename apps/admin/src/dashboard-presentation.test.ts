import { describe, expect, it } from "vitest";
import { conversionFraction } from "./dashboard-presentation";
describe("dashboard cohort presentation", () => {
  it("uses real counts and preserves zero conversion", () => {
    expect(conversionFraction(2, 0)).toBe(0);
    expect(conversionFraction(18, 3)).toBe(1/6);
    expect(conversionFraction(2, 2)).toBe(1);
  });
  it("never fabricates a ratio for missing, empty or inconsistent cohorts", () => {
    for (const [registered, paid] of [[0,0],[1,2],[-1,0],[2,-1],[2,null],[2,NaN],[1.5,1],[undefined,0]]) {
      expect(conversionFraction(registered,paid)).toBeNull();
    }
  });
});
