import { describe, expect, it } from "vitest";
import { planCodeSchema } from "@vpn/shared";
import { createDraftPlanCode } from "./plan-code";

describe("automatic plan codes", () => {
  it("matches the existing server schema and is deterministic for a draft", () => {
    const uuid = "b10e5e51-120a-4d4d-a63b-53fd4b123456";
    const code = createDraftPlanCode(uuid);
    expect(planCodeSchema.parse(code)).toBe(code);
    expect(code).toBe("plan-b10e5e51120a4d4da63b");
    expect(createDraftPlanCode(uuid)).toBe(code);
    expect(createDraftPlanCode("c10e5e51-120a-4d4d-a63b-53fd4b123456")).not.toBe(code);
  });
  it("rejects invalid generator input instead of creating an invalid code", () => {
    expect(() => createDraftPlanCode("not-a-uuid")).toThrow();
  });
});
