import { describe, expect, it } from "vitest";
import { productDiagnosticFacts, reviewedReason, serviceDiagnosticFacts, serviceObservationTitle } from "./diagnostic-presentation";

describe("diagnostic display boundary", () => {
  it("keeps only reviewed reason codes, never arbitrary error strings or prototype keys", () => {
    for (const code of ["PANEL_DISABLED", "DETAIL_REDACTED", "CREATE_OUTCOME_UNKNOWN", "LOOKUP_IDENTITY_MISMATCH", "PANEL_PROFILE_DRIFT", "REVISION_CHANGED", "OPERATOR_VERIFY"]) expect(reviewedReason(code)).toBe(code);
    for (const value of ["UNKNOWN_REASON", "TOKEN_SECRET", "https://internal.invalid/token", "constructor", "__proto__", null, {}]) expect(reviewedReason(value)).toBeUndefined();
  });
  it("projects current service contract, not arbitrary provider data", () => {
    expect(serviceDiagnosticFacts("panel", { version: "2.7.4", token: "secret", nested: { password: "secret" } })).toEqual({version:"2.7.4"});
    const facts = { compatible: true, authorized: false, squads: false, lastSuccess: "2026-12-01T12:30:00.000Z" };
    expect(serviceDiagnosticFacts("panel", { ...facts, token: "secret", reason: "private" })).toEqual(facts);
    expect(serviceDiagnosticFacts("panel", { lastSuccess: "private", authorized: "secret", squads: ["secret"] })).toEqual({});
    expect(serviceDiagnosticFacts("worker", { ready: false, logs: ["secret"] })).toEqual({ready:false});
    expect(serviceDiagnosticFacts("unknown", { ready:true, version:"2.7.4" })).toEqual({});
    for (const version of ["https://internal.invalid", "2.7.4 token=secret", null, 123]) expect(serviceDiagnosticFacts("panel", {version})).toEqual({});
    expect(serviceDiagnosticFacts("worker", {ready:"true"})).toEqual({});
  });
  it("keeps only typed configuration fields and preserves false and zero", () => {
    expect(productDiagnosticFacts({ registration:false, payments:true, support:"true", maintenance:false, smtp:"DISABLED", remnawave:"CONFIGURED_UNVERIFIED", platega:"OBLIGATIONS_WITHOUT_PROVIDER", google:"raw-secret", token:"secret", runtimeConfigVersion:0 })).toEqual({registration:false,payments:true,maintenance:false,remnawave:"CONFIGURED_UNVERIFIED",smtp:"DISABLED",platega:"OBLIGATIONS_WITHOUT_PROVIDER",runtimeConfigVersion:0});
    for (const data of [null, [], "secret", {runtimeConfigVersion:-1}, {runtimeConfigVersion:Infinity}]) expect(productDiagnosticFacts(data)).toEqual({});
  });
});

it("uses the same reviewed service names across observation surfaces", () => {
  expect(serviceObservationTitle("panel")).toBe("Remnawave");
  expect(serviceObservationTitle("worker")).toBe("Обработка подписок");
  for (const key of ["unknown","constructor","toString","__proto__","payments","jobs",null,{}]) expect(serviceObservationTitle(key)).toBe("Другой сервис");
});
