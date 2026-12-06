import { describe, expect, it } from "vitest";
import { actionVariant, type ActionPriority } from "./core";
describe("MZT action appearance", () => {
  for (const priority of ["primary","secondary","quiet"] as ActionPriority[]) {
    it("preserves ordinary priority: " + priority, () => {
      expect(actionVariant(priority)).toBe(priority);
      expect(actionVariant(priority,"ordinary")).toBe(priority);
    });
    it("keeps consequential actions visually distinct: " + priority, () => {
      expect(actionVariant(priority,"attention")).toBe("attention");
      expect(actionVariant(priority,"critical")).toBe("danger");
    });
  }
});
