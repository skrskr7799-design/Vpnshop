import { describe, expect, it } from "vitest";
import { authErrors } from "./auth";
import { accountErrors } from "./account";
import { adminErrors } from "./admin";
import { lookupError } from "./core";
describe("contextual error registry baseline", () => {
  it("tracks expanded contextual definitions", () => {
    expect([authErrors, accountErrors, adminErrors].map(x => Object.keys(x).length)).toEqual([50,50,98]);
    expect(new Set([authErrors,accountErrors,adminErrors].flatMap(x => Object.keys(x))).size).toBe(157);
    expect(adminErrors.REGISTRATION_REFERENCE_REQUIRED).toMatchObject({kind:"restriction",recovery:"refresh"});
    expect(adminErrors.INITIAL_GRANT_UNAVAILABLE).toMatchObject({kind:"restriction",recovery:"refresh"});
    expect(accountErrors.SUBSCRIPTION_UNLIMITED).toMatchObject({kind:"restriction",recovery:"refresh"});
    expect(accountErrors.RENEWAL_DEVICE_CONFLICT).toMatchObject({kind:"conflict",recovery:"contact-support"});
    expect(accountErrors.RENEWAL_TERM_CONFLICT).toMatchObject({kind:"conflict",recovery:"contact-support"});
    expect(adminErrors.PANEL_CONTACT_CONFLICT).toMatchObject({kind:"conflict",recovery:"refresh"});
    expect(adminErrors.PAID_TERM_PROTECTED).toMatchObject({kind:"validation",recovery:"correct-input"});
  });
  it("retains customer and admin credential wording", () => {
    expect(authErrors.INVALID_CREDENTIALS.description).toBe("Неверная почта или пароль.");
    expect(adminErrors.INVALID_CREDENTIALS.description).toBe("Проверьте имя пользователя и пароль.");
  });
  it("distinguishes conflict, unavailable and restriction", () => {
    expect(adminErrors.VERSION_CONFLICT.tone).toBe("attention");
    expect(accountErrors.PANEL_UNAVAILABLE.tone).toBe("danger");
    expect(authErrors.ACCOUNT_BLOCKED.tone).toBe("neutral");
  });
  it("requires evidence before returning known rejection copy for a mutation", () => {
    expect(lookupError(adminErrors,"VERSION_CONFLICT",{audience:"admin",intent:"mutation"})).toMatchObject({outcome:"unknown",recovery:"check-result",tone:"waiting"});
    expect(lookupError(adminErrors,"VERSION_CONFLICT",{audience:"admin",intent:"mutation",confirmedRejection:true})).toMatchObject({outcome:"rejected",recovery:"refresh",tone:"attention"});
  });
  it("never interprets prototype keys or another context's code as known", () => {
    for (const code of ["__proto__","constructor","REFUND_LIMIT",null]) expect(lookupError(authErrors,code,{audience:"customer",intent:"authentication"}).kind).toBe("unknown");
  });
});

describe("MF-01B2 verified server cases", () => {
  it("keeps audience-specific copy and prevents internal vocabulary in public registries", () => {
    expect(authErrors.LAST_LOGIN_METHOD.tone).toBe("neutral");
    expect(authErrors.SESSION_CHANGED.recovery).toBe("reauthenticate");
    expect(adminErrors.INVITE_INVALID.recovery).toBe("restart");
    expect(adminErrors.PANEL_INVENTORY_FINISHED.recovery).toBe("refresh");
    expect(adminErrors.INVALID_RANGE.recovery).toBe("correct-input");
    expect(accountErrors.CHANNEL_UNAVAILABLE.description).toContain("способ оплаты");
    for (const registry of [authErrors, accountErrors]) {
      expect(Object.hasOwn(registry,"PANEL_ADOPTION_ACTOR_REVOKED")).toBe(false);
      expect(Object.hasOwn(registry,"HOLD_PROOF_REQUIRED")).toBe(false);
    }
  });
  it("does not claim that a payment or command was rejected without evidence", () => {
    for (const code of ["CHANNEL_UNAVAILABLE","NOT_FOUND","RATE_LIMIT_EXCEEDED","SESSION_CHANGED"]) {
      expect(lookupError(accountErrors,code,{audience:"customer",intent:"mutation"})).toMatchObject({outcome:"unknown",tone:"waiting",recovery:"check-result"});
    }
    expect(lookupError(adminErrors,"PANEL_ADOPTION_REVISION_BUSY",{audience:"admin",intent:"mutation",confirmedRejection:true})).toMatchObject({outcome:"rejected",tone:"waiting",recovery:"check-result"});
  });
});

describe("MF-01E3B generic service availability by intent", () => {
  it("provides read-only recovery without implying a failed mutation", () => {
    for (const [registry, audience] of [[accountErrors, "customer"], [adminErrors, "admin"], [authErrors, "customer"]] as const) {
      for (const code of ["INTERNAL", "DRAINING", "UNAVAILABLE"]) {
        if (!Object.hasOwn(registry, code)) continue;
        const result = lookupError(registry, code, { audience, intent: "read" });
        expect(result).toMatchObject({ title: "Не удалось загрузить данные", kind: "availability",
          tone: "danger", recovery: "retry-read", outcome: "not-applicable" });
        expect(result.description).not.toContain("операции");
        expect(lookupError(registry, code, { audience, intent: "mutation" })).toMatchObject({
          outcome: "unknown", tone: "waiting", recovery: "check-result" });
      }
    }
  });
  it("keeps specific availability explanations and maintenance context", () => {
    expect(lookupError(accountErrors, "DEVICES_UNAVAILABLE", { audience: "customer", intent: "read" }))
      .toMatchObject({ description: accountErrors.DEVICES_UNAVAILABLE.description, recovery: "wait" });
    expect(lookupError(accountErrors, "DRAINING", { audience: "customer", intent: "read" }).description)
      .toContain("Сервис обновляется");
  });
});

describe("RLP admission error contract", () => {
  it("distinguishes capacity from request quota without asserting mutation outcome", () => {
    for (const [registry, audience] of [[authErrors,"customer"],[accountErrors,"customer"],[adminErrors,"admin"]] as const) {
      expect(lookupError(registry,"ADMISSION_CAPACITY",{audience,intent:"read"})).toMatchObject({
        kind:"availability",recovery:"wait",outcome:"not-applicable",
      });
      expect(lookupError(registry,"RATE_LIMIT_EXCEEDED",{audience,intent:"read"})).toMatchObject({
        kind:"restriction",recovery:"wait",outcome:"not-applicable",
      });
      expect(lookupError(registry,"ADMISSION_CAPACITY",{audience,intent:"authentication"})).toMatchObject({
        kind:"availability",recovery:"wait",
      });
      expect(lookupError(registry,"ADMISSION_CAPACITY",{audience,intent:"mutation"})).toMatchObject({
        outcome:"unknown",recovery:"check-result",tone:"waiting",
      });
    }
  });
});
