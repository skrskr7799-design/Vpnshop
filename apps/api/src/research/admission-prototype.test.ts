import { describe, expect, it } from "vitest";
import { AdmissionBudget, resolvedSourceKey, verifiedActorKey } from "./admission-prototype";

const make = (maxKeys = 4) => new AdmissionBudget({ rate: 2, windowMs: 1000, burst: 3, maxKeys });

describe("RLP-01A experimental admission primitive", () => {
  it("allows an explicit burst then refills at the exact integer-credit boundary", () => {
    const budget = make();
    for (let i = 0; i < 3; i++) expect(budget.take("a", 0)).toEqual({ allowed: true });
    expect(budget.take("a", 0)).toEqual({ allowed: false, reason: "quota", retryAfterMs: 500 });
    expect(budget.take("a", 499)).toEqual({ allowed: false, reason: "quota", retryAfterMs: 1 });
    expect(budget.take("a", 500)).toEqual({ allowed: true });
    expect(budget.take("a", 499)).toEqual({ allowed: false, reason: "quota", retryAfterMs: 500 });
    for (let i = 0; i < 3; i++) expect(budget.take("a", 100_000)).toEqual({ allowed: true });
    expect(budget.take("a", 100_000).allowed).toBe(false);
  });

  it("bounds cardinality without evicting live depleted keys", () => {
    const budget = make(2);
    for (const key of ["a", "b"]) for (let i = 0; i < 3; i++) expect(budget.take(key, 0).allowed).toBe(true);
    for (let i = 0; i < 10_000; i++) {
      expect(budget.take("fresh-" + i, 0)).toEqual({ allowed: false, reason: "capacity", retryAfterMs: 1500 });
    }
    expect(budget.size).toBe(2);
    expect(budget.take("a", 0).allowed).toBe(false);
    expect(budget.take("c", 1499)).toEqual({ allowed: false, reason: "capacity", retryAfterMs: 1 });
    expect(budget.take("c", 1500).allowed).toBe(true);
    expect(budget.size).toBe(2);
  });

  it("does not gain credit from denied attempts or backward clock movement", () => {
    const budget = make();
    for (let i = 0; i < 3; i++) budget.take("a", 1000);
    for (let i = 1; i < 500; i++) expect(budget.take("a", 1000 + i).allowed).toBe(false);
    expect(budget.take("a", 0).allowed).toBe(false);
    expect(budget.take("a", 1500).allowed).toBe(true);
    expect(budget.take("a", 1500).allowed).toBe(false);
  });

  it("composes source and actor scopes without conflating realm or session", () => {
    const source = new AdmissionBudget({ rate: 120, windowMs: 60000, burst: 400, maxKeys: 4 });
    const actors = new AdmissionBudget({ rate: 120, windowMs: 60000, burst: 14, maxKeys: 32 });
    // Experiment-only budgets from the 20 x 14 test, NOT deployment defaults.
    for (let i = 0; i < 20; i++) for (let n = 0; n < 14; n++) {
      expect(source.take("same-source", 0).allowed).toBe(true);
      expect(actors.take(verifiedActorKey("public", { auth: { userId: String(i) } })!, 0).allowed).toBe(true);
    }
    expect(actors.take("public:0", 0).allowed).toBe(false);
    expect(actors.take("public:19", 0).allowed).toBe(false);
    expect(verifiedActorKey("admin", { admin: { userId: "0" } })).toBe("admin:0");
    expect(verifiedActorKey("admin", { auth: { userId: "0" } })).toBeNull();
    expect(verifiedActorKey("public", { admin: { userId: "0" } })).toBeNull();
    expect(verifiedActorKey("public", {})).toBeNull();
  });

  it("normalizes equivalent IP representations without trusting headers", () => {
    expect(resolvedSourceKey("::ffff:192.0.2.1")).toBe(resolvedSourceKey("192.0.2.1"));
    expect(resolvedSourceKey("2001:0db8:0:0:0:0:0:1")).toBe(resolvedSourceKey("2001:db8::1"));
    expect(() => resolvedSourceKey("192.0.2.1, 192.0.2.2")).toThrow();
    expect(() => resolvedSourceKey("fe80::1%eth0")).toThrow();
  });

  it("rejects invalid dimensions and inputs, copies policy and uses bounded arithmetic", () => {
    expect(() => new AdmissionBudget({ rate: 0, windowMs: 1, burst: 1, maxKeys: 1 })).toThrow();
    expect(() => new AdmissionBudget({ rate: 1, windowMs: Infinity, burst: 1, maxKeys: 1 })).toThrow();
    expect(() => new AdmissionBudget({ rate: 1, windowMs: 1, burst: 1, maxKeys: 100001 })).toThrow();
    const policy = { rate: 1, windowMs: 1000, burst: 1, maxKeys: 1 };
    const budget = new AdmissionBudget(policy);
    policy.burst = 99;
    expect(budget.take("a", 0).allowed).toBe(true);
    expect(budget.take("a", 0).allowed).toBe(false);
    expect(budget.take("a", Number.MAX_SAFE_INTEGER).allowed).toBe(true);
    expect(() => budget.take("a", NaN)).toThrow();
    expect(() => budget.take("x".repeat(257), 0)).toThrow();
  });
});
