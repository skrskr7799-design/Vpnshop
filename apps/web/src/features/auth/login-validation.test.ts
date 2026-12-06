import { describe, expect, it } from "vitest";
import { createDeferredLoginResolver } from "./login-validation";
import type { LoginInput } from "@vpn/shared/auth";

const options = (names: (keyof LoginInput)[]) => ({ names, fields: {}, shouldUseNativeValidation: false });

describe("deferred login validation", () => {
  it("does not load the resolver until validation and preserves the shared schema", async () => {
    let loads = 0;
    const validate = createDeferredLoginResolver(() => { loads++; return import("./login-form-resolver"); });
    expect(loads).toBe(0);
    const result = await validate({ email: " TEST@example.com ", password: "test-password" }, undefined, options(["email", "password"]));
    expect(loads).toBe(1);
    expect(result).toEqual({ values: { email: "test@example.com", password: "test-password" }, errors: {} });
    expect((await validate({ email: "invalid", password: "" }, undefined, options(["email"]))).errors).toHaveProperty("email");
    expect((await validate({ email: "test@example.com", password: "" }, undefined, options(["password"]))).errors).toHaveProperty("password");
  });
  it("fails closed on a chunk loading error for both login stages", async () => {
    const validate = createDeferredLoginResolver(async () => { throw new Error("chunk unavailable"); });
    const values = { email: "test@example.com", password: "test-password" };
    for (const field of ["email", "password"] as const) {
      const result = await validate(values, undefined, options([field]));
      expect(result.values).toEqual({});
      expect(result.errors[field]?.message).toContain("Обновите страницу");
      expect(JSON.stringify(result)).not.toContain("test-password");
    }
  });
});
