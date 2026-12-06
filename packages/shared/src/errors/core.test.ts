import { describe, expect, it } from "vitest";
import { errorOutcome, unknownError } from "./core";

describe("error presentation foundation", () => {
  it.each(["customer", "admin"] as const)("does not presume failure for unknown %s writes", audience => {
    const result = unknownError({ audience, intent: "mutation" });
    expect(result).toMatchObject({ outcome: "unknown", kind: "uncertain", tone: "waiting", recovery: "check-result" });
    expect(result.title).toBe("Результат не подтверждён");
  });
  it("distinguishes explicitly evidenced rejection", () => {
    expect(unknownError({ audience: "admin", intent: "mutation", confirmedRejection: true })).toMatchObject({
      outcome: "rejected", recovery: "refresh",
    });
    expect(errorOutcome({ audience: "admin", intent: "mutation", confirmedRejection: false })).toBe("unknown");
  });
  it("separates read and authentication recovery", () => {
    expect(unknownError({ audience: "customer", intent: "read" })).toMatchObject({ outcome: "not-applicable", recovery: "retry-read" });
    expect(unknownError({ audience: "customer", intent: "authentication" })).toMatchObject({ outcome: "not-applicable", recovery: "restart" });
  });
  it("cannot accidentally reflect arbitrary upstream text in fallback", () => {
    const context = { audience: "customer", intent: "mutation", code: "INTERNAL_SECRET", message: "upstream-private" } as const;
    expect(JSON.stringify(unknownError(context))).not.toMatch(/INTERNAL_SECRET|upstream-private/);
  });
});
