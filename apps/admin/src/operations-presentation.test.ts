import { describe, expect, it } from "vitest";
import { describeWarningSeconds } from "./operations-presentation";
describe("warning threshold presentation", () => {
  it.each([[900,"15 мин · 900 сек"],[901,"15 мин 1 с · 901 сек"],[3601,"1 ч 1 с · 3 601 сек"],[86400,"24 ч · 86 400 сек"],[30,"30 с · 30 сек"]])("preserves exact seconds %s", (value, expected) => {
    expect(describeWarningSeconds(value).replace(/\s/g," ")).toBe(expected);
  });
  it("does not guess unknown or invalid values", () => {
    expect(describeWarningSeconds(null)).toBe("Нет данных");
    expect(describeWarningSeconds(29)).toBe("Нет данных");
    expect(describeWarningSeconds(900.5)).toBe("Нет данных");
  });
});
